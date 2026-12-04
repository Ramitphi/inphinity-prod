import XCTest
@testable import InphinityKit

/// The Feed's rule engine against the web's own answers (Fixtures/mandate-web.json, written by
/// `bun scripts/ios-mandate-fixtures.ts` from src/lib/mandate.ts).
final class MandateTests: XCTestCase {
    struct Web: Decodable {
        struct B: Decodable { let address: String; let symbol: String; let name: String; let weights: [String: Int] }
        struct R: Decodable { let interests: [String]; let exclude: [String]; let maxWeightBps: Int; let amountUsd: Double }
        struct S: Decodable { let signal: Signal; let topic: String? }
        struct FixOut: Decodable { let label: String; let maxWeightBps: Int?; let exclude: [String]? }
        struct Out: Decodable {
            let kind: String
            let theme: String?
            let index: String?
            let overlapBps: Int?
            let skipped: [String]?
            let weights: [String: Int]?
            let name: String?
            let symbol: String?
            let title: String?
            let reason: String?
            let fixes: [FixOut]?
            let related: [String]?
            let best: String?
        }
        struct P: Decodable { let rules: String; let story: String; let result: Out }
        struct AllocOut: Decodable { let ok: Bool; let weights: [String: Int]?; let code: String?; let names: Int?; let needBps: Int? }
        struct A: Decodable { let scores: [String: Double]; let cap: Int; let result: AllocOut }
        struct F: Decodable { let amount: Double; let seed: Double; let result: Double }
        let baskets: [B]
        let rules: [String: R]
        let stories: [String: S]
        let proposals: [P]
        let allocations: [A]
        let firstBuys: [F]
    }

    func load() throws -> Web { try JSONDecoder().decode(Web.self, from: fixture("mandate-web")) }

    func testProposalsMatchTheWeb() throws {
        let web = try load()
        let baskets = web.baskets.map { IndexBasket(address: $0.address, symbol: $0.symbol, name: $0.name, weights: $0.weights) }
        XCTAssertEqual(web.proposals.count, 27)
        for p in web.proposals {
            let r = try XCTUnwrap(web.rules[p.rules])
            let m = Mandate(interests: r.interests.compactMap(ThemeId.init(rawValue:)), exclude: r.exclude, maxWeightBps: r.maxWeightBps, amountUsd: r.amountUsd)
            let s = try XCTUnwrap(web.stories[p.story])
            let got = MandateRules.propose(s.signal, m, indexes: baskets, topic: s.topic)
            let at = "\(p.rules)/\(p.story)"
            XCTAssertEqual(got.kind, p.result.kind, at)
            switch got {
            case .offInterest(let best):
                XCTAssertEqual(best?.rawValue, p.result.best, at)
            case .noExposure(let theme, let related):
                XCTAssertEqual(theme.rawValue, p.result.theme, at)
                XCTAssertEqual(related, p.result.related, at)
            case .buy(let theme, let index, let overlap, let skipped):
                XCTAssertEqual(theme.rawValue, p.result.theme, at)
                XCTAssertEqual(index.symbol, p.result.index, at)
                XCTAssertEqual(overlap, p.result.overlapBps, at)
                XCTAssertEqual(skipped.map(\.index.symbol), p.result.skipped, at)
            case .create(let theme, let weights, let name, let symbol, _):
                XCTAssertEqual(theme.rawValue, p.result.theme, at)
                XCTAssertEqual(weights, p.result.weights, at)
                XCTAssertEqual(name, p.result.name, at)
                XCTAssertEqual(symbol, p.result.symbol, at)
            case .blocked(let theme, let title, let reason, let fixes, _):
                XCTAssertEqual(theme.rawValue, p.result.theme, at)
                XCTAssertEqual(title, p.result.title, at)
                XCTAssertEqual(reason, p.result.reason, at)
                XCTAssertEqual(fixes.map(\.label), p.result.fixes?.map(\.label), at)
                XCTAssertEqual(fixes.map(\.maxWeightBps), p.result.fixes?.map(\.maxWeightBps), at)
                XCTAssertEqual(fixes.map(\.exclude), p.result.fixes?.map(\.exclude), at)
            }
        }
    }

    func testAllocateMatchesTheWeb() throws {
        for a in try load().allocations {
            switch MandateRules.allocate(a.scores, capBps: a.cap) {
            case .ok(let ordered):
                XCTAssertTrue(a.result.ok)
                XCTAssertEqual(Dictionary(uniqueKeysWithValues: ordered.map { ($0.symbol, $0.bps) }), a.result.weights)
                XCTAssertEqual(ordered.reduce(0) { $0 + $1.bps }, 10_000)
                XCTAssertTrue(ordered.allSatisfy { $0.bps <= a.cap && $0.bps >= 100 })
            case .tooFew(let n):
                XCTAssertEqual(a.result.code, "too-few"); XCTAssertEqual(n, a.result.names)
            case .cap(let n, let need):
                XCTAssertEqual(a.result.code, "cap"); XCTAssertEqual(n, a.result.names); XCTAssertEqual(need, a.result.needBps)
            }
        }
    }

    func testIndexNamesAndFirstBuy() throws {
        // Equal weights keep the given order, as the web's stable sort keeps insertion order.
        let tie = MandateRules.indexName(ordered: [("GOOGLc", 5000), ("AAPLc", 5000)], theme: .aiSoftware, topic: "Gemini on Mac")
        XCTAssertEqual(tie.name, "Gemini on Mac"); XCTAssertEqual(tie.symbol, "GOOGAAPL")
        let chips = MandateRules.indexName(["NVDAc": 4000, "MUc": 3000, "SNDKc": 3000], theme: .aiChips, topic: nil)
        XCTAssertEqual(chips.name, "NVIDIA & Micron AI Chips"); XCTAssertEqual(chips.symbol, "NVDAMU")
        let empty = MandateRules.indexName(["PLTRc": 6000, "MSFTc": 4000], theme: .aiSoftware, topic: "  !! ")
        XCTAssertEqual(empty.name, "Palantir & Microsoft AI Software"); XCTAssertEqual(empty.symbol, "PLTRMSFT")
        let one = MandateRules.indexName(["MSTRc": 10000], theme: .bitcoin, topic: nil)
        XCTAssertEqual(one.name, "Strategy Bitcoin Treasuries"); XCTAssertEqual(one.symbol, "MSTR")
        for f in try load().firstBuys {
            XCTAssertEqual(MandateRules.firstBuy(amountUsd: f.amount, seedUsd: f.seed), f.result)
        }
    }

    func testTabsAndRepeats() {
        let compute = IndexBasket(address: "0xa", symbol: "COMPUTE", name: "C", weights: ["NVDAc": 3000, "MUc": 2000, "SNDKc": 2000, "MSFTc": 1500, "GOOGLc": 1500])
        let memory = Signal(themes: ["memory": 0.9], stocks: ["MUc": 0.9, "SNDKc": 0.8])
        let google = Signal(themes: ["ai-software": 0.9], stocks: ["GOOGLc": 0.9])
        let buy = Proposal.buy(theme: .memory, index: compute, overlapBps: 5000, skipped: [])
        let cards = [buy, buy, Proposal.buy(theme: .aiSoftware, index: compute, overlapBps: 5000, skipped: []), buy, buy]
        let plan = FeedPlan.cta(cards, signals: [memory, memory, google, memory, memory])
        // 40% exposure is strong; the second buy of the same index within 4 cards is a repeat; 15% is a loose fit.
        XCTAssertEqual(plan, [.strong, .repeat, .weak(lowExposure: true), .repeat, .strong])
        XCTAssertEqual(FeedPlan.tab(buy, cta: .strong), .move)
        XCTAssertEqual(FeedPlan.tab(buy, cta: .repeat), .maybe)
        let fix = MandateFix(label: "Raise the cap to 50%", maxWeightBps: 5000, exclude: nil)
        XCTAssertEqual(FeedPlan.tab(.blocked(theme: .memory, title: "", reason: "", fixes: [fix], skipped: []), cta: .strong), .maybe)
        XCTAssertEqual(FeedPlan.tab(.blocked(theme: .memory, title: "", reason: "", fixes: [], skipped: []), cta: .strong), .news)
        XCTAssertEqual(FeedPlan.tab(.noExposure(theme: .robotics, related: []), cta: .strong), .news)
        XCTAssertEqual(FeedPlan.openTab([.move: 0, .maybe: 2, .news: 3], picked: nil), .maybe)
        XCTAssertEqual(FeedPlan.openTab([.move: 0, .maybe: 0, .news: 0], picked: nil), .move)
        XCTAssertEqual(Mandate.default.applying(fix).maxWeightBps, 5000)
    }
}
