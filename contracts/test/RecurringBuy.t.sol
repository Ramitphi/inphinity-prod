// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {RecurringBuy, IIndexLens} from "../RecurringBuy.sol";
import {KeeperRelay} from "../KeeperRelay.sol";

interface ICoinbaseSmartWalletFactory {
    function createAccount(bytes[] calldata owners, uint256 nonce) external payable returns (address);
}

interface IPermit2Transfer {
    function transferFrom(address from, address to, uint160 amount, address token) external;
}

/// @notice Stands in for the Universal Router on the fork: pulls the USDC through Permit2 (as the real router does)
/// and pays index tokens at NAV less `costBps`. The real swap through Bankr's hook can't run on a fork (Coinbase's
/// stocks are Base precompiles), so scripts/recurring-simulate.ts checks it against live Base state instead.
contract MockRouter {
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    uint256 public costBps;
    uint256 public navPerShare;
    bool public reenter;
    /// @notice Share of the USDC the router takes, in bps (10_000 = all of it, as the real router does).
    uint256 public takeBps = 10_000;
    /// @notice Where the router pays the index tokens; zero = the caller (as the real router's TAKE_ALL does).
    address public payTo;

    function misbehave(uint256 takeBps_, address payTo_) external {
        takeBps = takeBps_;
        payTo = payTo_;
    }

    function set(uint256 costBps_, uint256 navPerShare_) external {
        costBps = costBps_;
        navPerShare = navPerShare_;
    }

    function setReenter(bool on) external {
        reenter = on;
    }

    function execute(bytes calldata commands, bytes[] calldata inputs, uint256) external payable {
        require(commands.length == 1 && commands[0] == 0x10, "not V4_SWAP");
        (bytes memory actions, bytes[] memory params) = abi.decode(inputs[0], (bytes, bytes[]));
        require(keccak256(actions) == keccak256(hex"0b060f"), "actions");
        (address currencyIn, uint256 amountIn, bool payerIsUser) = abi.decode(params[0], (address, uint256, bool));
        require(payerIsUser, "payer");
        (address currencyOut, uint256 minOut) = abi.decode(params[2], (address, uint256));
        IPermit2Transfer(PERMIT2).transferFrom(msg.sender, address(this), uint160(amountIn * takeBps / 10_000), currencyIn);
        if (reenter) RecurringBuy(msg.sender).buyPlan(1, 0);
        uint256 out = (amountIn * 1e30 / navPerShare) * (10_000 - costBps) / 10_000;
        require(out >= minOut, "TAKE_ALL min");
        IERC20(currencyOut).transfer(payTo == address(0) ? msg.sender : payTo, out);
    }
}

contract RecurringBuyTest is Test {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant MAG7 = 0x4A2F6e708868d503fd6401c24Dd13Bb44136591f;
    address constant ROUTER = 0x6fF5693b99212Da76ad316178A184AB56D299b43;
    address constant LENS = 0x0E19BDeB4EF2443413926b9Daa72E484f63BB72b;
    address constant CSW_FACTORY = 0xBA5ED110eFDBa3D005bfC882d75358ACBbB85842;
    uint256 constant NAV = 2e18; // $2 per index token in the mocks
    uint32 constant WEEK = 7 days;

    RecurringBuy rb;
    MockRouter router;
    address user = makeAddr("user");
    address keeper = makeAddr("keeper");

    function setUp() public {
        vm.createSelectFork(vm.envOr("BASE_RPC_URL", string("https://mainnet.base.org")));
        rb = new RecurringBuy();
        vm.etch(ROUTER, address(new MockRouter()).code);
        router = MockRouter(ROUTER);
        router.set(80, NAV); // a 0.8% cost: inside a 3% cap
        router.misbehave(10_000, address(0)); // etched code has no storage: take all the USDC, pay the caller
        deal(MAG7, ROUTER, 1_000_000e18);
        _nav(NAV, true);
        deal(USDC, user, 1_000e6);
    }

    function _nav(uint256 navPerShare, bool complete) internal {
        vm.mockCall(
            LENS,
            abi.encodeWithSelector(IIndexLens.navUsdE18.selector, MAG7),
            abi.encode(uint256(1e24), uint256(1e24), navPerShare, complete)
        );
    }

    function _plan(uint256 amount, uint32 period, uint16 cap) internal returns (uint256 id) {
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        id = rb.createPlan(MAG7, amount, period, 52, cap, address(0), 0);
        vm.stopPrank();
    }

    // ── Approval plans ────────────────────────────────────────────────────────────────────────────────────────────

    function test_weeklyPlan_buysOncePerWeek_toTheOwner() public {
        uint256 id = _plan(25e6, WEEK, 300);
        uint256 got = rb.buyPlan(id, 0); // anyone may trigger (this test contract here)
        assertEq(IERC20(MAG7).balanceOf(user), got);
        assertApproxEqRel(got, 12.5e18 * 9920 / 10_000, 1e12);
        assertEq(IERC20(USDC).balanceOf(user), 975e6);
        assertEq(IERC20(USDC).balanceOf(address(rb)), 0);
        assertEq(IERC20(MAG7).balanceOf(address(rb)), 0);

        vm.expectRevert(RecurringBuy.NotDue.selector);
        rb.buyPlan(id, 0);
        assertFalse(rb.isDue(id));

        vm.warp(block.timestamp + WEEK);
        assertTrue(rb.isDue(id));
        vm.prank(keeper);
        rb.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(user), 950e6);
    }

    function test_dailyAndMonthly() public {
        uint256 daily = _plan(5e6, 1 days, 300);
        uint256 monthly = _plan(100e6, 30 days, 300);
        rb.buyPlan(daily, 0);
        rb.buyPlan(monthly, 0);
        vm.warp(block.timestamp + 1 days);
        rb.buyPlan(daily, 0);
        vm.expectRevert(RecurringBuy.NotDue.selector);
        rb.buyPlan(monthly, 0);
        assertEq(IERC20(USDC).balanceOf(user), 1_000e6 - 5e6 * 2 - 100e6);
    }

    function test_missedPeriods_areSkipped_neverDoubled() public {
        uint256 id = _plan(25e6, WEEK, 300);
        vm.warp(block.timestamp + 3 * WEEK + 1);
        rb.buyPlan(id, 0);
        vm.expectRevert(RecurringBuy.NotDue.selector);
        rb.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(user), 975e6);
    }

    function test_failedBuy_keepsThePeriod_forARetry() public {
        uint256 id = _plan(25e6, WEEK, 300);
        vm.prank(user);
        IERC20(USDC).approve(address(rb), 0); // user pulled the approval for a moment
        vm.expectRevert();
        rb.buyPlan(id, 0);
        vm.prank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        rb.buyPlan(id, 0); // same week, now succeeds
        assertEq(IERC20(USDC).balanceOf(user), 975e6);
    }

    // ── End-to-end delivery check (DECISIONS §50): the buyer's wallet must receive the index, or nothing happens ──

    function test_buyerWalletNotCredited_revertsEverything() public {
        uint256 id = _plan(25e6, WEEK, 300);
        // The index token's transfer to the user "succeeds" but moves nothing (a broken or malicious token).
        vm.mockCall(MAG7, abi.encodeWithSelector(IERC20.transfer.selector, user), abi.encode(true));
        vm.expectPartialRevert(RecurringBuy.NotDelivered.selector);
        rb.buyPlan(id, 0);
        vm.clearMockedCalls();
        _nav(NAV, true);
        assertEq(IERC20(USDC).balanceOf(user), 1_000e6); // the user's USDC never left
        assertEq(IERC20(MAG7).balanceOf(address(rb)), 0);
        assertTrue(rb.isDue(id)); // the period is still open, so the next run retries
        rb.buyPlan(id, 0);
        assertGt(IERC20(MAG7).balanceOf(user), 0);
    }

    function test_routerPaysSomeoneElse_reverts() public {
        uint256 id = _plan(25e6, WEEK, 300);
        router.misbehave(10_000, makeAddr("stranger"));
        vm.expectPartialRevert(RecurringBuy.TooLittleOut.selector);
        rb.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(user), 1_000e6);
        assertEq(IERC20(MAG7).balanceOf(makeAddr("stranger")), 0);
    }

    function test_routerTakesTheWrongUsdc_reverts() public {
        uint256 id = _plan(25e6, WEEK, 300);
        router.misbehave(9_000, address(0)); // takes 90% and still pays
        vm.expectRevert(abi.encodeWithSelector(RecurringBuy.UsdcMismatch.selector, 22.5e6, 25e6));
        rb.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(user), 1_000e6);
        assertEq(IERC20(USDC).balanceOf(address(rb)), 0);
    }

    function test_successfulBuy_leavesNoApprovalOrTokensBehind() public {
        uint256 id = _plan(25e6, WEEK, 300);
        uint256 got = rb.buyPlan(id, 0);
        assertEq(IERC20(MAG7).balanceOf(user), got);
        assertEq(IERC20(USDC).allowance(address(rb), 0x000000000022D473030F116dDEE9F6B43aC78BA3), 0);
        assertEq(IERC20(USDC).balanceOf(address(rb)), 0);
        assertEq(IERC20(MAG7).balanceOf(address(rb)), 0);
    }

    function test_costAboveTheCap_reverts() public {
        uint256 id = _plan(25e6, WEEK, 300);
        router.set(400, NAV); // 4% cost, cap 3%
        vm.expectRevert(); // the router's TAKE_ALL min (our NAV floor) refuses it
        rb.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(user), 1_000e6);
    }

    function test_callerMinShares_isAnExtraFloor() public {
        uint256 id = _plan(25e6, WEEK, 300);
        vm.expectRevert();
        rb.buyPlan(id, 13e18); // above what NAV can give
        rb.buyPlan(id, 12e18);
    }

    function test_staleNav_reverts() public {
        uint256 id = _plan(25e6, WEEK, 300);
        _nav(NAV, false);
        vm.expectRevert(RecurringBuy.NavUnavailable.selector);
        rb.buyPlan(id, 0);
    }

    function test_cancel_onlyOwner() public {
        uint256 id = _plan(25e6, WEEK, 300);
        vm.prank(keeper);
        vm.expectRevert(RecurringBuy.NotOwner.selector);
        rb.cancelPlan(id);
        vm.prank(user);
        rb.cancelPlan(id);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.buyPlan(id, 0);
        vm.prank(user);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.cancelPlan(id); // cancelling twice is refused (it would free a second slot)
    }

    function test_plansPerWallet_capped_andCancelFreesASlot() public {
        uint256 first = _plan(5e6, WEEK, 300);
        for (uint256 i = 1; i < rb.MAX_PLANS_PER_OWNER(); i++) _plan(5e6, WEEK, 300);
        assertEq(rb.openPlans(user), 5);
        vm.prank(user);
        vm.expectRevert(RecurringBuy.TooManyPlans.selector);
        rb.createPlan(MAG7, 5e6, WEEK, 4, 300, address(0), 0);
        vm.prank(user);
        rb.cancelPlan(first);
        assertEq(rb.openPlans(user), 4);
        _plan(5e6, WEEK, 300); // the freed slot can be used again
        assertEq(rb.openPlans(keeper), 0); // the cap is per wallet
    }

    function test_planEnds() public {
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        uint256 id = rb.createPlan(MAG7, 25e6, WEEK, 2, 300, address(0), 0);
        vm.stopPrank();
        rb.buyPlan(id, 0);
        vm.warp(block.timestamp + WEEK);
        rb.buyPlan(id, 0);
        vm.warp(block.timestamp + WEEK);
        vm.expectRevert(RecurringBuy.BadPlan.selector); // both buys done: the plan closed itself
        rb.buyPlan(id, 0);
        assertTrue(rb.plans(id).cancelled);
    }

    function test_planStartsAtSetup_firstBuyRightAway_thenEveryPeriodFromThatMoment() public {
        vm.warp(block.timestamp + 12_345); // any moment of the day
        uint256 t0 = block.timestamp;
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        uint256 id = rb.createPlan(MAG7, 25e6, WEEK, 3, 300, address(0), 0);
        vm.stopPrank();
        assertEq(rb.plans(id).start, t0);
        assertEq(rb.plans(id).end, t0 + 3 * WEEK);
        assertTrue(rb.isDue(id)); // the first period is open at once
        rb.buyPlan(id, 0);
        vm.warp(t0 + WEEK - 1);
        assertFalse(rb.isDue(id)); // the next one opens exactly a week after setup
        vm.warp(t0 + WEEK);
        assertTrue(rb.isDue(id));
    }

    function test_createPlan_validation() public {
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.createPlan(MAG7, 4.99e6, WEEK, 4, 300, address(0), 0); // under the 5 USDC minimum
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.createPlan(MAG7, 25e6, 1 hours, 4, 300, address(0), 0); // shorter than a day
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.createPlan(MAG7, 25e6, WEEK, 4, 1_001, address(0), 0); // cap above 10%
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.createPlan(MAG7, 25e6, WEEK, 0, 300, address(0), 0); // no buys
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.createPlan(MAG7, 25e6, WEEK, 4, 300, address(0), 100_001); // fee above 0.10 USDC
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.createPlan(MAG7, 25e6, 365 days, 11, 300, address(0), 0); // longer than ten years
        vm.expectRevert();
        rb.createPlan(USDC, 25e6, WEEK, 4, 300, address(0), 0); // not a Bankr index
        vm.stopPrank();
    }

    function test_reentrancy_blocked() public {
        uint256 id = _plan(25e6, WEEK, 300);
        router.setReenter(true);
        vm.expectRevert(RecurringBuy.Reentered.selector);
        rb.buyPlan(id, 0);
    }

    // ── Executor window and isDue (QuillShield review, DECISIONS §50) ───────────────────────────────────────────────

    function test_executorWindow_keeperOrOwner_untilTheLastTwoHours() public {
        address stranger = makeAddr("stranger");
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        uint256 id = rb.createPlan(MAG7, 25e6, WEEK, 52, 300, keeper, 0);
        vm.stopPrank();

        // Most of the period: a third party can't pick the moment of the buy.
        vm.prank(stranger);
        vm.expectRevert(RecurringBuy.ExecutorOnly.selector);
        rb.buyPlan(id, 0);
        vm.prank(keeper);
        rb.buyPlan(id, 0);

        // Next period: the owner may always trigger its own buy.
        vm.warp(block.timestamp + WEEK);
        vm.prank(user);
        rb.buyPlan(id, 0);

        // A period the keeper missed: only in its last OPEN_WINDOW may anyone run it, so buys don't depend on the
        // keeper but a third party can't batch everyone's buys at the start of a period.
        vm.warp(block.timestamp + 2 * WEEK - rb.OPEN_WINDOW() - 1);
        vm.prank(stranger);
        vm.expectRevert(RecurringBuy.ExecutorOnly.selector);
        rb.buyPlan(id, 0);
        vm.warp(block.timestamp + 1);
        vm.prank(stranger);
        rb.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(user), 925e6);
    }

    function test_isDue_needsBalanceAndApproval() public {
        uint256 id = _plan(25e6, WEEK, 300);
        assertTrue(rb.isDue(id));
        vm.prank(user);
        IERC20(USDC).approve(address(rb), 24e6);
        assertFalse(rb.isDue(id)); // approval below one buy
        vm.prank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        vm.prank(user);
        IERC20(USDC).transfer(keeper, 980e6);
        assertFalse(rb.isDue(id)); // balance below one buy
        // A plan created with no USDC and no approval (spam) is never due, so keepers don't spend time on it.
        // A plan can't be created without an approval for its budget; with one but no USDC it is never due.
        address spammer = makeAddr("spammer");
        vm.startPrank(spammer);
        vm.expectRevert(RecurringBuy.NotApproved.selector);
        rb.createPlan(MAG7, 5e6, 1 days, 10, 300, address(0), 0);
        IERC20(USDC).approve(address(rb), 50e6);
        uint256 empty = rb.createPlan(MAG7, 5e6, 1 days, 10, 300, address(0), 0);
        vm.stopPrank();
        assertFalse(rb.isDue(empty));
    }

    // ── v2: budget, approval coverage, keeper fee, plansOf (business-logic audit, DECISIONS §50) ─────────────────────

    function _planExact(uint256 amount, uint32 buys) internal returns (uint256 id) {
        // What the app does: approve what is already approved plus this plan's budget, then create.
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), IERC20(USDC).allowance(user, address(rb)) + amount * buys);
        id = rb.createPlan(MAG7, amount, WEEK, buys, 300, address(0), 0);
        vm.stopPrank();
    }

    function test_budget_exactNumberOfBuys_thenCloses() public {
        uint256 id = _planExact(25e6, 3);
        assertEq(rb.committed(user), 75e6);
        for (uint256 i; i < 3; i++) {
            rb.buyPlan(id, 0);
            vm.warp(block.timestamp + WEEK);
        }
        assertTrue(rb.plans(id).cancelled);
        assertEq(rb.plans(id).remaining, 0);
        assertEq(rb.committed(user), 0);
        assertEq(rb.openPlans(user), 0);
        assertEq(IERC20(USDC).balanceOf(user), 925e6);
        assertEq(IERC20(USDC).allowance(user, address(rb)), 0); // the approval was exactly the budget
    }

    function test_twoPlans_shareTheApproval_withoutCuttingEachOther() public {
        uint256 a = _planExact(25e6, 2);
        uint256 b = _planExact(10e6, 4);
        rb.buyPlan(a, 0);
        rb.buyPlan(b, 0);
        vm.warp(block.timestamp + WEEK);
        rb.buyPlan(a, 0);
        rb.buyPlan(b, 0);
        vm.warp(block.timestamp + WEEK);
        assertTrue(rb.isDue(b)); // plan a's buys didn't eat plan b's share of the approval
        rb.buyPlan(b, 0);
        vm.warp(block.timestamp + WEEK);
        rb.buyPlan(b, 0);
        assertEq(IERC20(USDC).balanceOf(user), 1_000e6 - 50e6 - 40e6);
    }

    function test_revokingTheApproval_closesEveryPlan_forGood() public {
        uint256 a = _planExact(25e6, 4);
        uint256 b = _planExact(10e6, 4);
        rb.buyPlan(a, 0);
        vm.prank(user);
        IERC20(USDC).approve(address(rb), 0);
        assertFalse(rb.isDue(b));
        vm.warp(block.timestamp + WEEK);
        vm.expectRevert(RecurringBuy.UnderApproved.selector);
        rb.buyPlan(a, 0);

        rb.closeUnderApproved(user); // anyone (the keeper) closes them once the owner lowered the approval
        assertEq(rb.openPlans(user), 0);
        assertEq(rb.committed(user), 0);

        // Approving again (for anything) doesn't bring them back.
        vm.prank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.buyPlan(a, 0);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.buyPlan(b, 0);
    }

    function test_closeUnderApproved_refused_whileTheApprovalCovers() public {
        _planExact(25e6, 4);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.closeUnderApproved(user);
        assertEq(rb.openPlans(user), 1);
    }

    function test_newPlan_afterARevoke_mustCloseTheOldOnesFirst_neverRevivesThem() public {
        uint256 old = _planExact(25e6, 4);
        vm.prank(user);
        IERC20(USDC).approve(address(rb), 0); // revoked in a wallet tool; nobody closed the plan yet
        // A short approval for a new plan is refused and touches nothing (audit 12 Dec, M-1).
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), 100e6);
        vm.expectRevert(RecurringBuy.NotApproved.selector);
        rb.createPlan(MAG7, 25e6, WEEK, 4, 300, address(0), 0);
        vm.stopPrank();
        assertFalse(rb.plans(old).cancelled);
        // The app closes stopped plans first, on purpose (the approval is back to 0 here), then approves the new budget.
        vm.prank(user);
        IERC20(USDC).approve(address(rb), 0);
        rb.closeUnderApproved(user);
        assertTrue(rb.plans(old).cancelled);
        uint256 fresh = _planExact(25e6, 4);
        rb.buyPlan(fresh, 0);
        vm.expectRevert(RecurringBuy.BadPlan.selector);
        rb.buyPlan(old, 0);
    }

    function test_shortApprovalForASecondPlan_reverts_andKeepsTheFirst() public {
        uint256 a = _planExact(20e6, 52);
        rb.buyPlan(a, 0);
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), 600e6); // a spending cap edited down to "this plan's" 600
        vm.expectRevert(RecurringBuy.NotApproved.selector);
        rb.createPlan(MAG7, 50e6, WEEK, 12, 300, address(0), 0);
        vm.stopPrank();
        assertFalse(rb.plans(a).cancelled);
        assertEq(rb.openPlans(user), 1);
    }

    function test_twoTabs_secondSetupReverts_insteadOfClosingTheFirst() public {
        uint256 old = _planExact(20e6, 52);
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), 1_040e6 + 300e6); // tab 1
        IERC20(USDC).approve(address(rb), 1_040e6 + 500e6); // tab 2 overwrites (approve is absolute)
        uint256 p1 = rb.createPlan(MAG7, 25e6, WEEK, 12, 300, address(0), 0);
        vm.expectRevert(RecurringBuy.NotApproved.selector);
        rb.createPlan(MAG7, 50e6, WEEK, 10, 300, address(0), 0);
        vm.stopPrank();
        assertFalse(rb.plans(old).cancelled);
        assertFalse(rb.plans(p1).cancelled);
    }

    function test_cancel_freesItsBudget_forTheAppToUnapprove() public {
        uint256 a = _planExact(25e6, 4);
        uint256 b = _planExact(10e6, 4);
        rb.buyPlan(a, 0);
        uint256 remaining = rb.plans(a).remaining;
        vm.startPrank(user);
        rb.cancelPlan(a);
        IERC20(USDC).approve(address(rb), IERC20(USDC).allowance(user, address(rb)) - remaining);
        vm.stopPrank();
        assertEq(rb.committed(user), 40e6);
        assertTrue(rb.isDue(b)); // lowering by exactly the cancelled plan's remainder leaves plan b covered
    }

    function test_endedPlan_canBeClosed_andFreesItsSlot() public {
        uint256 id = _planExact(25e6, 2);
        vm.warp(block.timestamp + 3 * WEEK); // missed both periods
        vm.expectRevert(RecurringBuy.PlanEnded.selector);
        rb.buyPlan(id, 0);
        rb.closeEnded(id);
        assertEq(rb.committed(user), 0);
        assertEq(rb.openPlans(user), 0);
    }

    function test_plansOf_listsOnlyTheOwnersPlans() public {
        uint256 a = _planExact(25e6, 2);
        uint256 b = _planExact(10e6, 2);
        vm.prank(user);
        rb.cancelPlan(a);
        // A spammer's plans don't show up in the user's list.
        address spammer = makeAddr("spammer");
        vm.startPrank(spammer);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        rb.createPlan(MAG7, 5e6, WEEK, 2, 300, address(0), 0);
        vm.stopPrank();
        uint256[] memory all = rb.plansOf(user);
        uint256[] memory open = rb.openPlansOf(user);
        assertEq(all.length, 2);
        assertEq(all[0], a);
        assertEq(all[1], b);
        assertEq(open.length, 1);
        assertEq(open[0], b);
    }

    function test_keeperFee_paidToTheCaller_notWhenTheOwnerTriggers() public {
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        uint256 id = rb.createPlan(MAG7, 25e6, WEEK, 52, 300, keeper, 50_000); // 0.05 USDC per buy
        vm.stopPrank();
        vm.prank(keeper);
        uint256 got = rb.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(keeper), 50_000);
        assertEq(IERC20(USDC).balanceOf(user), 975e6); // the user pays exactly the plan's amount
        assertApproxEqRel(got, 24.95e6 * 1e12 / 2 * 9920 / 10_000, 1e12); // 24.95 USDC went into the index
        vm.warp(block.timestamp + WEEK);
        vm.prank(user);
        rb.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(keeper), 50_000); // the owner pays no fee to itself
    }

    function test_keeperFee_countsAgainstTheCostCap() public {
        // A $5 plan with a 1% cap and the 0.10 USDC maximum fee: 2% would go to the fee alone, so the buy is refused
        // rather than costing the user more than their cap (audit, 12 Dec).
        router.set(0, NAV); // a perfect fill: the fee is the only cost
        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), 5e6 * 52);
        uint256 id = rb.createPlan(MAG7, 5e6, WEEK, 52, 100, keeper, 100_000);
        vm.stopPrank();
        vm.prank(keeper);
        vm.expectRevert();
        rb.buyPlan(id, 0);
        // The owner triggering pays no fee, so the same buy fits the cap.
        vm.prank(user);
        rb.buyPlan(id, 0);
    }

    // ── KeeperRelay: the executor plans name, with keys that can be rotated ──────────────────────────────────────

    function test_relay_operatorTriggers_rotation_andFees() public {
        address owner_ = makeAddr("relay owner");
        address oldKey = makeAddr("old keeper key");
        address newKey = makeAddr("new keeper key");
        KeeperRelay relay = new KeeperRelay(rb, owner_, oldKey);

        vm.startPrank(user);
        IERC20(USDC).approve(address(rb), type(uint256).max);
        uint256 id = rb.createPlan(MAG7, 25e6, WEEK, 52, 300, address(relay), 20_000);
        vm.stopPrank();

        // Calling the contract directly with the key is not the executor; through the relay it is.
        vm.prank(oldKey);
        vm.expectRevert(RecurringBuy.ExecutorOnly.selector);
        rb.buyPlan(id, 0);
        vm.prank(oldKey);
        relay.buyPlan(id, 0);
        assertEq(IERC20(USDC).balanceOf(address(relay)), 20_000);

        // The key leaks: the owner swaps it without touching the plan.
        vm.startPrank(owner_);
        relay.setOperator(oldKey, false);
        relay.setOperator(newKey, true);
        vm.stopPrank();
        vm.warp(block.timestamp + WEEK);
        vm.prank(oldKey);
        vm.expectRevert(KeeperRelay.NotOperator.selector);
        relay.buyPlan(id, 0);
        vm.prank(newKey);
        relay.buyPlan(id, 0);

        // Only the owner sets operators and withdraws fees.
        vm.prank(newKey);
        vm.expectRevert(KeeperRelay.NotOwner.selector);
        relay.setOperator(newKey, false);
        vm.prank(newKey);
        vm.expectRevert(KeeperRelay.NotOwner.selector);
        relay.sweep(IERC20(USDC), newKey, 1);
        vm.prank(owner_);
        relay.sweep(IERC20(USDC), owner_, 40_000);
        assertEq(IERC20(USDC).balanceOf(owner_), 40_000);
    }


    // ── Every wallet the same way: a real Coinbase Smart Wallet runs an ordinary approval plan (12 Dec) ─────────────

    function test_coinbaseSmartWallet_approvalPlan_likeAnyWallet() public {
        bytes[] memory owners = new bytes[](1);
        owners[0] = abi.encode(user);
        address wallet = ICoinbaseSmartWalletFactory(CSW_FACTORY).createAccount(owners, 42); // Coinbase's real factory
        assertGt(wallet.code.length, 0);
        deal(USDC, wallet, 200e6);
        // The wallet sends the same two transactions MetaMask does: approve the plan's budget, then create the plan.
        vm.startPrank(wallet);
        IERC20(USDC).approve(address(rb), 25e6 * 4);
        uint256 id = rb.createPlan(MAG7, 25e6, WEEK, 4, 300, keeper, 0);
        vm.stopPrank();
        vm.prank(keeper);
        uint256 got = rb.buyPlan(id, 0);
        assertEq(IERC20(MAG7).balanceOf(wallet), got); // delivered to the smart wallet, without running its code
        assertEq(IERC20(USDC).balanceOf(wallet), 175e6);
        // Revoking in the wallet stops it for good, as for MetaMask.
        vm.prank(wallet);
        IERC20(USDC).approve(address(rb), 0);
        rb.closeUnderApproved(wallet);
        assertTrue(rb.plans(id).cancelled);
    }

    function test_relay_closeUnderApproved() public {
        address key = makeAddr("keeper key");
        KeeperRelay relay = new KeeperRelay(rb, address(this), key);
        _planExact(25e6, 2);
        vm.prank(user);
        IERC20(USDC).approve(address(rb), 0);
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(KeeperRelay.NotOperator.selector);
        relay.closeUnderApproved(user);
        vm.prank(key);
        relay.closeUnderApproved(user);
        assertEq(rb.openPlans(user), 0);
    }

    function test_relay_ownership_twoStep() public {
        address next = makeAddr("next owner");
        KeeperRelay relay = new KeeperRelay(rb, address(this), address(0));
        relay.transferOwnership(next);
        assertEq(relay.owner(), address(this));
        vm.prank(makeAddr("someone"));
        vm.expectRevert(KeeperRelay.NotOwner.selector);
        relay.acceptOwnership();
        vm.prank(next);
        relay.acceptOwnership();
        assertEq(relay.owner(), next);
        vm.expectRevert(KeeperRelay.ZeroAddress.selector);
        new KeeperRelay(rb, address(0), address(0));
    }
}
