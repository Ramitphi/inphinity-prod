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
///   this contract, `allowance` USDC per `period`. `extraData` is `abi.encode(index, maxCostBps, executor)`, so the
///   index, the cost cap and the executor are part of what the user signed. The wallet's Spend Permission Manager enforces the amount, the period,
///   the end date and the user's revoke. This contract stores nothing for these plans.
/// - **Approval** (any wallet): the user approves USDC to this contract and calls `createPlan`. This contract
///   enforces one buy per period, the end date and `cancelPlan`.
///
/// Anyone may trigger a due buy: there is no owner, no admin, no upgrade and no fee. Whoever calls can only start a buy
/// the user already set up, for the amount the user set, into the user's own wallet. A plan may name an `executor` (the
/// app's keeper): for the first `EXECUTOR_WINDOW` of each period only the executor or the owner may trigger, so a
/// third party can't pick the moment of a buy that the keeper runs on time; after that anyone may, so buys still run if
/// the keeper is down. A zero executor means anyone, any time. The price floor comes from the
/// index's onchain NAV (Bankr's IndexLens) and the user's `maxCostBps`, so a caller can't make a buy fill badly. The
/// contract holds USDC and index tokens only inside a single call.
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
    /// @notice How long, from the start of each period, only the plan's executor or owner may trigger its buy.
    uint32 public constant EXECUTOR_WINDOW = 2 hours;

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
    }

    /// @notice Approval plans by id (ids start at 1).
    mapping(uint256 => Plan) public plans;
    uint256 public planCount;
    /// @notice Open (not cancelled) approval plans per owner, capped at MAX_PLANS_PER_OWNER.
    mapping(address => uint256) public openPlans;

    event PlanCreated(
        uint256 indexed id,
        address indexed owner,
        address indexed index,
        uint256 amount,
        uint32 period,
        uint40 start,
        uint40 end,
        uint16 maxCostBps,
        address executor
    );
    event PlanCancelled(uint256 indexed id, address indexed owner);
    /// @notice One recurring buy. `planId` is 0 for spend-permission plans; `permissionHash` (the Spend Permission
    /// Manager's own hash, `getHash`) is 0 for approval plans.
    event RecurringBought(
        address indexed account,
        address indexed index,
        uint256 indexed planId,
        bytes32 permissionHash,
        uint256 usdcIn,
        uint256 sharesOut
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
    /// @notice Early in a period only the plan's executor or owner may trigger its buy (`EXECUTOR_WINDOW`).
    error ExecutorOnly();

    bool private transient locked;

    modifier nonReentrant() {
        if (locked) revert Reentered();
        locked = true;
        _;
        locked = false;
    }

    // ── Approval plans ────────────────────────────────────────────────────────────────────────────────────────────

    /// @notice Buys `amount` USDC of `index` every `period` seconds from `start` until `end` (exclusive), pulling USDC
    /// from the caller's approval to this contract. The first buy may happen from `start`. `executor` (usually the app's
    /// keeper, or zero for anyone) gets the first `EXECUTOR_WINDOW` of each period to itself, shared with the owner.
    function createPlan(
        address index,
        uint256 amount,
        uint32 period,
        uint40 start,
        uint40 end,
        uint16 maxCostBps,
        address executor
    ) external returns (uint256 id) {
        if (amount < MIN_AMOUNT || amount > type(uint128).max || period < MIN_PERIOD || maxCostBps > MAX_COST_BPS) {
            revert BadPlan();
        }
        if (start < block.timestamp) start = uint40(block.timestamp);
        if (end <= start) revert BadPlan();
        _poolKey(index); // reverts with NotIndex unless `index` is a Bankr index with a USDC pool
        if (openPlans[msg.sender] >= MAX_PLANS_PER_OWNER) revert TooManyPlans();
        openPlans[msg.sender] += 1;
        id = ++planCount;
        plans[id] = Plan({
            owner: msg.sender,
            start: start,
            end: end,
            maxCostBps: maxCostBps,
            index: index,
            period: period,
            nextWindow: 0,
            cancelled: false,
            amount: amount,
            executor: executor
        });
        emit PlanCreated(id, msg.sender, index, amount, period, start, end, maxCostBps, executor);
    }

    function cancelPlan(uint256 id) external {
        Plan storage p = plans[id];
        if (p.owner != msg.sender) revert NotOwner();
        if (p.cancelled) revert BadPlan();
        p.cancelled = true;
        openPlans[msg.sender] -= 1;
        emit PlanCancelled(id, msg.sender);
    }

    /// @notice True when the plan can buy now: its period hasn't bought yet and the owner's USDC balance and approval
    /// cover the buy (it may still fail on price or a paused market). Keepers use this to skip plans that can't buy.
    function isDue(uint256 id) public view returns (bool) {
        Plan storage p = plans[id];
        if (p.owner == address(0) || p.cancelled || block.timestamp < p.start || block.timestamp >= p.end) return false;
        if ((block.timestamp - p.start) / p.period < p.nextWindow) return false;
        return IERC20(USDC).balanceOf(p.owner) >= p.amount && IERC20(USDC).allowance(p.owner, address(this)) >= p.amount;
    }

    /// @notice Runs this period's buy for an approval plan. `minShares` is an extra floor on top of the NAV floor.
    function buyPlan(uint256 id, uint256 minShares) external nonReentrant returns (uint256 shares) {
        Plan storage p = plans[id];
        if (p.owner == address(0) || p.cancelled) revert BadPlan();
        if (block.timestamp >= p.end) revert PlanEnded();
        if (block.timestamp < p.start) revert NotDue();
        uint256 window = (block.timestamp - p.start) / p.period;
        if (window < p.nextWindow) revert NotDue();
        _checkCaller(p.owner, p.executor, p.start, p.period);
        p.nextWindow = uint32(window + 1); // missed periods are skipped, never bought twice

        IERC20(USDC).safeTransferFrom(p.owner, address(this), p.amount);
        shares = _buyAndSend(p.owner, p.index, p.amount, p.maxCostBps, minShares);
        emit RecurringBought(p.owner, p.index, id, bytes32(0), p.amount, shares);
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
        (address index, uint16 maxCostBps, address executor) = abi.decode(p.extraData, (address, uint16, address));
        if (maxCostBps > MAX_COST_BPS || p.period < MIN_PERIOD) revert BadPlan();
        if (block.timestamp >= p.start) _checkCaller(p.account, executor, p.start, p.period); // else the manager refuses

        if (!SPEND_PERMISSIONS.isApproved(p)) SPEND_PERMISSIONS.approveWithSignature(p, signature);
        // The manager enforces once per period, the end date and a revoke. The full allowance is one period's buy.
        SPEND_PERMISSIONS.spend(p, p.allowance);
        shares = _buyAndSend(p.account, index, p.allowance, maxCostBps, minShares);
        emit RecurringBought(p.account, index, 0, SPEND_PERMISSIONS.getHash(p), p.allowance, shares);
    }

    /// @notice Early in each period (`EXECUTOR_WINDOW`), only the owner or the plan's executor may trigger the buy.
    function _checkCaller(address owner, address executor, uint256 start, uint256 period) internal view {
        if (executor == address(0) || msg.sender == executor || msg.sender == owner) return;
        if ((block.timestamp - start) % period < EXECUTOR_WINDOW) revert ExecutorOnly();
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
