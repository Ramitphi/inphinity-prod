import XCTest
@testable import InphinityKit

final class APIClientTests: XCTestCase {
    func api(_ t: FakeTransport) -> InphinityAPI { InphinityAPI(base: URL(string: "https://www.inphinity.trade")!, transport: t) }

    func testRoutesAndQueries() async throws {
        let t = FakeTransport(try liveRoutes())
        let a = api(t)
        _ = try await a.indexes()
        _ = try await a.indexDetail("0x4A2F6E708868D503FD6401C24DD13BB44136591F")
        _ = try await a.navHistory(MAG7, range: .days)
        _ = try await a.navChange(["0x0BF9B1D2DE9215D8777AA87FC4071079F0F87129", MAG7, MAG7, "junk"])
        _ = try await a.pnl(wallet: "0x1111111111111111111111111111111111111111")
        let urls = t.asked.map(\.absoluteString)
        XCTAssertEqual(urls[0], "https://www.inphinity.trade/api/indexes")
        XCTAssertEqual(urls[1], "https://www.inphinity.trade/api/index-detail?address=\(MAG7)", "address sent lowercase")
        XCTAssertEqual(urls[2], "https://www.inphinity.trade/api/nav-history?address=\(MAG7)&range=days")
        XCTAssertEqual(urls[3], "https://www.inphinity.trade/api/nav-change?addresses=0x0bf9b1d2de9215d8777aa87fc4071079f0f87129,\(MAG7)",
                       "unique, lowercase, sorted, junk dropped: one shared CDN entry")
        XCTAssertEqual(urls[4], "https://www.inphinity.trade/api/pnl?wallet=0x1111111111111111111111111111111111111111")
    }

    func testBadAddressNeverLeavesTheDevice() async {
        let t = FakeTransport([:])
        do { _ = try await api(t).pnl(wallet: "0x123"); XCTFail("should throw") } catch {
            XCTAssertEqual(error as? APIError, .invalidAddress)
        }
        XCTAssertTrue(t.asked.isEmpty)
        let none = try? await api(t).navChange(["nope"])
        XCTAssertEqual(none, [:])
        XCTAssertTrue(t.asked.isEmpty)
    }

    func testErrorBodyIsSurfaced() async {
        let t = FakeTransport(["/api/pnl": (Data(#"{"error":"P&L is unavailable right now"}"#.utf8), 503)])
        do { _ = try await api(t).pnl(wallet: "0x1111111111111111111111111111111111111111"); XCTFail() } catch {
            XCTAssertEqual(error as? APIError, .status(503, message: "P&L is unavailable right now"))
            XCTAssertEqual((error as? APIError)?.errorDescription, "P&L is unavailable right now")
        }
    }

    func testSnapshot() async throws {
        let t = FakeTransport(try liveRoutes())
        let s = try await api(t).snapshot(MAG7, sparkPoints: 12)
        XCTAssertEqual(s.symbol, "MAG7")
        XCTAssertEqual(s.navPerShare ?? 0, 2.0677672269077028, accuracy: 1e-12)
        XCTAssertEqual(s.change24h ?? 0, 0.2564176769341521, accuracy: 1e-12)
        XCTAssertEqual(s.points.count, 12)
    }

    /// A young index has no 24h change and no history yet: the snapshot still comes back.
    func testSnapshotWithoutExtras() async throws {
        var routes = try liveRoutes()
        routes["/api/nav-history?range=hours"] = (Data(#"{"error":"x"}"#.utf8), 503)
        routes["/api/nav-change"] = (Data(#"{"change":{}}"#.utf8), 200)
        let s = try await api(FakeTransport(routes)).snapshot(MAG7)
        XCTAssertNil(s.change24h)
        XCTAssertTrue(s.points.isEmpty)
        XCTAssertNotNil(s.navPerShare)
    }

    func testTopSnapshotsOrderedByHeld() async throws {
        let t = FakeTransport(try liveRoutes())
        let top = try await api(t).topSnapshots(count: 3)
        XCTAssertEqual(top.count, 3)
        let list = try JSONDecoder().decode(IndexList.self, from: fixture("indexes")).items
        let expected = list.sorted { ($0.navUsd ?? -1) > ($1.navUsd ?? -1) }.prefix(3).map(\.symbol)
        XCTAssertEqual(top.map(\.symbol), Array(expected))
        XCTAssertEqual(t.asked.filter { $0.path == "/api/nav-change" }.count, 1, "one nav-change call for all three")
    }
}
