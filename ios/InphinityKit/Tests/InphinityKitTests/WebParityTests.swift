import Foundation
import XCTest
@testable import InphinityKit

/// The Swift transaction layer against fixtures generated from the web app's own code (`bun scripts/ios-fixtures.ts`:
/// src/lib/bankr.ts, funding.ts, tradecost.ts, create-check.ts, geo.ts and ox's ERC-8021 suffix). Every encoder must
/// give the same bytes, every check the same answer and the same words.
final class WebParityTests: XCTestCase {
    var f: JSON!

    override func setUpWithError() throws {
        f = try JSONDecoder().decode(JSON.self, from: try fixture("web-tx"))
    }

    private func str(_ j: JSON?) -> String { j?.string ?? "" }
    private func big(_ j: JSON?) -> BigUInt { BigUInt(str(j))! }
    private func hex(_ j: JSON?) -> String { str(j).lowercased() }
    private func num(_ j: JSON?) -> Double { if case .number(let n)? = j { n } else { .nan } }
    private func flag(_ j: JSON?) -> Bool { if case .bool(let b)? = j { b } else { false } }
    private var me: String { str(f["account"]) }

    func testBuilderCodeSuffixIsByteIdenticalToOx() {
        XCTAssertEqual(Hex.encode(BuilderCode.suffix), hex(f["builderSuffix"]))
        XCTAssertEqual(Hex.encode(BuilderCode.suffix), "0x62635f633876627963696b0b0080218021802180218021802180218021")
        let data = Hex.decode("0x095ea7b3")!
        XCTAssertEqual(Hex.encode(BuilderCode.append(to: data)), "0x095ea7b3" + hex(f["builderSuffix"]).dropFirst(2))
    }

    func testKeccak() {
        for c in f["keccak"]!.array! {
            XCTAssertEqual(Hex.encode(Keccak.hash256(str(c["text"]))), str(c["hash"]), "keccak of \(str(c["text"]).prefix(10))… (\(str(c["text"]).count) bytes)")
        }
    }

    func testPoolsOfDecodesTheLivePoolKey() throws {
        let e = f["encodings"]!
        let index = str(e["index"])
        XCTAssertEqual(Hex.encode(try Bankr.poolsOf.encode([.address(index)])), hex(e["poolsOfCall"]))
        let key = try Bankr.stablePool(fromPoolsOf: Hex.decode(str(e["poolsOfOutput"]))!)
        let k = e["poolKey"]!
        XCTAssertEqual(key, Bankr.PoolKey(currency0: str(k["currency0"]), currency1: str(k["currency1"]), fee: UInt64(num(k["fee"])),
                                          tickSpacing: Int64(num(k["tickSpacing"])), hooks: str(k["hooks"])))
        XCTAssertTrue(Bankr.isBankrPool(index, key))
        XCTAssertFalse(Bankr.isBankrPool(Bankr.usdc, key))
    }

    private func liveKey() throws -> Bankr.PoolKey {
        try Bankr.stablePool(fromPoolsOf: Hex.decode(str(f["encodings"]?["poolsOfOutput"]))!)
    }

    func testSwapEncodingMatchesTheWeb() throws {
        let e = f["encodings"]!
        let key = try liveKey()
        let index = str(e["index"])
        let buy = e["buy"]!, sell = e["sell"]!
        XCTAssertEqual(Hex.encode(try Bankr.encodeSwap(key, currencyIn: Bankr.usdc, amountIn: big(buy["amountIn"]), minOut: big(buy["minOut"]), deadline: big(buy["deadline"]))), hex(buy["data"]))
        XCTAssertEqual(Hex.encode(try Bankr.encodeSwap(key, currencyIn: index, amountIn: big(sell["amountIn"]), minOut: big(sell["minOut"]), deadline: big(sell["deadline"]))), hex(sell["data"]))
        XCTAssertEqual(Hex.encode(try Bankr.encodeQuote(key, currencyIn: Bankr.usdc, amount: big(buy["amountIn"]))), hex(e["quoteBuyCall"]))
        XCTAssertEqual(Hex.encode(try Bankr.encodeQuote(key, currencyIn: index, amount: big(e["redeem"]?["shares"]))), hex(e["quoteSellCall"]))
    }

    func testApprovalsRedeemClaimAndReadsMatchTheWeb() throws {
        let e = f["encodings"]!
        let index = str(e["index"])
        XCTAssertEqual(Hex.encode(try Bankr.encodeApprove(spender: Bankr.permit2, amount: big(e["approveUsdc"]?["amount"]))), hex(e["approveUsdc"]?["data"]))
        let p2 = e["permit2Approve"]!
        XCTAssertEqual(Hex.encode(try Bankr.encodePermit2Approve(token: Bankr.usdc, spender: Bankr.universalRouter, amount: big(p2["amount"]), expiration: UInt64(num(p2["expiration"])))), hex(p2["data"]))
        XCTAssertEqual(Hex.encode(try Bankr.erc20Allowance.encode([.address(me), .address(Bankr.permit2)])), hex(e["erc20AllowanceCall"]))
        XCTAssertEqual(Hex.encode(try Bankr.permit2Allowance.encode([.address(me), .address(Bankr.usdc), .address(Bankr.universalRouter)])), hex(e["permit2AllowanceCall"]))
        XCTAssertEqual(Hex.encode(try Bankr.previewRedeem.encode([.address(index), .uint(big(e["redeem"]?["shares"]))])), hex(e["previewRedeemCall"]))
        XCTAssertEqual(Hex.encode(try Bankr.claimable.encode([.address(me), .address(Bankr.usdc)])), hex(e["claimableCall"]))
        XCTAssertEqual(Hex.encode(try Bankr.erc20BalanceOf.encode([.address(me)])), hex(e["balanceOfCall"]))
        XCTAssertEqual(Hex.encode(try Bankr.navUsdE18.encode([.address(index)])), hex(e["navCall"]))

        // Redeem: the preview's own output decodes to the tokens and amounts the web used, and encodes the same call.
        let r = e["redeem"]!
        let out = try Bankr.previewRedeem.decodeOutput(Hex.decode(str(e["previewRedeemOutput"]))!)
        let tokens = (out[0].array ?? []).compactMap(\.address)
        let amounts = (out[1].array ?? []).compactMap(\.uint)
        XCTAssertEqual(tokens, r["tokens"]!.array!.map { str($0).lowercased() })
        XCTAssertEqual(amounts, r["previewAmounts"]!.array!.map { big($0) })
        XCTAssertEqual(Hex.encode(try Bankr.encodeRedeem(shares: big(r["shares"]), to: me, tokens: tokens, previewAmounts: amounts)), hex(r["data"]))

        XCTAssertEqual(Hex.encode(try Bankr.encodeClaim(account: me, tokens: [Bankr.usdc])), hex(e["claimUsdc"]))
        XCTAssertEqual(Hex.encode(try Bankr.encodeClaim(account: me, tokens: [Bankr.usdc, Bankr.weth])), hex(e["claimBoth"]))
    }

    func testGasBufferSlippageApprovalsMinBuyAndCost() {
        for c in f["gas"]!.array! { XCTAssertEqual(Funding.withGasBuffer(big(c["estimate"])), big(c["limit"]), "gas \(str(c["estimate"]))") }
        for c in f["slippage"]!.array! {
            XCTAssertEqual(Bankr.withSlippage(big(c["quoted"]), bps: Int(num(c["bps"]))), big(c["min"]))
        }
        for c in f["approvals"]!.array! {
            let need = Funding.approvalsNeeded(erc20Allowance: big(c["erc20Allowance"]), permit2Amount: big(c["permit2Amount"]),
                                               permit2Expiration: UInt64(num(c["permit2Expiration"])), amount: big(c["amount"]), now: UInt64(num(c["now"])))
            XCTAssertEqual(need, Funding.Approvals(approve: flag(c["need"]?["approve"]), permit2: flag(c["need"]?["permit2"])), "\(c)")
        }
        for c in f["minBuy"]!.array! {
            XCTAssertEqual(Bankr.estimateMinBuy(componentCount: Int(num(c["components"])), feeBps: Int(num(c["feeBps"]))), big(c["min"]))
        }
        for c in f["cost"]!.array! {
            let v = TradeCost.costVsNav(buy: str(c["side"]) == "buy", amountIn: big(c["amountIn"]), out: big(c["out"]), navPerShare: num(c["nav"]))
            XCTAssertEqual(v!, num(c["cost"]), accuracy: 1e-9)
            XCTAssertEqual(TradeCost.tooCostly(v, feeBps: Int(num(c["feeBps"]))), flag(c["tooCostly"]))
        }
    }

    func testGeoRestrictionAndGates() {
        for c in f["geo"]!.array! {
            XCTAssertEqual(Geo.restriction(country: c["country"]?.string, region: c["region"]?.string), c["blocked"]?.string, "\(c)")
        }
        for c in f["gateCases"]!.array! {
            // The web reads the country from a cookie; the app gets the server's answer for the same country.
            let country = c["country"]?.string
            let answer = Geo.Answer(blocked: Geo.restriction(country: country, region: nil), unknown: country == nil)
            let g = Geo.gates(answer, attested: flag(c["attested"]))
            for (name, gate) in [("entry", g.entry), ("exit", g.exit)] {
                let w = c[name]!
                XCTAssertEqual(gate, Geo.Gate(ok: flag(w["ok"]), blocked: w["blocked"]?.string, unknown: flag(w["unknown"]), needsAttestation: flag(w["needsAttestation"])), "\(name) \(c)")
            }
        }
        // No answer at all (offline): unknown, so Buy and Create still need the attestation.
        XCTAssertEqual(Geo.gates(nil, attested: false).entry, Geo.Gate(ok: false, blocked: nil, unknown: true, needsAttestation: true))
        XCTAssertTrue(Geo.gate(for: .sell, Geo.gates(Geo.Answer(blocked: "the US", unknown: false), attested: false)).ok)
        XCTAssertTrue(Geo.gate(for: .redeem, Geo.gates(Geo.Answer(blocked: "the UK", unknown: false), attested: false)).ok)
        XCTAssertFalse(Geo.gate(for: .buy, Geo.gates(Geo.Answer(blocked: "the US", unknown: false), attested: true)).ok)
    }

    func testRevertDecoding() {
        for c in f["revertSamples"]!.array! {
            let r = Bankr.decodeRevert(Hex.decode(str(c["data"])))
            XCTAssertEqual(r?.name, c["name"]?.string, str(c["data"]).prefix(10) + "…")
            XCTAssertEqual(r?.args.first?.address, c["firstArg"]?.string)
        }
        XCTAssertEqual(Bankr.decodeRevert(Hex.decode(str(f["nothingToClaim"])))?.name, "NothingToClaim")
    }

    func testCheckBuildCreateGivesTheWebsAnswerForEveryCase() throws {
        let cases = f["createCheck"]!.array!
        XCTAssertGreaterThan(cases.count, 40)
        for c in cases {
            let name = str(c["name"])
            let built = try JSONDecoder().decode(BuildCreate.self, from: JSONEncoder().encode(c["built"]!))
            let body = try JSONDecoder().decode(CreateBody.self, from: JSONEncoder().encode(c["body"]!))
            let quoted = c["quoted"]?.string.flatMap { BigUInt($0) }
            let r = CreateCheck.check(built, body: body, account: str(c["account"]), quotedShares: quoted)
            if flag(c["ok"]) {
                guard case .ok(let steps) = r else { XCTFail("\(name): refused \(r)"); continue }
                let want = c["steps"]!.array!
                XCTAssertEqual(steps.map(\.kind.rawValue), want.map { str($0["kind"]) }, name)
                XCTAssertEqual(steps.map(\.title), want.map { str($0["title"]) }, name)
                XCTAssertEqual(steps.map(\.tx.to), want.map { str($0["to"]) }, name)
                XCTAssertEqual(steps.map { Hex.encode($0.tx.data) }, want.map { hex($0["data"]) }, name)
            } else {
                XCTAssertEqual(r, .refused(str(c["reason"])), name)
            }
        }
    }
}
