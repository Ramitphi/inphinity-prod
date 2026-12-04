import Foundation
import XCTest
@testable import InphinityKit

/// The Swift-built transactions against Base mainnet, with eth_call and state overrides: a fresh address is given
/// USDC, index shares and allowances only inside the simulation (the same method as `scripts/bankr-simulate.ts`).
/// No key, no signature, nothing sent. Opt-in, since it needs the network and a live market:
///   INPHINITY_LIVE=1 swift test --filter LiveSimulationTests
/// `INPHINITY_RPC` picks the RPC (default: the public Base RPC; overrides are not on /api/rpc's allowlist path).
final class LiveSimulationTests: XCTestCase {
    let vault = ProcessInfo.processInfo.environment["INPHINITY_INDEX"] ?? "0x4a2f6e708868d503fd6401c24dd13bb44136591f"
    let me = "0x1111111111111111111111111111111111111111"
    lazy var rpc = RPCClient(url: URL(string: ProcessInfo.processInfo.environment["INPHINITY_RPC"] ?? "https://mainnet.base.org")!)

    override func setUpWithError() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["INPHINITY_LIVE"] == "1", "set INPHINITY_LIVE=1 to simulate against Base")
    }

    /// keccak256(abi.encode(key, slot)): a Solidity mapping entry.
    func mapSlot(_ key: Data, _ slot: Data) -> Data {
        Keccak.hash256(leftPad(key) + leftPad(slot))
    }
    func leftPad(_ d: Data) -> Data { Data(repeating: 0, count: max(0, 32 - d.count)) + d }
    func addr(_ a: String) -> Data { Hex.decode(a)! }
    func slot(_ n: UInt64) -> Data { BigUInt(n).word! }

    /// `me` holds `amount` of `token` (balance mapping at `balanceSlot`), has approved Permit2 for it (allowance mapping
    /// at `allowanceSlot`), and has a Permit2 allowance to the router (Permit2's mapping at slot 1, packed as
    /// nonce | expiration | amount).
    func funded(token: String, balanceSlot: Data, allowanceSlot: Data, amount: BigUInt) -> StateOverride {
        let bal = mapSlot(addr(me), balanceSlot)
        let allowance = mapSlot(addr(Bankr.permit2), mapSlot(addr(me), allowanceSlot))
        let p2 = mapSlot(addr(Bankr.universalRouter), mapSlot(addr(token), mapSlot(addr(me), slot(1))))
        let expiration = BigUInt(UInt64(Date().timeIntervalSince1970) + 86_400).word!.suffix(6)
        let packed = Data(repeating: 0, count: 6) + expiration + Data(repeating: 0xff, count: 20)
        return [
            token: [Hex.encode(bal): Hex.encode(amount.word!), Hex.encode(allowance): Hex.encode(amount.word!)],
            Bankr.permit2: [Hex.encode(p2): Hex.encode(packed)],
        ]
    }

    static let usdcBalances = BigUInt(9).word!           // FiatToken v2.2 `balanceAndBlacklistStates`
    static let usdcAllowances = BigUInt(10).word!        // FiatToken `allowed`
    static let ozBalances = Hex.decode("0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00")! // ERC-7201

    /// Finds `token`'s balance mapping slot by overriding candidates and reading balanceOf (bankr-simulate.ts).
    func balanceSlot(_ token: String) async throws -> Data {
        for candidate in [Self.ozBalances] + (0..<16).map({ slot(UInt64($0)) }) {
            let probe: BigUInt = 123_456_789
            let out = try await rpc.call(from: nil, to: token, data: try Bankr.erc20BalanceOf.encode([.address(me)]), value: BigUInt(),
                                         stateOverride: [token: [Hex.encode(mapSlot(addr(me), candidate)): Hex.encode(probe.word!)]])
            if BigUInt(bigEndian: out) == probe { return candidate }
        }
        throw RPCError.malformed("balance slot not found for \(token)")
    }

    func simulate(_ tx: RawTx, _ overrides: StateOverride) async throws {
        _ = try await rpc.call(from: me, to: tx.to, data: BuilderCode.append(to: tx.data), value: tx.value, stateOverride: overrides)
    }

    func testBuySellRedeemAndClaimBuiltInSwiftWorkOnBase() async throws {
        let key = try await Trade.stablePool(rpc: rpc, vault: vault)
        let now = UInt64(Date().timeIntervalSince1970)
        let deadline = BigUInt(now + 600)

        // Buy 100 USDC → at least the quote minus 1%.
        let usdcIn: BigUInt = 100_000_000
        let shares = try await Trade.quote(rpc: rpc, key: key, currencyIn: Bankr.usdc, amount: usdcIn)
        let buy = RawTx(to: Bankr.universalRouter, data: try Bankr.encodeSwap(key, currencyIn: Bankr.usdc, amountIn: usdcIn, minOut: Bankr.withSlippage(shares, bps: 100), deadline: deadline))
        let usdcFunds = funded(token: Bankr.usdc, balanceSlot: Self.usdcBalances, allowanceSlot: Self.usdcAllowances, amount: usdcIn)
        try await simulate(buy, usdcFunds)
        print("✓ buy 100 USDC → ≥ \(TokenAmount.format(Bankr.withSlippage(shares, bps: 100), decimals: 18)) shares (Swift calldata + Builder Code)")

        // The slippage guard is enforced: a minimum above the quote reverts.
        let greedy = RawTx(to: Bankr.universalRouter, data: try Bankr.encodeSwap(key, currencyIn: Bankr.usdc, amountIn: usdcIn, minOut: shares.multiplied(by: 2), deadline: deadline))
        do { try await simulate(greedy, usdcFunds); XCTFail("a minimum above the quote must revert") } catch { print("✓ buy with minOut above the quote reverts") }

        // Sell back a tenth of those shares (a whole buy's worth can exceed what the pools take at once: SellTooLarge).
        let shareSlot = try await balanceSlot(vault)
        let sellAmount = shares / 10
        let usdcOut: BigUInt
        do { usdcOut = try await Trade.quote(rpc: rpc, key: key, currencyIn: vault, amount: sellAmount) } catch {
            throw XCTSkip("the sell quote reverts right now (\(Bankr.decodeRevert((error as? RPCError)?.revertData)?.name ?? "unknown")); not an encoding problem")
        }
        let sell = RawTx(to: Bankr.universalRouter, data: try Bankr.encodeSwap(key, currencyIn: vault, amountIn: sellAmount, minOut: Bankr.withSlippage(usdcOut, bps: 100), deadline: deadline))
        let allowanceSlot = (BigUInt(bigEndian: shareSlot) + 1).word!
        try await simulate(sell, funded(token: vault, balanceSlot: shareSlot, allowanceSlot: allowanceSlot, amount: sellAmount))
        print("✓ sell \(TokenAmount.format(sellAmount, decimals: 18)) shares → ≥ \(TokenAmount.format(Bankr.withSlippage(usdcOut, bps: 100), decimals: 6)) USDC")

        // Redeem one share for the basket (no approvals).
        let one = BigUInt.pow10(18)
        let preview = try await Trade.previewRedeem(rpc: rpc, vault: vault, shares: one)
        let redeem = RawTx(to: vault, data: try Bankr.encodeRedeem(shares: one, to: me, tokens: preview.tokens, previewAmounts: preview.amounts))
        try await simulate(redeem, [vault: [Hex.encode(mapSlot(addr(me), shareSlot)): Hex.encode(one.word!)]])
        print("✓ redeem 1 share → \(preview.tokens.count) basket tokens")

        // Claim from an address with nothing to claim: the FeeSplitter itself answers NothingToClaim.
        do {
            try await simulate(RawTx(to: Bankr.feeSplitter, data: try Bankr.encodeClaim(account: me, tokens: [Bankr.usdc])), [:])
            XCTFail("an empty claim should revert")
        } catch {
            XCTAssertEqual(Bankr.decodeRevert((error as? RPCError)?.revertData)?.name, "NothingToClaim")
            print("✓ claim(USDC) reaches the FeeSplitter, which answers NothingToClaim for an empty account")
        }
    }

    func testReadsThroughInphinityProxy() async throws {
        let proxy = RPCClient(url: RPCClient.inphinity)
        let chain = try await proxy.chainId()
        XCTAssertEqual(chain, 8453)
        let key = try await Trade.stablePool(rpc: proxy, vault: vault)
        XCTAssertTrue(Bankr.isBankrPool(vault, key))
        let fees = try await Trade.claimable(rpc: proxy, account: me)
        XCTAssertEqual(fees.usdc, 0)
        print("✓ /api/rpc answers chainId 8453, poolsOf and claimable for the native app (no Origin header)")
    }
}
