import Foundation
import XCTest
@testable import InphinityKit

// MARK: - Fakes

/// A Base RPC that answers eth_call by selector and records what was asked. Never touches the network.
final class FakeRPC: EthReading, @unchecked Sendable {
    var answers: [String: Result<Data, RPCError>] = [:]   // selector hex (or "to:selector") → result
    var gas: BigUInt = 100_000
    var receipts: [String: Receipt] = [:]
    var chain = 8453
    private(set) var calls: [(to: String, data: Data, from: String?)] = []
    private(set) var estimates: [Data] = []
    private let lock = NSLock()

    func call(from: String?, to: String, data: Data, value: BigUInt, stateOverride: StateOverride?) async throws -> Data {
        lock.lock(); defer { lock.unlock() }
        calls.append((to, data, from))
        let sel = Hex.encode(data.prefix(4))
        guard let r = answers["\(to.lowercased()):\(sel)"] ?? answers[sel] else { return Data() }
        return try r.get()
    }
    func estimateGas(from: String, to: String, data: Data, value: BigUInt) async throws -> BigUInt {
        lock.lock(); defer { lock.unlock() }
        estimates.append(data)
        return gas
    }
    func receipt(_ hash: String) async throws -> Receipt? { receipts[hash] }
    func chainId() async throws -> Int { chain }
}

actor FakeWallet: WalletSigner {
    var account: String? = "0x1111111111111111111111111111111111111111"
    var chainId: Int? = 8453
    var switchTo: Int? = 8453
    var reject = false
    private(set) var sent: [WalletTransaction] = []
    private(set) var switches = 0

    func setChain(_ c: Int?, switchTo s: Int?) { chainId = c; switchTo = s }
    func setReject(_ r: Bool) { reject = r }
    func switchToBase() async throws { switches += 1; chainId = switchTo }
    func send(_ tx: WalletTransaction) async throws -> String {
        if reject { throw TxError.rejected }
        sent.append(tx)
        return "0x" + String(repeating: String(sent.count), count: 64)
    }
}

let ME = "0x1111111111111111111111111111111111111111"
func word(_ v: BigUInt) -> Data { v.word! }
func ok(_ hash: String, logs: [Log] = []) -> Receipt { Receipt(transactionHash: hash, status: true, blockNumber: 1, logs: logs) }

final class TxRunnerTests: XCTestCase {
    func testSendSimulatesWithTheBuilderCodeThenAsksTheWalletWithGasPlus35Percent() async throws {
        let rpc = FakeRPC()
        rpc.gas = 2_583_000
        let wallet = FakeWallet()
        let hash = "0x" + String(repeating: "1", count: 64)
        rpc.receipts[hash] = ok(hash)
        let runner = TxRunner(rpc: rpc, wallet: wallet, pollNanos: 1, maxPolls: 3)
        let data = try Bankr.encodeApprove(spender: Bankr.permit2, amount: 5)
        let phases = PhaseLog()
        let done = try await runner.send(RawTx(to: Bankr.usdc, data: data)) { await phases.add($0) }
        XCTAssertEqual(done.hash, hash)
        let sent = await wallet.sent
        XCTAssertEqual(sent.count, 1)
        XCTAssertEqual(sent[0].data, Hex.encode(data + BuilderCode.suffix))
        XCTAssertTrue(sent[0].data.hasSuffix("62635f633876627963696b0b0080218021802180218021802180218021"))
        XCTAssertEqual(sent[0].gas, BigUInt(3_487_050).hexQuantity) // 2,583,000 × 1.35
        XCTAssertEqual(sent[0].chainId, "0x2105")
        XCTAssertEqual(sent[0].to, Bankr.usdc)
        XCTAssertEqual(sent[0].from, ME)
        XCTAssertEqual(sent[0].value, "0x0")
        // Simulated and estimated with the suffix, before the wallet opened.
        XCTAssertEqual(rpc.calls.first?.data, data + BuilderCode.suffix)
        XCTAssertEqual(rpc.estimates, [data + BuilderCode.suffix])
        let seen = await phases.all
        XCTAssertEqual(seen, [.wallet, .confirming(hash: hash)])
    }

    func testAFailedSimulationNeverReachesTheWallet() async throws {
        let rpc = FakeRPC()
        let wallet = FakeWallet()
        let revert = Hex.decode("0xf6cdef70")! // BuyTooSmall()
        rpc.answers[Hex.encode(Bankr.execute.selector)] = .failure(.node(code: 3, message: "execution reverted", data: revert))
        let runner = TxRunner(rpc: rpc, wallet: wallet, pollNanos: 1, maxPolls: 1)
        do {
            _ = try await runner.send(RawTx(to: Bankr.universalRouter, data: try Bankr.execute.encode([.bytes(Data([0x10])), .array([]), .uint(1)]))) { _ in }
            XCTFail("expected a throw")
        } catch {
            XCTAssertEqual(ErrorText.friendly(error, .init(minBuyUsdc: "1.76")), "This amount is too small for every stock in the basket to fill. Try at least $1.76.")
        }
        let sent = await wallet.sent
        XCTAssertTrue(sent.isEmpty)
    }

    func testWrongNetworkSwitchesFirstAndStopsWhenTheWalletStaysElsewhere() async throws {
        let rpc = FakeRPC()
        let hash = "0x" + String(repeating: "1", count: 64)
        rpc.receipts[hash] = ok(hash)
        let wallet = FakeWallet()
        await wallet.setChain(1, switchTo: 8453)
        let runner = TxRunner(rpc: rpc, wallet: wallet, pollNanos: 1, maxPolls: 2)
        let phases = PhaseLog()
        _ = try await runner.send(RawTx(to: Bankr.usdc, data: Data([1, 2, 3, 4]))) { await phases.add($0) }
        let first = await phases.all.first
        XCTAssertEqual(first, .switching)

        await wallet.setChain(1, switchTo: 1)
        do {
            _ = try await runner.send(RawTx(to: Bankr.usdc, data: Data([1, 2, 3, 4]))) { _ in }
            XCTFail("expected wrong network")
        } catch { XCTAssertEqual(error as? TxError, .wrongNetwork(1)) }
        let sent = await wallet.sent
        XCTAssertEqual(sent.count, 1)
    }

    func testRevertedReceiptAndRejection() async throws {
        let rpc = FakeRPC()
        let hash = "0x" + String(repeating: "1", count: 64)
        rpc.receipts[hash] = Receipt(transactionHash: hash, status: false, blockNumber: 1, logs: [])
        let wallet = FakeWallet()
        let runner = TxRunner(rpc: rpc, wallet: wallet, pollNanos: 1, maxPolls: 2)
        do { _ = try await runner.send(RawTx(to: Bankr.usdc, data: Data([1, 2, 3, 4]))) { _ in }; XCTFail() } catch {
            XCTAssertEqual(error as? TxError, .reverted(hash))
            XCTAssertEqual(ErrorText.friendly(error), "The transaction reverted onchain.")
        }
        await wallet.setReject(true)
        do { _ = try await runner.send(RawTx(to: Bankr.usdc, data: Data([1, 2, 3, 4]))) { _ in }; XCTFail() } catch {
            XCTAssertEqual(ErrorText.friendly(error), "Cancelled in your wallet.")
        }
    }
}

actor PhaseLog {
    var all: [TxPhase] = []
    func add(_ p: TxPhase) { all.append(p) }
}

// MARK: - Planning

final class TradePlanTests: XCTestCase {
    let vault = "0x4a2f6e708868d503fd6401c24dd13bb44136591f"
    lazy var key = Bankr.PoolKey(currency0: vault, currency1: Bankr.usdc, fee: 0, tickSpacing: 1, hooks: Bankr.hook)
    lazy var info = Trade.IndexInfo(address: vault, symbol: "MAG7", feeBps: 50, navPerShareUsd: 2.0)

    func rpcWith(erc20: BigUInt, p2: BigUInt, exp: UInt64, quote: BigUInt) throws -> FakeRPC {
        let rpc = FakeRPC()
        rpc.answers[Hex.encode(Bankr.poolsOf.selector)] = .success(try ABI.encode([key.abi, key.abi], as: [Bankr.poolKeyType, Bankr.poolKeyType]))
        rpc.answers["\(Bankr.usdc):\(Hex.encode(Bankr.erc20Allowance.selector))"] = .success(word(erc20))
        rpc.answers["\(vault):\(Hex.encode(Bankr.erc20Allowance.selector))"] = .success(word(erc20))
        rpc.answers["\(Bankr.permit2):\(Hex.encode(Bankr.permit2Allowance.selector))"] = .success(word(p2) + word(BigUInt(exp)) + word(0))
        rpc.answers[Hex.encode(Bankr.quoteExactInputSingle.selector)] = .success(word(quote) + word(100_000))
        return rpc
    }

    func testAFirstBuyTakesApproveThenPermit2ThenTheBuy() async throws {
        let amount: BigUInt = 100_000_000
        // 100 USDC at $2 NAV → 50 shares; quote 49.6 shares (0.8% cost, under fee + 1.5%).
        let rpc = try rpcWith(erc20: 0, p2: 0, exp: 0, quote: BigUInt("49600000000000000000")!)
        let steps = try await Trade.plan(side: .buy, index: info, amount: amount, account: ME, rpc: rpc, clock: { 1_796_000_000 })
        XCTAssertEqual(steps.map(\.id), ["approve", "permit2", "trade"])
        XCTAssertEqual(steps.map(\.title), ["Approve USDC", "Allow the router (Permit2)", "Buy MAG7"])
        XCTAssertEqual(steps[0].why, "Lets Permit2, Uniswap's approval contract, move exactly this much USDC from your wallet. Once per amount.")

        let wallet = FakeWallet()
        for i in 1...3 { let h = "0x" + String(repeating: String(i), count: 64); rpc.receipts[h] = ok(h) }
        let runner = TxRunner(rpc: rpc, wallet: wallet, pollNanos: 1, maxPolls: 2)
        for s in steps { _ = try await s.run(runner) { _ in } }
        let sent = await wallet.sent
        XCTAssertEqual(sent.map(\.to), [Bankr.usdc, Bankr.permit2, Bankr.universalRouter])
        XCTAssertEqual(sent[0].data, Hex.encode(try Bankr.encodeApprove(spender: Bankr.permit2, amount: amount) + BuilderCode.suffix))
        XCTAssertEqual(sent[1].data, Hex.encode(try Bankr.encodePermit2Approve(token: Bankr.usdc, spender: Bankr.universalRouter, amount: amount, expiration: 1_796_001_800) + BuilderCode.suffix))
        let swap = try Bankr.encodeSwap(key, currencyIn: Bankr.usdc, amountIn: amount, minOut: Bankr.withSlippage(BigUInt("49600000000000000000")!, bps: 100), deadline: 1_796_000_600)
        XCTAssertEqual(sent[2].data, Hex.encode(swap + BuilderCode.suffix))
        XCTAssertTrue(sent.allSatisfy { $0.data.hasSuffix(Hex.encode(BuilderCode.suffix).dropFirst(2)) })
    }

    func testAllowancesInPlaceMeansOneStepAndAShortPermit2IsRenewed() async throws {
        let now: UInt64 = 1_796_000_000
        let rpc = try rpcWith(erc20: 10_000_000_000, p2: 10_000_000_000, exp: now + 3600, quote: BigUInt("49600000000000000000")!)
        let steps = try await Trade.plan(side: .buy, index: info, amount: 100_000_000, account: ME, rpc: rpc, clock: { now })
        XCTAssertEqual(steps.map(\.id), ["trade"])
        let rpc2 = try rpcWith(erc20: BigUInt("10000000000000000000000")!, p2: BigUInt("10000000000000000000000")!, exp: now + 60, quote: BigUInt("49600000000000000000")!)
        let steps2 = try await Trade.plan(side: .sell, index: info, amount: BigUInt("1000000000000000000")!, account: ME, rpc: rpc2, clock: { now })
        XCTAssertEqual(steps2.map(\.title), ["Allow the router (Permit2)", "Sell MAG7"])
    }

    func testAPriceThatMovedPastTheFeePlus1Point5PercentStopsBeforeTheWallet() async throws {
        // 100 USDC → 45 shares at $2 NAV is a 10% cost.
        let rpc = try rpcWith(erc20: 10_000_000_000, p2: 10_000_000_000, exp: 1_796_003_600, quote: BigUInt("45000000000000000000")!)
        let steps = try await Trade.plan(side: .buy, index: info, amount: 100_000_000, account: ME, rpc: rpc, clock: { 1_796_000_000 })
        let wallet = FakeWallet()
        let runner = TxRunner(rpc: rpc, wallet: wallet, pollNanos: 1, maxPolls: 1)
        do { _ = try await steps[0].run(runner) { _ in }; XCTFail("expected a refusal") } catch {
            XCTAssertEqual(ErrorText.friendly(error), "The price moved: this trade now costs more than the index fee plus 1.5%. Nothing was sent. Try a smaller amount or try again shortly.")
        }
        let sent = await wallet.sent
        XCTAssertTrue(sent.isEmpty)
    }

    func testRedeemUsesAFreshPreviewAndNeedsNoApproval() async throws {
        let rpc = FakeRPC()
        let tokens = ["0xb200000000000000000000c2e324d24d7eecd1fb", "0xb20000000000000000000078ee7ce2fe4908108c"]
        rpc.answers[Hex.encode(Bankr.previewRedeem.selector)] = .success(try ABI.encode(
            [.array(tokens.map { .address($0) }), .array([.uint(1_000_000), .uint(2_000_000)])], as: [.array(.address), .array(.uint(256))]))
        let steps = try await Trade.plan(side: .redeem, index: info, amount: BigUInt("1000000000000000000")!, account: ME, rpc: rpc)
        XCTAssertEqual(steps.map(\.title), ["Redeem MAG7 for the basket"])
        let h = "0x" + String(repeating: "1", count: 64)
        rpc.receipts[h] = ok(h)
        let wallet = FakeWallet()
        _ = try await steps[0].run(TxRunner(rpc: rpc, wallet: wallet, pollNanos: 1, maxPolls: 2)) { _ in }
        let sent = await wallet.sent
        XCTAssertEqual(sent.first?.to, vault)
        XCTAssertEqual(sent.first?.data, Hex.encode(try Bankr.encodeRedeem(shares: BigUInt("1000000000000000000")!, to: ME, tokens: tokens, previewAmounts: [1_000_000, 2_000_000]) + BuilderCode.suffix))
        // 0.5% below the preview.
        let args = Bankr.redeem.decodeInput(try Bankr.encodeRedeem(shares: 1, to: ME, tokens: tokens, previewAmounts: [1_000_000, 2_000_000]))!
        XCTAssertEqual(args[3].array, [.uint(995_000), .uint(1_990_000)])
    }

    func testClaimStepGoesToTheFixedFeeSplitter() throws {
        XCTAssertNil(try Trade.claimStep(account: ME, usdc: 0, weth: 0))
        let one = try XCTUnwrap(Trade.claimStep(account: ME, usdc: 12_340_000, weth: 0))
        XCTAssertEqual(one.title, "Claim 12.34 USDC")
        let both = try XCTUnwrap(Trade.claimStep(account: ME, usdc: 1_000_000, weth: BigUInt("500000000000000")!))
        XCTAssertEqual(both.title, "Claim 1 USDC + 0.0005 WETH")
    }

    func testFindMinBuyWalksToTheFloorAndGivesUpOnOtherErrors() async {
        let tooSmall = RPCError.node(code: 3, message: "execution reverted", data: Hex.decode("0xf6cdef70"))
        // 7 stocks at 0.5%: the estimate is $1.76; a floor of $1.74 is found by stepping down.
        let floor: BigUInt = 1_740_000
        let down = await Trade.findMinBuy(componentCount: 7, feeBps: 50) { a in if a < floor { throw tooSmall } }
        XCTAssertEqual(down, floor)
        let up = await Trade.findMinBuy(componentCount: 7, feeBps: 50) { a in if a < 1_800_000 { throw tooSmall } }
        XCTAssertEqual(up, 1_800_000)
        let other = await Trade.findMinBuy(componentCount: 7, feeBps: 50) { _ in throw RPCError.node(code: 3, message: "execution reverted", data: Hex.decode("0x2b5e7bb2")) }
        XCTAssertNil(other)
    }

    func testReceivedSumsTransfersToTheWallet() {
        let topic = Keccak.hash256("Transfer(address,address,uint256)")
        let toMe = Data(repeating: 0, count: 12) + Hex.decode(ME)!
        let other = Data(repeating: 0, count: 32)
        let logs = [
            Log(address: vault, topics: [topic, other, toMe], data: word(5)),
            Log(address: vault, topics: [topic, other, toMe], data: word(7)),
            Log(address: vault, topics: [topic, toMe, other], data: word(100)),
            Log(address: Bankr.usdc, topics: [topic, other, toMe], data: word(1)),
        ]
        XCTAssertEqual(Trade.received(logs, token: vault, to: ME), 12)
    }
}

// MARK: - Step flow

@MainActor
final class StepFlowTests: XCTestCase {
    func testStopsAtTheFirstFailureAndRetriesFromThere() async throws {
        let rpc = FakeRPC()
        for i in 1...3 { let h = "0x" + String(repeating: String(i), count: 64); rpc.receipts[h] = ok(h) }
        let wallet = FakeWallet()
        let runner = TxRunner(rpc: rpc, wallet: wallet, pollNanos: 1, maxPolls: 2)
        let fail = Flag()
        await fail.set(true)
        let steps = [
            StepDef.raw(id: "a", title: "A", why: "", pending: "", RawTx(to: Bankr.usdc, data: Data([1, 2, 3, 4]))),
            StepDef(id: "b", title: "B", why: "", pending: "") { r, p in
                if await fail.value { throw TxError.rejected }
                return try await r.send(RawTx(to: Bankr.usdc, data: Data([5, 6, 7, 8])), phase: p)
            },
        ]
        let flow = StepFlow()
        var changes = 0
        flow.onChange = { changes += 1 }
        let first = await flow.start(steps, runner: runner)
        XCTAssertFalse(first)
        XCTAssertEqual(flow.steps.map(\.status), [.done, .failed])
        XCTAssertEqual(flow.steps[1].error, "Cancelled in your wallet.")
        XCTAssertGreaterThan(changes, 3)
        await fail.set(false)
        let second = await flow.retry()
        XCTAssertTrue(second)
        XCTAssertTrue(flow.finished)
        let sent = await wallet.sent
        XCTAssertEqual(sent.count, 2) // step A was not sent again
        XCTAssertEqual(flow.results.count, 2)
    }
}

actor Flag {
    var value = false
    func set(_ v: Bool) { value = v }
}

// MARK: - Small pieces

final class BigUIntABITests: XCTestCase {
    func testArithmeticAndForms() {
        let a = BigUInt("115792089237316195423570985008687907853269984665640564039457584007913129639935")!
        XCTAssertEqual(a, BigUInt.maxValue(bits: 256))
        XCTAssertEqual(a.word, Data(repeating: 0xff, count: 32))
        XCTAssertEqual((a + 1).word, nil)
        XCTAssertEqual(BigUInt(hex: "0x2105"), 8453)
        XCTAssertEqual(BigUInt(8453).hexQuantity, "0x2105")
        XCTAssertEqual(BigUInt().hexQuantity, "0x0")
        XCTAssertEqual((BigUInt("123456789012345678901234567890")! * BigUInt("987654321098765432109876543210")!).description,
                       "121932631137021795226185032733622923332237463801111263526900")
        XCTAssertEqual(BigUInt("1000000000000000000000")! - BigUInt("1")!, BigUInt("999999999999999999999"))
        XCTAssertNil(BigUInt("12a"))
        XCTAssertNil(BigUInt(""))
    }

    func testUnits() {
        XCTAssertEqual(TokenAmount.parse("12.5", decimals: 6), 12_500_000)
        XCTAssertEqual(TokenAmount.parse(".5", decimals: 6), 500_000)
        XCTAssertEqual(TokenAmount.parse("100", decimals: 18), BigUInt("100000000000000000000"))
        XCTAssertNil(TokenAmount.parse("1.1234567", decimals: 6))
        XCTAssertNil(TokenAmount.parse("1,5", decimals: 6))
        XCTAssertNil(TokenAmount.parse("-1", decimals: 6))
        XCTAssertNil(TokenAmount.parse(".", decimals: 6))
        XCTAssertEqual(TokenAmount.format(106_200_172, decimals: 6), "106.200172")
        XCTAssertEqual(TokenAmount.format(BigUInt("500000000000000")!, decimals: 18), "0.0005")
        XCTAssertEqual(TokenAmount.format(0, decimals: 6), "0")
        XCTAssertEqual(CreateCheck.usdc(106_200_172), "106.200172 USDC")
        XCTAssertEqual(CreateCheck.usdc(200_000_000), "200 USDC")
    }

    func testDecodeExactRefusesTrailingBytesAndOddPadding() throws {
        let good = try Bankr.encodeApprove(spender: Bankr.permit2, amount: 5)
        XCTAssertNotNil(Bankr.erc20Approve.decodeExact(good))
        XCTAssertNil(Bankr.erc20Approve.decodeExact(good + Data([0])))
        var dirty = good
        dirty[4] = 1 // a non-zero byte in the address padding
        XCTAssertNil(Bankr.erc20Approve.decodeExact(dirty))
        XCTAssertNil(Bankr.permit2Approve.decodeExact(good))
    }

    func testSelectors() {
        XCTAssertEqual(Hex.encode(Bankr.erc20Approve.selector), "0x095ea7b3")
        XCTAssertEqual(Hex.encode(Bankr.execute.selector), "0x3593564c")
        XCTAssertEqual(Hex.encode(Bankr.permit2Approve.selector), "0x87517c45")
        XCTAssertEqual(CreateCheck.createIndex.signature,
                       "createIndex((string,string,address[],uint16[],(uint8,uint8,uint16),address,address,address,uint256,uint256,uint256,bytes32,uint16,uint16))")
    }

    func testActivityBodyAndRequestBody() throws {
        XCTAssertNil(Activity.body(.create, hash: "0x1234"))
        let body = try XCTUnwrap(Activity.body(.redeem, hash: "0x" + String(repeating: "a", count: 64)))
        let o = try JSONDecoder().decode([String: String].self, from: body)
        XCTAssertEqual(o, ["kind": "redeem", "hash": "0x" + String(repeating: "a", count: 64)])
        let req = try JSONEncoder().encode(AccountCreateBody(account: ME, body: CreateBody(
            name: "X", symbol: "XX", components: [.init(address: "0xb200000000000000000000c2e324d24d7eecd1fb", weightBps: 10000)],
            rebalance: .init(mode: "off", rule: "none", driftBps: 0), firstBuy: .init(amountRaw: "105000000"), fees: .init(feeBps: 50, holderShareBps: 0))))
        let j = try JSONDecoder().decode(JSON.self, from: req)
        XCTAssertEqual(j["chain"], .string("base"))
        XCTAssertEqual(j["account"], .string(ME))
        XCTAssertEqual(j["firstBuy"]?["amountRaw"], .string("105000000"))
    }

    func testCreatedVaultFromTheFactoryEvent() {
        let vault = "0xda8f3aba8bc4fb2276273598f4918f0a8d56f77b"
        let pad = { (a: String) in Data(repeating: 0, count: 12) + Hex.decode(a)! }
        let logs = [Log(address: Bankr.factory, topics: [CreateCheck.indexCreatedTopic, pad(vault), pad(ME)], data: Data())]
        XCTAssertEqual(CreateCheck.createdVault(logs, creator: ME), vault)
        XCTAssertNil(CreateCheck.createdVault(logs, creator: Bankr.usdc))
    }
}
