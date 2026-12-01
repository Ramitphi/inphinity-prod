import XCTest
@testable import InphinityKit

/// Every route's live answer decodes, with the values the app shows.
final class DecodingTests: XCTestCase {
    let decoder = JSONDecoder()

    func testIndexes() throws {
        let list = try decoder.decode(IndexList.self, from: fixture("indexes"))
        XCTAssertEqual(list.items.count, 6)
        let mag7 = try XCTUnwrap(list.items.first { $0.symbol == "MAG7" })
        XCTAssertEqual(mag7.id, MAG7)
        XCTAssertEqual(mag7.kind, "stocks")
        XCTAssertGreaterThan(mag7.componentCount, 0)
        XCTAssertFalse(mag7.componentsPreview.isEmpty)
        XCTAssertNotNil(mag7.navUsd)
        XCTAssertFalse(mag7.tradingPaused)
        XCTAssertTrue(list.items.allSatisfy { Address.isValid($0.address) })
    }

    func testIndexDetail() throws {
        let d = try decoder.decode(IndexDetail.self, from: fixture("index-detail"))
        XCTAssertEqual(d.symbol, "MAG7")
        XCTAssertEqual(d.feeBps, 50)
        XCTAssertEqual(d.fees?.totalBps, 50)
        XCTAssertEqual(d.rebalance?.mode, "auto")
        XCTAssertEqual(d.status?.marketOpen, true)
        let nav = try XCTUnwrap(d.navPerShareUsd)
        XCTAssertEqual(nav, 2.0677672269077028, accuracy: 1e-12)
        XCTAssertEqual(d.components.count, 7)
        XCTAssertEqual(d.components.reduce(0) { $0 + $1.targetBps }, 10_000, "target weights sum to 100%")
        XCTAssertEqual(d.components.first?.symbol, "AAPLc")
        XCTAssertEqual(d.components.first?.decimals, 8)
    }

    func testNavHistoryAllRanges() throws {
        for (name, range) in [("nav-history-hours", NavRange.hours), ("nav-history-days", .days), ("nav-history-weeks", .weeks)] {
            let h = try decoder.decode(NavHistory.self, from: fixture(name))
            XCTAssertEqual(h.range, range)
            XCTAssertGreaterThan(h.points.count, 1, name)
            XCTAssertEqual(h.points.map(\.t), h.points.map(\.t).sorted(), "\(name) is oldest first")
            XCTAssertTrue(h.points.allSatisfy { $0.nav > 0 })
        }
    }

    func testNavChange() throws {
        let c = try decoder.decode(NavChange.self, from: fixture("nav-change"))
        XCTAssertEqual(c.change[MAG7] ?? .nan, 0.2564176769341521, accuracy: 1e-12)
        XCTAssertEqual(c.change.count, 2)
    }

    func testFeed() throws {
        let f = try decoder.decode(FeedResponse.self, from: fixture("feed"))
        XCTAssertEqual(f.tagger, "model")
        XCTAssertFalse(f.isSample)
        XCTAssertEqual(f.lastRunErrors, 0)
        XCTAssertNil(f.failingSince)
        XCTAssertEqual(f.items.count, 4)
        let s = f.items[0]
        XCTAssertFalse(s.sample)
        XCTAssertEqual(s.symbol, "GOOGLc")
        XCTAssertEqual(s.source.kind, "newsroom")
        XCTAssertNotNil(ISODate.parse(s.publishedAt))
        XCTAssertFalse(s.facts.isEmpty)
        XCTAssertGreaterThan(s.signal.stocks["GOOGLc"] ?? 0, 0.5)
    }

    /// The fallback the route sends with no Blob store: samples with a note, sources without a URL.
    func testSampleFeed() throws {
        let json = """
        {"items":[{"id":"sample-memory","sample":true,"headline":"H","summary":"S","source":{"name":"not real news","kind":"sample"},
        "publishedAt":"2026-12-01T10:00:00.000Z","facts":[{"text":"F"}],"opinions":[],"signal":{"themes":{"memory":0.96},"stocks":{"MUc":0.95}},
        "taggedBy":"sample"}],"tagger":"sample","source":"sample","note":"No stories ingested yet","updatedAt":null,
        "lastRunAt":null,"lastRunErrors":null,"failingSince":null,"generatedAt":"2026-12-01T10:00:00.000Z"}
        """
        let f = try decoder.decode(FeedResponse.self, from: Data(json.utf8))
        XCTAssertTrue(f.isSample)
        XCTAssertEqual(f.note, "No stories ingested yet")
        XCTAssertNil(f.items[0].source.url)
        XCTAssertNil(f.items[0].topic)
    }

    func testPnl() throws {
        let p = try decoder.decode(PnlResponse.self, from: fixture("pnl"))
        XCTAssertTrue(p.caughtUp)
        XCTAssertEqual(p.positions.count, 1)
        let pos = p.positions[0]
        XCTAssertEqual(pos.symbol, "MAG7")
        XCTAssertEqual(pos.sharesRaw, "47613222004967499867")
        XCTAssertFalse(pos.incomplete)
        XCTAssertEqual(pos.moves, 2)
    }

    func testStats() throws {
        let s = try decoder.decode(Stats.self, from: fixture("stats"))
        XCTAssertGreaterThan(s.all.trades, 0)
        XCTAssertLessThanOrEqual(s.inphinity.trades, s.all.trades)
        XCTAssertEqual(s.perIndex.count, 6)
    }

    /// A null where a number usually is (Bankr has no fresh NAV) doesn't fail the list.
    func testNullNav() throws {
        let json = """
        {"items":[{"address":"0x0000000000000000000000000000000000000001","chain":"base","name":"X","symbol":"X","imageUrl":null,
        "kind":"stocks","componentCount":2,"componentsPreview":[],"strengthUsd":0,"navUsd":null,"change24hPct":null,"vol24hUsd":0,
        "creator":"0x0000000000000000000000000000000000000002","createdAt":"2026-11-13T00:10:30.000Z","tradingPaused":true}]}
        """
        let list = try decoder.decode(IndexList.self, from: Data(json.utf8))
        XCTAssertNil(list.items[0].navUsd)
        XCTAssertTrue(list.items[0].tradingPaused)
    }
}
