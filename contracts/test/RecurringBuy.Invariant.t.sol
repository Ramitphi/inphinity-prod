// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {RecurringBuy} from "../RecurringBuy.sol";

// Audit harness (12 Dec): RecurringBuy's state machine under random sequences, without a fork. Every external
// dependency is etched at its constant address with a minimal stand-in that behaves like the real one where it matters
// (USDC: `approve` sets an absolute value and `transferFrom` always decrements, as FiatToken v2.2 does).

contract MockToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }

    function transferFrom(address f, address to, uint256 a) external returns (bool) {
        allowance[f][msg.sender] -= a; // reverts on underflow, like USDC
        balanceOf[f] -= a;
        balanceOf[to] += a;
        return true;
    }
}

struct MockPoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

contract MockHook {
    function poolsOf(address vault) external pure returns (MockPoolKey memory s, MockPoolKey memory w) {
        s = MockPoolKey(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913, vault, 0, 60, 0x2Fd0ba044Faa96A9d1B0f010C0Dac3F696aA2888);
        w = s;
    }
}

contract MockLens {
    function navUsdE18(address) external pure returns (uint256, uint256, uint256, bool) {
        return (1e24, 1e24, 1e18, true); // $1 per share
    }
}

contract MockPermit2 {
    mapping(address => mapping(address => mapping(address => uint256))) public allowed;

    function approve(address token, address spender, uint160 amount, uint48) external {
        allowed[msg.sender][token][spender] = amount;
    }

    function transferFrom(address from, address to, uint160 amount, address token) external {
        allowed[from][token][msg.sender] -= amount;
        MockToken(token).transferFrom(from, to, amount);
    }
}

contract MockUR {
    function execute(bytes calldata, bytes[] calldata inputs, uint256) external payable {
        (, bytes[] memory params) = abi.decode(inputs[0], (bytes, bytes[]));
        (address currencyIn, uint256 amountIn,) = abi.decode(params[0], (address, uint256, bool));
        (address currencyOut, uint256 minOut) = abi.decode(params[2], (address, uint256));
        MockPermit2(0x000000000022D473030F116dDEE9F6B43aC78BA3).transferFrom(msg.sender, address(this), uint160(amountIn), currencyIn);
        uint256 out = amountIn * 1e12; // at NAV, no cost
        require(out >= minOut, "min");
        MockToken(currencyOut).mint(msg.sender, out);
    }
}

abstract contract MockedBase is Test {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant INDEX = address(0x1De8);

    function _etchAll() internal {
        vm.etch(USDC, address(new MockToken()).code);
        vm.etch(INDEX, address(new MockToken()).code);
        vm.etch(0x2Fd0ba044Faa96A9d1B0f010C0Dac3F696aA2888, address(new MockHook()).code);
        vm.etch(0x0E19BDeB4EF2443413926b9Daa72E484f63BB72b, address(new MockLens()).code);
        vm.etch(0x000000000022D473030F116dDEE9F6B43aC78BA3, address(new MockPermit2()).code);
        vm.etch(0x6fF5693b99212Da76ad316178A184AB56D299b43, address(new MockUR()).code);
    }
}

contract Handler is Test {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant INDEX = address(0x1De8);
    RecurringBuy public rb;
    address public keeper = makeAddr("keeper");
    address public stranger = makeAddr("stranger");
    address[3] public owners;

    // ghosts
    mapping(uint256 => uint256) public buysOf; // successful buys per plan
    mapping(uint256 => uint256) public buysAllowed; // plan's `buys`
    mapping(uint256 => mapping(uint256 => bool)) public boughtIn; // plan => window => bought
    mapping(uint256 => uint256) public remainingAtClose;
    mapping(uint256 => bool) public seenClosed;
    bool public doubleBuy;
    bool public closedBought;
    bool public tooManyBuys;
    bool public strangerOutsideWindow;
    bool public thirdPartyUnderApproved;
    bool public closedRemainingChanged;
    bool public sharesNotDelivered;
    uint256 public calls;
    uint256 public successfulBuys;
    uint256 public creates;
    uint256 public closesUnderApproved;

    constructor(RecurringBuy rb_) {
        rb = rb_;
        owners = [makeAddr("o1"), makeAddr("o2"), makeAddr("o3")];
        for (uint256 i; i < 3; i++) MockToken(USDC).mint(owners[i], 1e30);
    }

    function _slackOk(address o) internal view returns (bool) {
        return MockToken(USDC).allowance(o, address(rb)) >= rb.committed(o);
    }

    function _snapshotSlack() internal view returns (bool[3] memory ok) {
        for (uint256 i; i < 3; i++) ok[i] = _slackOk(owners[i]);
    }

    function _checkSlack(bool[3] memory before) internal {
        for (uint256 i; i < 3; i++) if (before[i] && !_slackOk(owners[i])) thirdPartyUnderApproved = true;
    }

    function _syncClosed() internal {
        for (uint256 id = 1; id <= rb.planCount(); id++) {
            RecurringBuy.Plan memory p = rb.plans(id);
            if (p.cancelled && !seenClosed[id]) {
                seenClosed[id] = true;
                remainingAtClose[id] = p.remaining;
            } else if (seenClosed[id] && p.remaining != remainingAtClose[id]) {
                closedRemainingChanged = true;
            }
        }
    }

    function _approveFor(address o, uint256 budget, uint256 mode) internal {
        uint256 have = MockToken(USDC).allowance(o, address(rb));
        uint256 committed = rb.committed(o);
        if (mode == 0) MockToken(USDC).approve(address(rb), (have >= committed ? committed : 0) + budget); // the app
        else if (mode == 1) MockToken(USDC).approve(address(rb), budget); // only this plan
        else if (mode == 2) MockToken(USDC).approve(address(rb), have > 1e40 ? have : have + budget); // generous
        // mode 3: keep whatever is there
    }

    // ── actions ──
    struct C {
        address o;
        uint256 amount;
        uint32 period;
        uint32 buys;
        address exec;
        uint32 fee;
    }

    function create(uint256 oSeed, uint256 amtSeed, uint256 perSeed, uint256 buysSeed, uint256 approveMode, bool anyExec)
        external
    {
        calls++;
        C memory c;
        c.o = owners[oSeed % 3];
        c.amount = bound(amtSeed, 5e6, 1_000e6);
        uint32[3] memory ps = [uint32(1 days), uint32(7 days), uint32(30 days)];
        c.period = ps[perSeed % 3];
        c.buys = uint32(bound(buysSeed, 1, 8));
        c.exec = anyExec ? address(0) : keeper;
        c.fee = uint32(amtSeed % 100_001);
        vm.startPrank(c.o);
        _approveFor(c.o, c.amount * c.buys, approveMode % 4);
        _create(c);
        vm.stopPrank();
        _syncClosed();
    }

    function _create(C memory c) internal {
        try rb.createPlan(INDEX, c.amount, c.period, c.buys, 300, c.exec, c.fee) returns (uint256 id) {
            buysAllowed[id] = c.buys;
            creates++;
        } catch {}
    }

    /// Buys an open plan (most sequences should buy, not just fail).
    function buyOpen(uint256 oSeed, uint256 idx, uint256 callerSeed) external {
        uint256[] memory open = rb.openPlansOf(owners[oSeed % 3]);
        if (open.length == 0) return;
        _buy(open[idx % open.length], callerSeed % 4 == 3 ? 2 : callerSeed % 2); // keeper or owner, sometimes stranger
    }

    function buyOpenKeeper(uint256 oSeed, uint256 idx) external {
        uint256[] memory open = rb.openPlansOf(owners[oSeed % 3]);
        if (open.length == 0) return;
        _buy(open[idx % open.length], 0);
    }

    function buy(uint256 idSeed, uint256 callerSeed) external {
        uint256 n = rb.planCount();
        if (n == 0) return;
        _buy(bound(idSeed, 1, n), callerSeed);
    }

    function _buy(uint256 id, uint256 callerSeed) internal {
        calls++;
        RecurringBuy.Plan memory p = rb.plans(id);
        uint256 c = callerSeed % 3;
        address caller = c == 0 ? keeper : c == 1 ? p.owner : stranger;
        bool[3] memory before = _snapshotSlack();
        uint256 wBefore = MockToken(INDEX).balanceOf(p.owner);
        vm.prank(caller);
        try rb.buyPlan(id, 0) returns (uint256 shares) {
            successfulBuys++;
            uint256 window = (block.timestamp - p.start) / p.period;
            if (p.cancelled) closedBought = true;
            if (boughtIn[id][window]) doubleBuy = true;
            boughtIn[id][window] = true;
            if (++buysOf[id] > buysAllowed[id]) tooManyBuys = true;
            if (
                caller == stranger && p.executor != address(0)
                    && (block.timestamp - p.start) % p.period < p.period - rb.OPEN_WINDOW()
            ) strangerOutsideWindow = true;
            if (MockToken(INDEX).balanceOf(p.owner) - wBefore != shares || shares == 0) sharesNotDelivered = true;
        } catch {}
        if (caller != p.owner) _checkSlack(before);
        _syncClosed();
    }

    function cancel(uint256 idSeed) external {
        calls++;
        uint256 n = rb.planCount();
        if (n == 0) return;
        uint256 id = bound(idSeed, 1, n);
        vm.prank(rb.plans(id).owner);
        try rb.cancelPlan(id) {} catch {}
        _syncClosed();
    }

    function closeEnded(uint256 idSeed) external {
        calls++;
        uint256 n = rb.planCount();
        if (n == 0) return;
        bool[3] memory before = _snapshotSlack();
        uint256 id = bound(idSeed, 1, n);
        vm.prank(stranger);
        try rb.closeEnded(id) {} catch {}
        _checkSlack(before);
        _syncClosed();
    }

    function closeUnderApproved(uint256 oSeed) external {
        calls++;
        address o = owners[oSeed % 3];
        bool wasOk = _slackOk(o);
        vm.prank(stranger);
        try rb.closeUnderApproved(o) {
            closesUnderApproved++;
            if (wasOk) thirdPartyUnderApproved = true; // closed although the approval covered everything
        } catch {}
        _syncClosed();
    }

    function setApproval(uint256 oSeed, uint256 mode, uint256 x) external {
        calls++;
        address o = owners[oSeed % 3];
        uint256 have = MockToken(USDC).allowance(o, address(rb));
        uint256 m = mode % 5;
        uint256 v = m == 0 ? 0 : m == 1 ? have / 2 : m == 2 ? (have > 1e40 ? have : have + bound(x, 0, 5_000e6)) : m == 3 ? rb.committed(o) : type(uint256).max;
        vm.prank(o);
        MockToken(USDC).approve(address(rb), v);
    }

    function warp(uint256 s) external {
        calls++;
        vm.warp(block.timestamp + bound(s, 0, 12 days));
    }

    function warpSmall(uint256 s) external {
        calls++;
        vm.warp(block.timestamp + bound(s, 0, 3 hours));
    }

    function ownerAt(uint256 i) external view returns (address) {
        return owners[i];
    }
}

contract RecurringBuyInvariantTest is MockedBase {
    RecurringBuy rb;
    Handler h;

    function setUp() public {
        vm.warp(1_765_500_000);
        _etchAll();
        rb = new RecurringBuy();
        h = new Handler(rb);
        targetContract(address(h));
        bytes4[] memory sel = new bytes4[](10);
        sel[8] = Handler.buyOpen.selector;
        sel[9] = Handler.buyOpenKeeper.selector;
        sel[0] = Handler.create.selector;
        sel[1] = Handler.buy.selector;
        sel[2] = Handler.cancel.selector;
        sel[3] = Handler.closeEnded.selector;
        sel[4] = Handler.closeUnderApproved.selector;
        sel[5] = Handler.setApproval.selector;
        sel[6] = Handler.warp.selector;
        sel[7] = Handler.warpSmall.selector;
        targetSelector(FuzzSelector({addr: address(h), selectors: sel}));
    }

    /// committed[owner] == Σ remaining of the owner's open plans; openOf == the owner's non-closed plans; ≤ 5 open.
    function invariant_committedEqualsOpenRemaining() public view {
        for (uint256 i; i < 3; i++) {
            address o = h.ownerAt(i);
            uint256[] memory open = rb.openPlansOf(o);
            assertLe(open.length, rb.MAX_PLANS_PER_OWNER());
            uint256 sum;
            for (uint256 j; j < open.length; j++) {
                RecurringBuy.Plan memory p = rb.plans(open[j]);
                assertFalse(p.cancelled, "closed plan in openOf");
                assertEq(p.owner, o);
                assertEq(p.remaining % p.amount, 0);
                assertGt(p.remaining, 0, "open plan with nothing left");
                sum += p.remaining;
            }
            assertEq(rb.committed(o), sum, "committed drift");
            uint256[] memory all = rb.plansOf(o);
            uint256 notClosed;
            for (uint256 j; j < all.length; j++) if (!rb.plans(all[j]).cancelled) notClosed++;
            assertEq(notClosed, open.length, "openOf out of sync");
        }
    }

    function invariant_buyRules() public view {
        assertFalse(h.doubleBuy(), "two buys in one period");
        assertFalse(h.closedBought(), "closed plan bought");
        assertFalse(h.tooManyBuys(), "more than `buys` buys");
        assertFalse(h.strangerOutsideWindow(), "stranger bought outside the open window");
        assertFalse(h.sharesNotDelivered(), "shares not delivered to owner");
        assertFalse(h.closedRemainingChanged(), "closed plan changed");
    }

    /// No third party (keeper, stranger) can push an owner under their commitment or close a covered owner's plans.
    function invariant_thirdPartyCannotUnderApprove() public view {
        assertFalse(h.thirdPartyUnderApproved());
    }

    function invariant_contractHoldsNothing() public view {
        assertEq(MockToken(USDC).balanceOf(address(rb)), 0);
        assertEq(MockToken(INDEX).balanceOf(address(rb)), 0);
    }

    function invariant_zz_coverage() public view {
        // Not an assertion of correctness: logged so a run shows the sequences actually exercised buys and closes.
        h.successfulBuys();
    }

    function afterInvariant() public {
        emit log_named_uint("creates", h.creates());
        emit log_named_uint("successful buys", h.successfulBuys());
        emit log_named_uint("closeUnderApproved", h.closesUnderApproved());
    }
}
