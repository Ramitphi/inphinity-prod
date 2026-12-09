import Foundation
import XCTest
@testable import InphinityKit

/// Bytes of a saved live response (fetched from www.inphinity.trade on 1 Dec 2026, trimmed).
func fixture(_ name: String) throws -> Data {
    let url = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Fixtures"),
                            "missing fixture \(name).json")
    return try Data(contentsOf: url)
}

/// A transport that answers from fixtures by route, and records what was asked.
final class FakeTransport: HTTPTransport, @unchecked Sendable {
    var routes: [String: (Data, Int)]
    private(set) var asked: [URL] = []
    private let lock = NSLock()

    init(_ routes: [String: (Data, Int)]) { self.routes = routes }

    func get(_ url: URL) async throws -> (Data, Int) {
        lock.lock(); defer { lock.unlock() }
        asked.append(url)
        var key = url.path
        if url.path == "/api/nav-history", let r = URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "range" })?.value { key += "?range=\(r)" }
        guard let hit = routes[key] else { return (Data("{\"error\":\"not here\"}".utf8), 404) }
        return hit
    }
}

func liveRoutes() throws -> [String: (Data, Int)] {
    [
        "/api/indexes": (try fixture("indexes"), 200),
        "/api/index-detail": (try fixture("index-detail"), 200),
        "/api/nav-history?range=hours": (try fixture("nav-history-hours"), 200),
        "/api/nav-history?range=days": (try fixture("nav-history-days"), 200),
        "/api/nav-history?range=weeks": (try fixture("nav-history-weeks"), 200),
        "/api/nav-change": (try fixture("nav-change"), 200),
        "/api/feed": (try fixture("feed"), 200),
        "/api/pnl": (try fixture("pnl"), 200),
        "/api/stats": (try fixture("stats"), 200),
    ]
}

let MAG7 = "0x4a2f6e708868d503fd6401c24dd13bb44136591f"
