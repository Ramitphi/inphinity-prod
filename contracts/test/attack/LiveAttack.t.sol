// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {RecurringBuy, IIndexLens} from "../../RecurringBuy.sol";
import {KeeperRelay} from "../../KeeperRelay.sol";

interface IPermit2T {
    function transferFrom(address from, address to, uint160 amount, address token) external;
    function allowance(address, address, address) external view returns (uint160, uint48, uint48);
}

interface IFiat {
    function blacklist(address) external;
}

/// @notice Stand-in for the Universal Router (the real swap can't run locally: Coinbase B20 stocks revert in the
/// local EVM, see Probe.t.sol). Pulls USDC through Permit2 like the real router and pays index tokens at
/// `payNav` less `costBps`. Optional attacker callback during the swap (a malicious component / hook / router).
contract AttackRouter {
    error V4TooLittleReceived(uint256 minAmountOutReceived, uint256 amountReceived); // Uniswap v4 periphery
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    uint256 public costBps;
    uint256 public payNav;
    address public cb; // called during the swap, after the USDC was pulled

    function set(uint256 costBps_, uint256 payNav_, address cb_) external {
        costBps = costBps_;
        payNav = payNav_;
        cb = cb_;
    }

    function execute(bytes calldata, bytes[] calldata inputs, uint256) external payable {
        (, bytes[] memory params) = abi.decode(inputs[0], (bytes, bytes[]));
        (address currencyIn, uint256 amountIn,) = abi.decode(params[0], (address, uint256, bool));
        (address currencyOut, uint256 minOut) = abi.decode(params[2], (address, uint256));
        IPermit2T(PERMIT2).transferFrom(msg.sender, address(this), uint160(amountIn), currencyIn);
        if (cb != address(0)) Reenterer(cb).poke();
        uint256 out = (amountIn * 1e30 / payNav) * (10_000 - costBps) / 10_000;
        if (out < minOut) revert V4TooLittleReceived(minOut, out);
        IERC20(currencyOut).transfer(msg.sender, out);
    }
}

/// @notice Runs during a victim's buy (as a malicious component token or hook would) and tries everything.
contract Reenterer {
    RecurringBuy constant RB = RecurringBuy(0xBbdE50fB1Dc9D8Cd9A00093270359bFff868fb1b);
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address public victim;
    uint256 public otherPlan;
    bytes4[] public errs;
    uint256 public successes;

    function arm(address victim_, uint256 otherPlan_) external {
        victim = victim_;
        otherPlan = otherPlan_;
    }

    function _try(address to, bytes memory data) internal {
        (bool ok, bytes memory ret) = to.call(data);
        if (ok) successes++;
        else errs.push(ret.length >= 4 ? bytes4(ret) : bytes4(0));
    }

    function poke() external {
        _try(address(RB), abi.encodeCall(RB.buyPlan, (otherPlan, 0))); // Reentered
        _try(address(RB), abi.encodeCall(RB.closeUnderApproved, (victim))); // BadPlan: still covered
        _try(address(RB), abi.encodeCall(RB.cancelPlan, (otherPlan))); // NotOwner
        _try(address(RB), abi.encodeCall(RB.closeEnded, (otherPlan))); // BadPlan: not ended
        // Spend RecurringBuy's in-flight Permit2 allowance (it approved the router, not us)
        _try(PERMIT2, abi.encodeCall(IPermit2T.transferFrom, (address(RB), address(this), 1, USDC)));
        // Pull the victim's USDC directly (allowance is to RecurringBuy, not to us)
        _try(USDC, abi.encodeCall(IERC20.transferFrom, (victim, address(this), 1)));
    }

    function errCount() external view returns (uint256) {
        return errs.length;
    }
}

/// @notice A plain ERC20 an attacker deploys and tries to pass off as an index.
contract FakeIndex {
    function balanceOf(address) external pure returns (uint256) {
        return 0;
    }
}

/// @notice Contract that reverts on any call (a smart account re-delegated to hostile code).
contract Hostile {
    fallback() external payable {
        revert("hostile owner code ran");
    }
}

/// Adversarial PoCs against the LIVE RecurringBuy and KeeperRelay on a Base fork (real state: plans 1-5, the real
/// hook's poolsOf, real USDC with its blacklist, real Permit2). Only the Universal Router and the lens's NAV for the
/// COMPUTE index are mocked.
contract LiveAttackTest is Test {
    RecurringBuy constant RB = RecurringBuy(0xBbdE50fB1Dc9D8Cd9A00093270359bFff868fb1b);
    KeeperRelay constant RELAY = KeeperRelay(0xf2EC0e0b1c36d4bb7A77cB9877597A0E1B4EC4E4);
    address constant RELAY_OWNER = 0x9f90F409384F5c6b49537D4A6d5bD277b1C0f967;
    address constant KEEPER = 0xde6e8C99A59d3D1eb031F780E88e38f843939Bb6;
    address constant VICTIM = 0x02f9be9D8844aFe421fE622025956340963E7a22; // EIP-7702 MetaMask account
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant IDX = 0x0Bf9B1D2dE9215D8777Aa87fC4071079F0F87129; // COMPUTE
    address constant ROUTER = 0x6fF5693b99212Da76ad316178A184AB56D299b43;
    address constant LENS = 0x0E19BDeB4EF2443413926b9Daa72E484f63BB72b;
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    uint256 constant NAV = 1.2665e18;
    uint32 constant WEEK = 7 days;

    address attacker = makeAddr("attacker");
    AttackRouter router;

    function setUp() public {
        vm.createSelectFork(vm.envOr("BASE_RPC_URL", string("https://base-rpc.publicnode.com")), 41_000_000 + 28_249_035);
        vm.etch(ROUTER, address(new AttackRouter()).code);
        router = AttackRouter(ROUTER);
        router.set(60, NAV, address(0));
        deal(IDX, ROUTER, 1_000_000e18);
        _nav(NAV);
        vm.label(VICTIM, "victim");
    }

    function _nav(uint256 nav) internal {
        vm.mockCall(LENS, abi.encodeWithSelector(IIndexLens.navUsdE18.selector, IDX), abi.encode(uint256(1), uint256(1), nav, true));
    }

    /// Seconds until plan `id`'s next period, plus `into` seconds.
    function _toNextPeriod(uint256 id, uint256 into) internal {
        RecurringBuy.Plan memory p = RB.plans(id);
        uint256 w = (block.timestamp - p.start) / p.period + 1;
        vm.warp(p.start + w * p.period + into);
    }

    function _usdc(address a) internal view returns (uint256) {
        return IERC20(USDC).balanceOf(a);
    }

    // ── 1. A stranger against the victim's live plans ─────────────────────────────────────────────────────────────

    function test_live_strangerCannotCancelCloseOrBuyEarly() public {
        assertEq(RB.committed(VICTIM), 612e6);
        vm.startPrank(attacker);
        vm.expectRevert(RecurringBuy.NotOwner.selector);
        RB.cancelPlan(4);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        RB.closeUnderApproved(VICTIM); // allowance == committed
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        RB.closeEnded(4);
        vm.expectRevert(RecurringBuy.NotDue.selector);
        RB.buyPlan(4, 0); // already bought this period
        vm.stopPrank();

        _toNextPeriod(4, 1 hours); // executor window of the next period
        vm.prank(attacker);
        vm.expectRevert(RecurringBuy.ExecutorOnly.selector);
        RB.buyPlan(4, 0);
        // a relay call from a non-operator
        vm.prank(attacker);
        vm.expectRevert(KeeperRelay.NotOperator.selector);
        RELAY.buyPlan(4, 0);
    }

    function test_live_openWindow_strangerBuys_victimGetsTokens_attackerGetsNothing() public {
        _toNextPeriod(4, WEEK - 2 hours); // last 2 hours: anyone may trigger
        uint256 u0 = _usdc(VICTIM);
        uint256 s0 = IERC20(IDX).balanceOf(VICTIM);
        uint256 a0 = _usdc(attacker);
        vm.prank(attacker);
        uint256 shares = RB.buyPlan(4, 0);
        assertEq(u0 - _usdc(VICTIM), 6e6, "exactly one buy left the victim");
        assertEq(IERC20(IDX).balanceOf(VICTIM) - s0, shares, "all shares to the victim");
        assertEq(_usdc(attacker), a0, "fee 0: the trigger earns nothing");
        assertEq(RB.committed(VICTIM), 606e6);
        assertEq(IERC20(USDC).allowance(VICTIM, address(RB)), 606e6, "allowance and committed move together");
        vm.prank(attacker);
        vm.expectRevert(RecurringBuy.NotDue.selector);
        RB.buyPlan(4, 0);
    }

    // ── 2. Reentrancy from inside the swap (malicious component / hook / router) ───────────────────────────────────

    function test_reentrancy_duringVictimBuy_everythingFails() public {
        Reenterer r = new Reenterer();
        r.arm(VICTIM, 5);
        router.set(60, NAV, address(r));
        _toNextPeriod(4, 1 hours);
        vm.prank(KEEPER);
        RELAY.buyPlan(4, 0);
        assertEq(r.successes(), 0, "no reentrant call succeeded");
        assertEq(r.errCount(), 6);
        assertEq(r.errs(0), RecurringBuy.Reentered.selector);
        assertEq(r.errs(1), RecurringBuy.BadPlan.selector);
        assertEq(r.errs(2), RecurringBuy.NotOwner.selector);
        assertEq(r.errs(3), RecurringBuy.BadPlan.selector);
        // Permit2 allowance and USDC allowance to Permit2 are cleared after the buy
        (uint160 amt,,) = IPermit2T(PERMIT2).allowance(address(RB), USDC, ROUTER);
        assertEq(amt, 0);
        assertEq(IERC20(USDC).allowance(address(RB), PERMIT2), 0);
        assertFalse(RB.plans(5).cancelled);
    }

    // ── 3. Index validation ───────────────────────────────────────────────────────────────────────────────────────

    function test_fakeIndex_rejected() public {
        deal(USDC, attacker, 100e6);
        vm.startPrank(attacker);
        IERC20(USDC).approve(address(RB), type(uint256).max);
        address fake = address(new FakeIndex());
        vm.expectRevert(); // hook: UnknownIndex(fake)
        RB.createPlan(fake, 5e6, 1 days, 10, 100, address(0), 0);
        vm.expectRevert();
        RB.createPlan(USDC, 5e6, 1 days, 10, 100, address(0), 0);
        vm.expectRevert();
        RB.createPlan(0x4200000000000000000000000000000000000006, 5e6, 1 days, 10, 100, address(0), 0);
        vm.stopPrank();
    }

    // ── 4. Donations: stuck forever, nobody can take them, buys still work ─────────────────────────────────────────

    function test_donations_stuck_noOneCanTake_buysUnaffected() public {
        deal(USDC, address(RB), 1_000e6);
        deal(IDX, address(RB), 50e18);
        _toNextPeriod(4, 1 hours);
        vm.prank(KEEPER);
        RELAY.buyPlan(4, 0);
        assertEq(_usdc(address(RB)), 1_000e6);
        assertEq(IERC20(IDX).balanceOf(address(RB)), 50e18);
        // An attacker's own fee plan can't pay itself out of the donation: fee comes from the pulled amount
        deal(USDC, attacker, 5e6);
        vm.startPrank(attacker);
        IERC20(USDC).approve(address(RB), 5e6);
        uint256 id = RB.createPlan(IDX, 5e6, 1 days, 1, 1000, address(0), 100_000);
        RB.buyPlan(id, 0); // attacker as owner: no fee
        vm.stopPrank();
        assertEq(_usdc(address(RB)), 1_000e6, "donation untouched");
    }

    // ── 5. Bankr oracle complete-but-wrong: the floor follows it ──────────────────────────────────────────────────

    function test_wrongNav_floorFollowsOracle_lossBoundedToOneBuyPerPeriod() public {
        _toNextPeriod(4, 1 hours);
        _nav(NAV * 10); // lens says 10x (complete = true)
        router.set(0, NAV * 10, address(0)); // the fill uses the same wrong price
        uint256 s0 = IERC20(IDX).balanceOf(VICTIM);
        vm.prank(KEEPER);
        RELAY.buyPlan(4, 0);
        uint256 got = IERC20(IDX).balanceOf(VICTIM) - s0;
        uint256 fair = 6e6 * 1e30 / NAV;
        console.log("shares got / fair (bps)", got * 10_000 / fair);
        assertLt(got * 10, fair + 1, "victim accepted ~90% loss on this buy");
        // still only one buy per plan per period; the rest of the approval is unreachable this period
        vm.prank(KEEPER);
        vm.expectRevert(RecurringBuy.NotDue.selector);
        RELAY.buyPlan(4, 0);
    }

    // ── 6. KeeperRelay owner / operator compromise ────────────────────────────────────────────────────────────────

    function test_relayOwnerCompromise_canOnlyTimeBuys_cannotTakeFunds() public {
        vm.prank(RELAY_OWNER);
        RELAY.setOperator(attacker, true);
        _toNextPeriod(4, 1 hours); // executor window: the attacker now has the head start
        // A sandwich within the cap is the most it can do: cost 1.99% against a 2% cap fills
        router.set(199, NAV, address(0));
        uint256 s0 = IERC20(IDX).balanceOf(VICTIM);
        vm.prank(attacker);
        RELAY.buyPlan(4, 0);
        assertGt(IERC20(IDX).balanceOf(VICTIM), s0, "tokens still go to the victim");
        // 2.01% would revert
        router.set(201, NAV, address(0));
        vm.prank(attacker);
        vm.expectRevert();
        RELAY.buyPlan(5, 0);
        // The relay holds no user approval: sweep can only move the relay's own balance
        assertEq(IERC20(USDC).allowance(VICTIM, address(RELAY)), 0);
        vm.prank(RELAY_OWNER);
        vm.expectRevert();
        RELAY.sweep(IERC20(USDC), attacker, 1);
        // Operators can't call anything but buyPlan/closeUnderApproved; closeUnderApproved needs a real shortfall
        vm.prank(attacker);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        RELAY.closeUnderApproved(VICTIM);
    }

    function test_relayOwnership_edgeCases() public {
        address a = makeAddr("a");
        address b = makeAddr("b");
        vm.startPrank(RELAY_OWNER);
        RELAY.transferOwnership(a);
        RELAY.transferOwnership(b); // re-point: a can no longer accept
        vm.stopPrank();
        vm.prank(a);
        vm.expectRevert(KeeperRelay.NotOwner.selector);
        RELAY.acceptOwnership();
        vm.prank(RELAY_OWNER);
        RELAY.transferOwnership(address(0)); // cancels
        vm.prank(b);
        vm.expectRevert(KeeperRelay.NotOwner.selector);
        RELAY.acceptOwnership();
        assertEq(RELAY.owner(), RELAY_OWNER);
        // Removing the only operator: app plans then buy only in the open window (or by the owner)
        vm.prank(RELAY_OWNER);
        RELAY.setOperator(KEEPER, false);
        _toNextPeriod(4, 1 hours);
        vm.prank(KEEPER);
        vm.expectRevert(KeeperRelay.NotOperator.selector);
        RELAY.buyPlan(4, 0);
    }

    // ── 7. Smart-account owner: hostile account code never runs in a buy ───────────────────────────────────────────

    function test_7702Owner_hostileCode_neverRuns() public {
        vm.etch(VICTIM, address(new Hostile()).code); // owner re-delegated to code that reverts on any call
        _toNextPeriod(4, 1 hours);
        vm.prank(KEEPER);
        RELAY.buyPlan(4, 0); // still succeeds: only USDC.transferFrom and index.transfer touch the owner
    }

    // ── 8. Circle blacklist of the relay breaks fee plans that name it (fee > 0) ──────────────────────────────────

    function test_blacklistedRelay_feePlansRevert_zeroFeePlansFine() public {
        address u = makeAddr("feeUser");
        deal(USDC, u, 100e6);
        vm.startPrank(u);
        IERC20(USDC).approve(address(RB), 100e6);
        uint256 feePlan = RB.createPlan(IDX, 10e6, 1 days, 5, 1000, address(RELAY), 100_000);
        vm.stopPrank();
        vm.prank(0x1f2e3A640175d20ac31ed523B6733B977173E277); // Circle's blacklister
        IFiat(USDC).blacklist(address(RELAY));
        vm.prank(KEEPER);
        vm.expectRevert(); // fee transfer to the blacklisted relay
        RELAY.buyPlan(feePlan, 0);
        _toNextPeriod(4, 1 hours);
        vm.prank(KEEPER);
        RELAY.buyPlan(4, 0); // fee 0 plans unaffected
    }

    // ── 9. Keeper poisoning input: a 0.10 USDC keeper fee fakes a high "cost" in the revert the keeper parses ──────

    function test_feePlan_fakesHighImpliedCost_forKeeperSeenCost() public {
        address a = makeAddr("poisoner");
        deal(USDC, a, 5e6); // the only capital needed
        vm.startPrank(a);
        IERC20(USDC).approve(address(RB), 5e6 * 365);
        // cap 50 bps (>= Bankr's fee, so the keeper's notNow() doesn't skip it), max keeper fee, names the relay
        uint256 poison = RB.createPlan(IDX, 5e6, 1 days, 365, 50, address(RELAY), 100_000);
        vm.stopPrank();
        router.set(60, NAV, address(0)); // the real cost today: 0.60%
        vm.prank(KEEPER);
        try RELAY.buyPlan(poison, 0) {
            fail();
        } catch (bytes memory err) {
            assertEq(bytes4(err), AttackRouter.V4TooLittleReceived.selector);
            (uint256 floor, uint256 got) = abi.decode(_tail(err), (uint256, uint256));
            // impliedCostBps() in src/lib/recurring-server.ts: 10_000 - got/floor * (10_000 - cap)
            uint256 implied = 10_000 - got * (10_000 - 50) / floor;
            console.log("true cost bps 60, implied cost bps the keeper records:", implied);
            assertGt(implied, 250); // above the app's default cap for a 0.5%-fee index (200-250 bps)
        }
        // A default victim plan (cap 2%) on the same index fills fine at the true cost
        _toNextPeriod(4, 1 hours);
        vm.prank(KEEPER);
        RELAY.buyPlan(4, 0);
    }

    function _tail(bytes memory err) internal pure returns (bytes memory out) {
        out = new bytes(err.length - 4);
        for (uint256 i; i < out.length; i++) out[i] = err[i + 4];
    }
}
