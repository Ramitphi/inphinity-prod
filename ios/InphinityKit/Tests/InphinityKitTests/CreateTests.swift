import Foundation
import XCTest
@testable import InphinityKit

/// The Create tab's rules against the web's own answers: `Fixtures/create-web.json` is written by
/// `bun scripts/ios-create-fixtures.ts` from src/lib/create-form.ts, mag7.ts, geo.ts, format.ts and bankr.ts.
final class CreateRulesTests: XCTestCase {
    var web: [String: Any] = [:]

    override func setUpWithError() throws {
        web = try XCTUnwrap(JSONSerialization.jsonObject(with: try fixture("create-web")) as? [String: Any])
    }

    func cases(_ key: String) throws -> [[String: Any]] {
        try XCTUnwrap(web[key] as? [[String: Any]], key)
    }

    func testEqualSplitMatchesWeb() throws {
        for c in try cases("equal") {
            XCTAssertEqual(CreateRules.equal(c["n"] as! Int), c["bps"] as! [Int])
        }
    }

    func testWeightsToBpsMatchWeb() throws {
        for c in try cases("toWeightsBps") {
            let values = (c["values"] as! [NSNumber]).map(\.doubleValue)
            XCTAssertEqual(CreateRules.toWeightsBps(values), c["bps"] as? [Int], "\(values)")
        }
        XCTAssertNil(CreateRules.toWeightsBps([1, 0]))
        XCTAssertNil(CreateRules.toWeightsBps(Array(repeating: 1, count: 101)))
    }

    func testMag7TableMatchesWeb() throws {
        let rows = try cases("mag7")
        XCTAssertEqual(rows.count, Mag7.stocks.count)
        for (row, stock) in zip(rows, Mag7.stocks) {
            XCTAssertEqual(row["symbol"] as? String, stock.symbol)
            XCTAssertEqual(row["feed"] as? String, stock.feed)
            XCTAssertEqual((row["shares"] as? NSNumber)?.doubleValue, stock.shares)
        }
    }

    func testMag7CapWeightsFromSavedFeedAnswer() throws {
        let live = try XCTUnwrap(web["mag7Live"] as? [String: Any])
        let prices = try Mag7.prices(fromRpc: try fixture("mag7-rpc"))
        XCTAssertEqual(prices.map(\.price), (live["prices"] as! [NSNumber]).map(\.doubleValue))
        XCTAssertGreaterThan(prices[0].updatedAt, 1_790_000_000)
        let rows = try XCTUnwrap(Mag7.rows(prices: prices))
        XCTAssertEqual(rows.map(\.bps), live["bps"] as? [Int])
        XCTAssertEqual(rows.reduce(0) { $0 + $1.bps }, 10_000)
    }

    func testMag7RpcBodyIsABatchOfLatestRoundData() throws {
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try Mag7.rpcBody()) as? [[String: Any]])
        XCTAssertEqual(body.count, 7)
        XCTAssertEqual(body[4]["method"] as? String, "eth_call")
        XCTAssertEqual(body[4]["id"] as? Int, 4)
        let params = try XCTUnwrap(body[4]["params"] as? [Any])
        XCTAssertEqual((params[0] as? [String: String])?["to"], "0x04689a41629776563e6822f76f2e57d148d28513")
        XCTAssertEqual((params[0] as? [String: String])?["data"], "0xfeaf968c")
        XCTAssertEqual(params[1] as? String, "latest")
    }

    func testMag7RefusesANegativeOrMissingPrice() {
        let neg = "0x" + String(repeating: "0", count: 64) + String(repeating: "f", count: 64) + String(repeating: "0", count: 64 * 3)
        XCTAssertNil(Mag7.decodeRound(neg))
        XCTAssertNil(Mag7.decodeRound("0x"))
        XCTAssertThrowsError(try Mag7.prices(fromRpc: Data(#"[{"id":0,"error":{"message":"x"}}]"#.utf8)))
    }

    func testFeeSplitMatchesWeb() throws {
        for c in try cases("feeSplit") {
            let s = CreateRules.feeSplit(feeBps: c["fee"] as! Int, holderPct: c["holderPct"] as! Int)
            XCTAssertEqual([s.bankr, s.creator, s.holders], [c["bankr"] as! Int, c["creator"] as! Int, c["holders"] as! Int], "\(c)")
            XCTAssertEqual([s.bankr, s.creator, s.holders].map(CreateRules.feePart), c["text"] as? [String])
        }
    }

    func testBasketProblemsMatchWeb() throws {
        for c in try cases("basketProblem") {
            let bps = c["bps"] as! [Int]
            let picks = bps.enumerated().map { Pick(address: "0x\($0.offset)", bps: $0.element) }
            XCTAssertEqual(CreateRules.basketProblem(picks), c["problem"] as? String, "\(bps)")
        }
    }

    func testNameProblemsMatchWeb() throws {
        for c in try cases("nameProblem") {
            let free = c["free"] as? Bool
            XCTAssertEqual(CreateRules.nameProblem(name: c["name"] as! String, symbol: c["symbol"] as! String, tickerFree: free),
                           c["problem"] as? String, "\(c)")
        }
    }

    func testTotalTextMatchesWeb() throws {
        for c in try cases("totalText") {
            XCTAssertEqual(CreateRules.totalText(c["total"] as! Int), c["text"] as? String)
        }
    }

    func testFirstBuyParsingMatchesWeb() throws {
        for c in try cases("parseUsdc") {
            XCTAssertEqual(Units.parse(c["input"] as! String, decimals: 6), c["raw"] as? String, "\(c["input"]!)")
        }
        XCTAssertEqual(Units.parse("999.9999995", decimals: 6), "1000000000")
        XCTAssertEqual(Units.parse(".5", decimals: 6), "500000")
    }

    func testBlockerTextMatchesWeb() throws {
        for c in try cases("describeBlocker") {
            let b = try JSONDecoder().decode(CreateBlocker.self, from: JSONSerialization.data(withJSONObject: c["blocker"]!))
            XCTAssertEqual(b.webText, c["text"] as? String)
        }
        let short = CreateBlocker(code: "INSUFFICIENT_BALANCE", symbol: "USDC", neededRaw: "106200236")
        XCTAssertEqual(short.plainText, "The wallet needs 106.20 USDC on Base for this (the first buy plus Bankr's small setup amount), and holds less.")
        XCTAssertTrue(short.isAboutWallet)
        XCTAssertEqual(CreateBlocker(code: "SOMETHING_NEW", symbol: "MUc").plainText, "Something new (MUc).")
    }

    func testGeoMatchesWeb() throws {
        for c in try cases("geo") {
            let loc = Geo.parse(c["cookie"] as? String)
            XCTAssertEqual(loc.country, c["country"] as? String)
            XCTAssertEqual(loc.region, c["region"] as? String)
            XCTAssertEqual(Geo.restriction(country: loc.country, region: loc.region), c["restriction"] as? String, "\(c)")
        }
    }

    func testGeoFromSetCookieAndGates() {
        let loc = Geo.fromSetCookie("other=1; Path=/, inphinity_geo=IN-MH; Path=/; Max-Age=3600; SameSite=Lax; Secure")
        XCTAssertEqual(loc, Geo.Location(country: "IN", region: "MH"))
        XCTAssertEqual(Geo.fromSetCookie("inphinity_geo=UA%2D43; Path=/"), Geo.Location(country: "UA", region: "43"))
        XCTAssertEqual(Geo.fromSetCookie(nil), .unknown)
        XCTAssertEqual(Geo.entryGate(Geo.Location(country: "US", region: "CA"), attested: true),
                       Geo.Gate(ok: false, blocked: "the US", unknown: false, needsAttestation: false))
        XCTAssertEqual(Geo.entryGate(Geo.Location(country: "IN", region: "MH"), attested: false),
                       Geo.Gate(ok: false, blocked: nil, unknown: false, needsAttestation: true))
        XCTAssertEqual(Geo.entryGate(.unknown, attested: false),
                       Geo.Gate(ok: false, blocked: nil, unknown: true, needsAttestation: true))
        XCTAssertTrue(Geo.entryGate(.unknown, attested: true).ok)
    }
}

final class CreateRequestTests: XCTestCase {
    func webCases(_ key: String) throws -> [[String: Any]] {
        let web = try XCTUnwrap(JSONSerialization.jsonObject(with: try fixture("create-web")) as? [String: Any])
        return try XCTUnwrap(web[key] as? [[String: Any]])
    }

    /// JSON as a comparable object (key order is not part of JSON's meaning).
    func object(_ data: Data) throws -> NSDictionary {
        try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? NSDictionary)
    }

    func draft(from form: [String: Any]) -> (CreateDraft, [String]) {
        var d = CreateDraft()
        d.name = form["name"] as! String
        d.symbol = form["symbol"] as! String
        let comps = form["components"] as! [[String: Any]]
        d.picks = comps.map { Pick(address: $0["address"] as! String, bps: $0["bps"] as! Int) }
        d.rebalance = RebalanceChoice(rawValue: form["rebalance"] as! String)!
        d.drift = form["drift"] as! Int
        d.feeBps = form["feeBps"] as! Int
        d.holderPct = form["holderPct"] as! Int
        // The fixture holds the parsed raw amount; type it back as USDC.
        let raw = Double(form["firstBuyRaw"] as! String)! / 1e6
        d.firstBuy = CreateLink.jsNumber(raw)
        return (d, d.picks.map(\.address))
    }

    func testCreateBodyEncodesToTheWebsJSON() throws {
        for c in try webCases("createBody") {
            let (d, board) = draft(from: c["form"] as! [String: Any])
            let body = d.body(board: board)
            XCTAssertEqual(try object(JSONEncoder().encode(body)), try object(Data((c["body"] as! String).utf8)))
            let quote = AccountCreateBody(account: c["account"] as! String, body: body)
            XCTAssertEqual(try object(JSONEncoder().encode(quote)), try object(Data((c["quoteCreate"] as! String).utf8)))
            // And it decodes back to the same body.
            XCTAssertEqual(try JSONDecoder().decode(CreateBody.self, from: Data((c["body"] as! String).utf8)), body)
        }
    }

    func testHandoffURLMatchesWebsCreateLink() throws {
        for c in try webCases("createLink") {
            let p = c["params"] as! [String: Any]
            let params = CreateLink.Params(
                basket: (p["basket"] as? [[String: Any]] ?? []).map { ($0["symbol"] as! String, $0["bps"] as! Int) },
                name: p["name"] as? String, symbol: p["symbol"] as? String,
                rebalance: (p["rebalance"] as? String).flatMap(RebalanceChoice.init(rawValue:)),
                drift: p["drift"] as? Int, feeBps: p["feeBps"] as? Int, holderPct: p["holderPct"] as? Int,
                firstBuy: p["firstBuy"] as? String, review: p["review"] as? Bool ?? false)
            XCTAssertEqual(CreateLink.url(base: Inphinity.site, params).absoluteString, c["url"] as? String)
        }
    }

    func testRequestBuildsTheFullHandoff() throws {
        let eligible = try JSONDecoder().decode(ComponentList.self, from: try fixture("bankr-components")).components
        var d = CreateDraft()
        let nvda = try XCTUnwrap(eligible.first { $0.symbol == "NVDAc" })
        let mu = try XCTUnwrap(eligible.first { $0.symbol == "MUc" })
        let board = eligible.map(\.address)
        d.toggle(nvda.address, board: board)
        d.toggle(mu.address, board: board)
        d.setWeight(nvda.address, bps: 6000)
        d.setWeight(mu.address, bps: 4000)
        d.name = "Chips & Memory"
        d.symbol = "chips"
        d.rebalance = .autoDrift
        d.drift = 70
        d.feeBps = 75
        d.holderPct = 25
        d.firstBuy = "150.50"
        let req = d.request(eligible: eligible)
        // Board order: MU comes before NVDA in Bankr's list.
        XCTAssertEqual(req.body.components.map(\.weightBps), [4000, 6000])
        XCTAssertEqual(req.webURL.absoluteString,
                       "https://inphinity.trade/create?basket=MUc%3A4000%2CNVDAc%3A6000&name=Chips+%26+Memory&symbol=CHIPS&rebalance=auto-drift&drift=70&fee=75&holders=25&firstBuy=150.5&review=1")
    }

    @MainActor
    func testWebHandoffCreatorOpensTheLink() async throws {
        final class Box: @unchecked Sendable { var url: URL? }
        let box = Box()
        let creator = WebHandoffCreator { box.url = $0 }
        var d = CreateDraft()
        d.picks = [Pick(address: "0xA", bps: 5000), Pick(address: "0xB", bps: 5000)]
        d.name = "Two"
        d.symbol = "TWO"
        let req = CreateRequest(body: d.body(board: ["0xA", "0xB"]), symbols: ["0xa": "AAPLc", "0xb": "MSFTc"])
        let result = try await creator.create(req)
        XCTAssertEqual(result, .handedOff(req.webURL))
        XCTAssertEqual(box.url?.absoluteString,
                       "https://inphinity.trade/create?basket=AAPLc%3A5000%2CMSFTc%3A5000&name=Two&symbol=TWO&rebalance=auto-monthly&fee=50&holders=0&firstBuy=105&review=1")
    }
}

final class CreateDraftTests: XCTestCase {
    let board = ["0x1", "0x2", "0x3", "0x4"]

    func testToggleKeepsBoardOrderAndSplitsEqually() {
        var d = CreateDraft()
        d.toggle("0x3", board: board)
        d.toggle("0x1", board: board)
        // The web: `now` in board order, the new stock appended, then split.
        XCTAssertEqual(d.picks, [Pick(address: "0x3", bps: 5000), Pick(address: "0x1", bps: 5000)])
        d.toggle("0x2", board: board)
        XCTAssertEqual(d.picks, [Pick(address: "0x1", bps: 3334), Pick(address: "0x3", bps: 3333), Pick(address: "0x2", bps: 3333)])
        d.toggle("0x3", board: board)
        XCTAssertEqual(d.picks, [Pick(address: "0x1", bps: 5000), Pick(address: "0x2", bps: 5000)])
        XCTAssertNil(d.basketProblem)
    }

    func testWeightStepsClampAndExplainTheTotal() {
        var d = CreateDraft()
        d.toggle("0x1", board: board)
        d.toggle("0x2", board: board)
        d.step("0x1", by: 100)
        XCTAssertEqual(d.bps(of: "0x1"), 5100)
        XCTAssertEqual(d.basketProblem, "Weights add up to 101.00%. They need to total 100%.")
        d.setWeight("0x1", bps: 12_000)
        XCTAssertEqual(d.bps(of: "0x1"), 10_000)
        d.setWeight("0x1", bps: 33.5)
        XCTAssertEqual(d.bps(of: "0x1"), 34)
        d.splitEqually(board: board)
        XCTAssertEqual(d.total, 10_000)
    }

    func testMag7Presets() throws {
        let eligible = try JSONDecoder().decode(ComponentList.self, from: try fixture("bankr-components")).components
        var d = CreateDraft()
        d.applyMag7Equal(eligible: eligible)
        XCTAssertEqual(d.picks.count, 7)
        XCTAssertEqual(d.picks.map(\.bps), [1429, 1429, 1429, 1429, 1428, 1428, 1428])
        let rows = try XCTUnwrap(Mag7.rows(prices: try Mag7.prices(fromRpc: try fixture("mag7-rpc"))))
        XCTAssertTrue(d.applyMag7Cap(rows, eligible: eligible))
        XCTAssertEqual(d.preset, .mag7Cap)
        XCTAssertEqual(d.rebalance, .manual)
        XCTAssertEqual(d.name, "Magnificent 7")
        XCTAssertEqual(d.total, 10_000)
        XCTAssertFalse(d.applyMag7Cap(rows, eligible: eligible.filter { $0.symbol != "TSLAc" }))
        d.step(d.picks[0].address, by: -100)
        XCTAssertNil(d.preset, "editing a weight leaves the preset")
    }

    func testTickerCleaning() {
        XCTAssertEqual(CreateRules.cleanTicker("mag-7 ünï!"), "MAG7N")
        XCTAssertEqual(CreateRules.cleanTicker("abcdefghijklmno"), "ABCDEFGHIJ")
        XCTAssertTrue(CreateRules.isTicker("AB"))
        XCTAssertFalse(CreateRules.isTicker("A"))
    }
}

final class BankrAPITests: XCTestCase {
    final class Fake: HTTPTransport, @unchecked Sendable {
        var posted: (URL, Data)?
        var asked: [URL] = []
        func get(_ url: URL) async throws -> (Data, Int) {
            asked.append(url)
            switch url.path {
            case "/indexes/components": return (try fixture("bankr-components"), 200)
            case "/indexes/create-config": return (try fixture("bankr-create-config"), 200)
            case "/indexes/ticker": return (Data(#"{"available":false,"reason":"taken"}"#.utf8), 200)
            default: return (Data(#"{"error":"Not found","details":[{"message":"no route"}]}"#.utf8), 404)
            }
        }
        func post(_ url: URL, json: Data) async throws -> (Data, Int) {
            posted = (url, json)
            return (try fixture("bankr-quote-create"), 200)
        }
    }

    func testReadsSavedBankrAnswers() async throws {
        let fake = Fake()
        let api = BankrAPI(transport: fake)
        let comps = try await api.stockComponents()
        XCTAssertEqual(comps.count, 12)
        XCTAssertTrue(comps.allSatisfy(\.eligible))
        XCTAssertEqual(comps.first { $0.symbol == "NVDAc" }?.depth2PctUsd, 201_333)
        let config = try await api.createConfig()
        XCTAssertEqual(config.bounds.feeBps, .init(min: 25, max: 100, step: 5))
        XCTAssertEqual(config.stockSeedFloorUsd, 100)
        XCTAssertTrue(config.isOpen)
        let free = try await api.tickerAvailable("MAG7")
        XCTAssertFalse(free)
        XCTAssertEqual(fake.asked.last?.absoluteString, "https://api.bankr.bot/indexes/ticker?chain=base&ticker=MAG7")
    }

    func testQuoteCreatePostsTheAccountAndBody() async throws {
        let fake = Fake()
        let body = CreateBody(name: "Two", symbol: "TWO", components: [.init(address: "0xa", weightBps: 5000), .init(address: "0xb", weightBps: 5000)],
                              rebalance: RebalanceChoice.autoMonthly.body(drift: 50), firstBuy: .init(amountRaw: "50000000"),
                              fees: .init(feeBps: 50, holderShareBps: 0))
        let q = try await BankrAPI(transport: fake).quoteCreate(account: "0x1111111111111111111111111111111111111111", body: body)
        XCTAssertEqual(fake.posted?.0.absoluteString, "https://api.bankr.bot/indexes/quote-create")
        let sent = try XCTUnwrap(JSONSerialization.jsonObject(with: fake.posted!.1) as? [String: Any])
        XCTAssertEqual(sent["chain"] as? String, "base")
        XCTAssertEqual(sent["account"] as? String, "0x1111111111111111111111111111111111111111")
        XCTAssertEqual(sent["symbol"] as? String, "TWO")
        XCTAssertNil(sent["description"])
        XCTAssertEqual(q.shares, 0)
        XCTAssertEqual(q.blockers.map(\.code), ["SEED_BELOW_FLOOR", "INSUFFICIENT_BALANCE"])
        XCTAssertEqual(q.blockers[0].plainText, "The first buy must be worth at least $100 (it is $49.99).")
        XCTAssertEqual(q.fees.creatorBps, 30)
    }

    func testBankrErrorsBecomeReadable() async {
        let api = BankrAPI(transport: Fake())
        do {
            _ = try await api.get("indexes/nope", query: [:], as: CreateConfig.self)
            XCTFail("expected an error")
        } catch {
            XCTAssertEqual(error as? APIError, .status(404, message: "Bankr: Not found no route"))
        }
    }
}

final class ShortNameTests: XCTestCase {
    func testShortNames() {
        XCTAssertEqual(CreateRules.shortName("Micron Technology, Inc."), "Micron")
        XCTAssertEqual(CreateRules.shortName("Meta Platforms, Inc."), "Meta")
        XCTAssertEqual(CreateRules.shortName("Space Exploration Technologies Corp."), "SpaceX")
        XCTAssertEqual(CreateRules.shortName("Apple Inc."), "Apple")
        XCTAssertEqual(CreateRules.shortName("Inc."), "Inc.")
    }
}
