// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Coinbase's Spend Permission Manager on Base (0xf852…67Ad).
interface ISpendPermissionManager {
    struct SpendPermission {
        address account;
        address spender;
        address token;
        uint160 allowance;
        uint48 period;
        uint48 start;
        uint48 end;
        uint256 salt;
        bytes extraData;
    }

    function approveWithSignature(SpendPermission calldata p, bytes calldata signature) external returns (bool);
    function spend(SpendPermission calldata p, uint160 value) external;
    function isApproved(SpendPermission calldata p) external view returns (bool);
    function getHash(SpendPermission calldata p) external view returns (bytes32);
}

struct PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

interface IIndexHook {
    function poolsOf(address vault) external view returns (PoolKey memory stableKey, PoolKey memory wethKey);
}

interface IIndexLens {
    function navUsdE18(address vault)
        external
        view
        returns (uint256 nav, uint256 circulating, uint256 navPerShareE18, bool complete);
}

interface IPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

/// @title RecurringBuy
/// @notice Recurring USDC buys of Bankr index tokens on Base, delivered straight to the buyer's wallet.
///
/// Two ways to fund a plan:
/// - **Spend permission** (Coinbase Smart Wallet / Base Account): the user signs a spend permission whose spender is
///   this contract, `allowance` USDC per `period`. `extraData` is `abi.encode(index, maxCostBps, executor, keeperFee)`,
///   so the index, the cost cap, the executor and the fee are part of what the user signed. The wallet's Spend
///   Permission Manager enforces the amount, the period, the end date and the user's revoke. This contract stores
///   nothing for these plans.
/// - **Approval** (any wallet): the user approves USDC to this contract and calls `createPlan` for a fixed number of
///   buys. This contract enforces one buy per period, the number of buys (the plan's budget) and `cancelPlan`. The
///   approval must cover every open plan's remaining budget (`committed`): if the owner lowers or revokes it below
///   that, all their approval plans close for good (`closeUnderApproved`), so a revoke is a real cancel and a later
///   approval for a new plan can't revive an old one.
///
/// There is no owner, no admin and no upgrade. Whoever calls can only start a buy the user already set up, for the
/// amount the user set, into the user's own wallet. A plan names an `executor` (the app's keeper relay): only the
/// executor or the owner may trigger its buy, except in the last `OPEN_WINDOW` of each period, when anyone may, so buys
/// still run if the keeper is down. A zero executor means anyone, any time. A plan may carry a small `keeperFee`
/// (at most `MAX_KEEPER_FEE`), taken out of each buy and paid to whoever triggers it, unless that is the owner. The
/// price floor comes from the index's onchain NAV (Bankr's IndexLens) and the user's `maxCostBps`, so a caller can't
/// make a buy fill badly. The contract holds USDC and index tokens only inside a single call.
contract RecurringBuy {
    using SafeERC20 for IERC20;

    ISpendPermissionManager public constant SPEND_PERMISSIONS =
        ISpendPermissionManager(0xf85210B21cC50302F477BA56686d2019dC9b67Ad);
    IIndexHook public constant HOOK = IIndexHook(0x2Fd0ba044Faa96A9d1B0f010C0Dac3F696aA2888);
    IIndexLens public constant LENS = IIndexLens(0x0E19BDeB4EF2443413926b9Daa72E484f63BB72b);
    IPermit2 public constant PERMIT2 = IPermit2(0x000000000022D473030F116dDEE9F6B43aC78BA3);
    IUniversalRouter public constant ROUTER = IUniversalRouter(0x6fF5693b99212Da76ad316178A184AB56D299b43);
    address public constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    /// @notice The highest cost a plan may accept: index fee plus price impact, against NAV. 10%.
    uint16 public constant MAX_COST_BPS = 1_000;
    /// @notice Shortest period: one day.
    uint32 public constant MIN_PERIOD = 1 days;
    /// @notice Smallest buy, 5 USDC (6 decimals). Bankr's pools refuse trades under 1 USDC; 5 keeps the keeper's gas
    /// small next to each buy, so tiny plans can't be used to drain it (DECISIONS §50).
    uint256 public constant MIN_AMOUNT = 5e6;
    /// @notice Most open approval plans per wallet. Cancel one to free a slot (an ended plan counts until cancelled).
    uint256 public constant MAX_PLANS_PER_OWNER = 5;
    /// @notice The last part of each period, when anyone may trigger a due buy (before it, only the executor or owner).
    uint32 public constant OPEN_WINDOW = 2 hours;
    /// @notice Highest fee per buy a plan may pay to whoever triggers it: 0.10 USDC (6 decimals).
    uint32 public constant MAX_KEEPER_FEE = 100_000;
    /// @notice Longest approval plan: ten years.
    uint256 public constant MAX_DURATION = 3650 days;

    // Universal Router: V4_SWAP with SETTLE → SWAP_EXACT_IN_SINGLE → TAKE_ALL (same encoding as src/lib/bankr.ts).
    bytes private constant V4_SWAP = hex"10";
    bytes private constant ACTIONS = hex"0b060f";

    struct ExactInputSingleParams {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 amountIn;
        uint128 amountOutMinimum;
        bytes hookData;
    }

    struct Plan {
        address owner;
        uint40 start;
        uint40 end;
        uint16 maxCostBps;
        address index;
        uint32 period;
        uint32 nextWindow; // the first period number that may still buy
        bool cancelled;
        uint256 amount;
        address executor; // zero: anyone may trigger at any time
        uint32 keeperFee; // USDC (6 decimals) per buy to whoever triggers it, unless the owner
        uint256 remaining; // USDC still to buy: amount × buys left. The plan closes when it reaches zero.
    }

    /// @notice Why an approval plan closed (`PlanClosed`).
    uint8 public constant CLOSED_BY_OWNER = 0;
    uint8 public constant CLOSED_COMPLETED = 1;
    uint8 public constant CLOSED_UNDER_APPROVED = 2;
    uint8 public constant CLOSED_ENDED = 3;

    /// @notice Approval plans by id (ids start at 1). `cancelled` means closed, for any reason.
    mapping(uint256 => Plan) internal _plans;
    uint256 public planCount;
    /// @notice USDC the owner's open approval plans may still buy. The owner's approval must cover it.
    mapping(address => uint256) public committed;
    mapping(address => uint256[]) private _plansOf;
    mapping(address => uint256[]) private _openOf;

    event PlanCreated(
        uint256 indexed id,
        address indexed owner,
        address indexed index,
        uint256 amount,
        uint32 period,
        uint40 start,
        uint40 end,
        uint16 maxCostBps,
        address executor,
        uint32 buys,
        uint32 keeperFee
    );
    /// @notice An approval plan closed: `reason` is one of the CLOSED_* constants.
    event PlanClosed(uint256 indexed id, address indexed owner, uint8 reason);
    /// @notice One recurring buy. `planId` is 0 for spend-permission plans; `permissionHash` (the Spend Permission
    /// Manager's own hash, `getHash`) is 0 for approval plans. `usdcIn` is what left the wallet, `fee` the part of it
    /// paid to the caller.
    event RecurringBought(
        address indexed account,
        address indexed index,
        uint256 indexed planId,
        bytes32 permissionHash,
        uint256 usdcIn,
        uint256 sharesOut,
        uint256 fee
    );

    error NotIndex();
    error BadPlan();
    error NotOwner();
    error NotDue();
    error PlanEnded();
    error NavUnavailable();
    error TooLittleOut(uint256 got, uint256 floor);
    /// @notice The buyer's wallet did not end up with at least the floor (checked on the wallet itself, after the
    /// transfer). The whole buy reverts: the user's USDC never leaves.
    error NotDelivered(uint256 received, uint256 floor);
    /// @notice The router took a different amount of USDC than the buy's amount.
    error UsdcMismatch(uint256 spent, uint256 expected);
    /// @notice Index tokens would stay behind in this contract.
    error Leftover(uint256 amount);
    error Reentered();
    error TooManyPlans();
    /// @notice Before the last `OPEN_WINDOW` of a period only the plan's executor or owner may trigger its buy.
    error ExecutorOnly();
    /// @notice The owner's approval no longer covers their open plans; `closeUnderApproved` closes them.
    error UnderApproved();
    /// @notice The approval doesn't cover the new plan's budget.
    error NotApproved();

    bool private transient locked;

    modifier nonReentrant() {
        if (locked) revert Reentered();
        locked = true;
        _;
        locked = false;
    }

    // ── Approval plans ────────────────────────────────────────────────────────────────────────────────────────────

    /// @notice Buys `amount` USDC of `index` every `period` seconds, `buys` times, from `start` (the past means now),
    /// pulling USDC from the caller's approval to this contract. Approve first: the approval must cover this plan's
    /// budget (`amount × buys`) on top of the caller's other open plans, or those plans close (the approval was
    /// lowered since they were made). `executor` (the app's keeper relay, or zero for anyone) has each period to
    /// itself, shared with the owner, until its last `OPEN_WINDOW`.
    function createPlan(
        address index,
        uint256 amount,
        uint32 period,
        uint40 start,
        uint32 buys,
        uint16 maxCostBps,
        address executor,
        uint32 keeperFee
    ) external returns (uint256 id) {
        if (
            amount < MIN_AMOUNT || amount > type(uint128).max || period < MIN_PERIOD || maxCostBps > MAX_COST_BPS
                || buys == 0 || keeperFee > MAX_KEEPER_FEE || uint256(buys) * period > MAX_DURATION
        ) revert BadPlan();
        if (start < block.timestamp) start = uint40(block.timestamp);
        _poolKey(index); // reverts with NotIndex unless `index` is a Bankr index with a USDC pool
        uint256 budget = amount * buys;
        _reserve(msg.sender, budget);

        id = ++planCount;
        Plan storage p = _plans[id];
        p.owner = msg.sender;
        p.start = start;
        p.end = uint40(start + uint256(buys) * period);
        p.maxCostBps = maxCostBps;
        p.index = index;
        p.period = period;
        p.amount = amount;
        p.executor = executor;
        p.keeperFee = keeperFee;
        p.remaining = budget;
        _plansOf[msg.sender].push(id);
        _openOf[msg.sender].push(id);
        _emitCreated(id, buys);
    }

    function _emitCreated(uint256 id, uint32 buys) internal {
        Plan storage p = _plans[id];
        emit PlanCreated(
            id, p.owner, p.index, p.amount, p.period, p.start, p.end, p.maxCostBps, p.executor, buys, p.keeperFee
        );
    }

    /// @notice Closes the caller's plan. The app then lowers the approval by the plan's `remaining`, read first.
    function cancelPlan(uint256 id) external {
        Plan storage p = _plans[id];
        if (p.owner != msg.sender) revert NotOwner();
        if (p.cancelled) revert BadPlan();
        _close(id, CLOSED_BY_OWNER);
    }

    /// @notice Anyone may close an owner's open plans once the owner's approval is below what they still commit to
    /// (the owner revoked or lowered it). Only the owner can cause that, so this can't be used against them.
    function closeUnderApproved(address owner) external {
        if (IERC20(USDC).allowance(owner, address(this)) >= committed[owner]) revert BadPlan();
        _closeAll(owner, CLOSED_UNDER_APPROVED);
    }

    /// @notice Anyone may close a plan past its end date (periods it missed are not bought later).
    function closeEnded(uint256 id) external {
        Plan storage p = _plans[id];
        if (p.owner == address(0) || p.cancelled || block.timestamp < p.end) revert BadPlan();
        _close(id, CLOSED_ENDED);
    }

    /// @notice One approval plan (all fields; `cancelled` means closed for any reason).
    function plans(uint256 id) external view returns (Plan memory) {
        return _plans[id];
    }

    /// @notice Every approval plan the owner ever created, oldest first (open and closed).
    function plansOf(address owner) external view returns (uint256[] memory) {
        return _plansOf[owner];
    }

    /// @notice The owner's open approval plans (at most MAX_PLANS_PER_OWNER).
    function openPlansOf(address owner) external view returns (uint256[] memory) {
        return _openOf[owner];
    }

    function openPlans(address owner) external view returns (uint256) {
        return _openOf[owner].length;
    }

    /// @notice True when the plan can buy now: its period hasn't bought yet, the owner's approval still covers their
    /// open plans and their balance covers this buy (it may still fail on price or a paused market).
    function isDue(uint256 id) public view returns (bool) {
        Plan storage p = _plans[id];
        if (p.owner == address(0) || p.cancelled || block.timestamp < p.start || block.timestamp >= p.end) return false;
        if ((block.timestamp - p.start) / p.period < p.nextWindow) return false;
        return IERC20(USDC).balanceOf(p.owner) >= p.amount
            && IERC20(USDC).allowance(p.owner, address(this)) >= committed[p.owner];
    }

    /// @notice Runs this period's buy for an approval plan. `minShares` is an extra floor on top of the NAV floor.
    function buyPlan(uint256 id, uint256 minShares) external nonReentrant returns (uint256 shares) {
        Plan storage p = _plans[id];
        if (p.owner == address(0) || p.cancelled) revert BadPlan();
        if (block.timestamp >= p.end) revert PlanEnded();
        if (block.timestamp < p.start) revert NotDue();
        uint256 window = (block.timestamp - p.start) / p.period;
        if (window < p.nextWindow) revert NotDue();
        _checkCaller(p.owner, p.executor, p.start, p.period);
        address owner = p.owner;
        uint256 amount = p.amount;
        if (IERC20(USDC).allowance(owner, address(this)) < committed[owner]) revert UnderApproved();
        p.nextWindow = uint32(window + 1); // missed periods are skipped, never bought twice
        p.remaining -= amount;
        committed[owner] -= amount;
        if (p.remaining == 0) _close(id, CLOSED_COMPLETED);

        IERC20(USDC).safeTransferFrom(owner, address(this), amount);
        uint256 fee = _payFee(owner, p.keeperFee);
        shares = _buyAndSend(owner, p.index, amount - fee, p.maxCostBps, minShares);
        emit RecurringBought(owner, p.index, id, bytes32(0), amount, shares, fee);
    }

    /// @notice Before a new plan: closes the owner's ended plans, closes all their open plans if the approval no longer
    /// covers them plus `budget` (it was lowered since), then requires the approval to cover `budget`, the open-plan
    /// cap, and commits `budget`.
    function _reserve(address owner, uint256 budget) internal {
        _closeEnded(owner);
        uint256 approved = IERC20(USDC).allowance(owner, address(this));
        if (approved < committed[owner] + budget) _closeAll(owner, CLOSED_UNDER_APPROVED);
        if (approved < budget) revert NotApproved();
        if (_openOf[owner].length >= MAX_PLANS_PER_OWNER) revert TooManyPlans();
        committed[owner] += budget;
    }

    function _close(uint256 id, uint8 reason) internal {
        Plan storage p = _plans[id];
        p.cancelled = true;
        committed[p.owner] -= p.remaining;
        uint256[] storage open = _openOf[p.owner];
        for (uint256 i; i < open.length; i++) {
            if (open[i] != id) continue;
            open[i] = open[open.length - 1];
            open.pop();
            break;
        }
        emit PlanClosed(id, p.owner, reason);
    }

    function _closeAll(address owner, uint8 reason) internal {
        uint256[] storage open = _openOf[owner];
        while (open.length > 0) _close(open[open.length - 1], reason);
    }

    function _closeEnded(address owner) internal {
        uint256[] storage open = _openOf[owner];
        for (uint256 i = open.length; i > 0; i--) {
            if (block.timestamp >= _plans[open[i - 1]].end) _close(open[i - 1], CLOSED_ENDED);
        }
    }

    /// @notice Pays `keeperFee` of the USDC already in this contract to the caller, unless the caller is the owner.
    function _payFee(address owner, uint32 keeperFee) internal returns (uint256 fee) {
        if (keeperFee == 0 || msg.sender == owner) return 0;
        fee = keeperFee;
        IERC20(USDC).safeTransfer(msg.sender, fee);
    }

    // ── Spend-permission plans ────────────────────────────────────────────────────────────────────────────────────

    /// @notice Runs this period's buy for a spend permission. `signature` is only used the first time (it approves the
    /// permission in the Spend Permission Manager); afterwards pass empty bytes.
    function buyWithPermission(
        ISpendPermissionManager.SpendPermission calldata p,
        bytes calldata signature,
        uint256 minShares
    ) external nonReentrant returns (uint256 shares) {
        if (p.spender != address(this) || p.token != USDC || p.allowance < MIN_AMOUNT || p.allowance > type(uint128).max) {
            revert BadPlan();
        }
        Terms memory t = _terms(p);
        if (block.timestamp >= p.start) _checkCaller(p.account, t.executor, p.start, p.period); // else the manager refuses

        if (!SPEND_PERMISSIONS.isApproved(p)) SPEND_PERMISSIONS.approveWithSignature(p, signature);
        // The manager enforces once per period, the end date and a revoke. The full allowance is one period's buy.
        SPEND_PERMISSIONS.spend(p, p.allowance);
        uint256 fee = _payFee(p.account, t.keeperFee);
        shares = _buyAndSend(p.account, t.index, p.allowance - fee, t.maxCostBps, minShares);
        emit RecurringBought(p.account, t.index, 0, SPEND_PERMISSIONS.getHash(p), p.allowance, shares, fee);
    }

    /// @notice A spend permission's terms, from its signed `extraData`.
    struct Terms {
        address index;
        uint16 maxCostBps;
        address executor;
        uint32 keeperFee;
    }

    function _terms(ISpendPermissionManager.SpendPermission calldata p) internal pure returns (Terms memory t) {
        (t.index, t.maxCostBps, t.executor, t.keeperFee) = abi.decode(p.extraData, (address, uint16, address, uint32));
        if (t.maxCostBps > MAX_COST_BPS || p.period < MIN_PERIOD || t.keeperFee > MAX_KEEPER_FEE) revert BadPlan();
    }

    /// @notice Only the owner or the plan's executor may trigger the buy, except in the last `OPEN_WINDOW` of the period.
    function _checkCaller(address owner, address executor, uint256 start, uint256 period) internal view {
        if (executor == address(0) || msg.sender == executor || msg.sender == owner) return;
        if ((block.timestamp - start) % period < period - OPEN_WINDOW) revert ExecutorOnly();
    }

    // ── Buy ───────────────────────────────────────────────────────────────────────────────────────────────────────

    /// @notice The index's USDC pool. Reverts unless `index` is a Bankr index (hook pool with the index on one side).
    function _poolKey(address index) internal view returns (PoolKey memory key) {
        (key,) = HOOK.poolsOf(index);
        bool usdcIndex = (key.currency0 == USDC && key.currency1 == index) || (key.currency1 == USDC && key.currency0 == index);
        if (key.hooks != address(HOOK) || !usdcIndex) revert NotIndex();
    }

    /// @notice The fewest shares `usdcIn` may buy: NAV value less `maxCostBps`.
    function navFloor(address index, uint256 usdcIn, uint16 maxCostBps) public view returns (uint256) {
        (,, uint256 navPerShareE18, bool complete) = LENS.navUsdE18(index);
        if (!complete || navPerShareE18 == 0) revert NavUnavailable();
        // usdcIn has 6 decimals; shares and NAV have 18. shares = usd / navPerShare.
        return (usdcIn * 1e12 * 1e18 / navPerShareE18) * (10_000 - maxCostBps) / 10_000;
    }

    function _buyAndSend(address to, address index, uint256 usdcIn, uint16 maxCostBps, uint256 minShares)
        internal
        returns (uint256 shares)
    {
        PoolKey memory key = _poolKey(index);
        uint256 floor = navFloor(index, usdcIn, maxCostBps);
        if (minShares > floor) floor = minShares;
        if (floor > type(uint128).max) revert BadPlan();

        // End-to-end check, all in this one transaction (DECISIONS §50): exactly `usdcIn` leaves (`_swap`), at least
        // `floor` index tokens arrive here, the same tokens then arrive in the buyer's own wallet, measured on the
        // wallet after the transfer, and nothing stays behind (`_deliver`). Any miss reverts everything, so the
        // user's USDC never moves.
        uint256 before = IERC20(index).balanceOf(address(this));
        _swap(key, index, usdcIn, floor);
        shares = IERC20(index).balanceOf(address(this)) - before;
        if (shares < floor) revert TooLittleOut(shares, floor);
        shares = _deliver(to, index, shares, floor, before);
    }

    /// @notice One exact-in swap of `usdcIn` USDC for `index` through the Universal Router, paid by this contract
    /// through Permit2. Reverts unless the router took exactly `usdcIn`; leaves no USDC approval behind.
    function _swap(PoolKey memory key, address index, uint256 usdcIn, uint256 floor) internal {
        IERC20(USDC).forceApprove(address(PERMIT2), usdcIn);
        PERMIT2.approve(USDC, address(ROUTER), uint160(usdcIn), uint48(block.timestamp));

        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(USDC, usdcIn, true); // SETTLE, paid by this contract through Permit2
        params[1] = abi.encode(
            ExactInputSingleParams({
                poolKey: key,
                zeroForOne: key.currency0 == USDC,
                // forge-lint: disable-next-line(unsafe-typecast)
                amountIn: uint128(usdcIn), // both entry points cap amounts at uint128 max
                // forge-lint: disable-next-line(unsafe-typecast)
                amountOutMinimum: uint128(floor), // checked by the caller
                hookData: ""
            })
        );
        params[2] = abi.encode(index, floor); // TAKE_ALL to this contract
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(ACTIONS, params);

        uint256 usdcBefore = IERC20(USDC).balanceOf(address(this));
        ROUTER.execute(V4_SWAP, inputs, block.timestamp);
        uint256 usdcAfter = IERC20(USDC).balanceOf(address(this));
        uint256 spent = usdcBefore > usdcAfter ? usdcBefore - usdcAfter : 0;
        if (spent != usdcIn) revert UsdcMismatch(spent, usdcIn);
        IERC20(USDC).forceApprove(address(PERMIT2), 0);
    }

    /// @notice Sends `shares` to the buyer and checks the buyer's own balance went up by at least `floor`, and that
    /// this contract is back to `before`. Returns what the buyer actually received.
    function _deliver(address to, address index, uint256 shares, uint256 floor, uint256 before)
        internal
        returns (uint256 received)
    {
        uint256 walletBefore = IERC20(index).balanceOf(to);
        IERC20(index).safeTransfer(to, shares);
        uint256 walletAfter = IERC20(index).balanceOf(to);
        received = walletAfter > walletBefore ? walletAfter - walletBefore : 0;
        if (received < floor) revert NotDelivered(received, floor);
        uint256 kept = IERC20(index).balanceOf(address(this));
        if (kept != before) revert Leftover(kept > before ? kept - before : before - kept);
    }
}
