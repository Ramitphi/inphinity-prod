import XCTest
@testable import InphinityKit

final class PnlMathTests: XCTestCase {
    func testShares() {
        XCTAssertEqual(PnlMath.shares("47613222004967499867"), 47.613222004967499867, accuracy: 1e-12)
        XCTAssertEqual(PnlMath.shares("1"), 1e-18, accuracy: 1e-30)
        XCTAssertEqual(PnlMath.shares("0"), 0)
        XCTAssertEqual(PnlMath.shares("junk"), 0)
        XCTAssertEqual(PnlMath.shares("12345678", decimals: 8), 0.12345678, accuracy: 1e-15)
    }

    /// The live position at the live NAV: 47.61 MAG7 × $2.0678 = $98.45, cost $102.35 → −$3.90 (−3.81%).
    func testLivePosition() throws {
        let pnl = try JSONDecoder().decode(PnlResponse.self, from: fixture("pnl"))
        let detail = try JSONDecoder().decode(IndexDetail.self, from: fixture("index-detail"))
        let v = ValuedPosition(position: pnl.positions[0], navPerShare: detail.navPerShareUsd)
        XCTAssertEqual(v.valueUsd ?? 0, 98.4528, accuracy: 0.001)
        XCTAssertEqual(v.unrealisedUsd ?? 0, 98.4528 - 102.35216115528827, accuracy: 0.001)
        XCTAssertEqual(v.unrealisedPct ?? 0, -3.81, accuracy: 0.01)
    }

    func testIncompleteAndUnpriced() {
        let a = ValuedPosition(position: PnlPosition(vault: "0xa", symbol: "A", name: "A", sharesRaw: "2000000000000000000", costUsd: 10, incomplete: true), navPerShare: 6)
        XCTAssertEqual(a.valueUsd, 12)
        XCTAssertNil(a.unrealisedUsd, "no P&L for an incomplete history")
        let b = ValuedPosition(position: PnlPosition(vault: "0xb", symbol: "B", name: "B", sharesRaw: "1000000000000000000", costUsd: 5, realisedUsd: 1.5, estimated: true), navPerShare: nil)
        XCTAssertNil(b.valueUsd)
        let c = ValuedPosition(position: PnlPosition(vault: "0xc", symbol: "C", name: "C", sharesRaw: "3000000000000000000", costUsd: 3, realisedUsd: -0.5), navPerShare: 2)
        let t = PnlMath.totals([a, b, c])
        XCTAssertEqual(t.valueUsd, 18)
        XCTAssertEqual(t.costUsd, 3, "only positions with P&L count in the cost")
        XCTAssertEqual(t.unrealisedUsd, 3)
        XCTAssertEqual(t.unrealisedPct, 100)
        XCTAssertEqual(t.realisedUsd, 1.0)
        XCTAssertEqual(t.incomplete, 1)
        XCTAssertEqual(t.pricing, 1)
        XCTAssertTrue(t.estimated)
    }

    func testHeldOrder() {
        let zero = ValuedPosition(position: PnlPosition(vault: "0xz", symbol: "Z", name: "Z", sharesRaw: "0", costUsd: 0, realisedUsd: 4), navPerShare: 1)
        let small = ValuedPosition(position: PnlPosition(vault: "0xs", symbol: "S", name: "S", sharesRaw: "1000000000000000000", costUsd: 1), navPerShare: 1)
        let big = ValuedPosition(position: PnlPosition(vault: "0xb", symbol: "B", name: "B", sharesRaw: "5000000000000000000", costUsd: 1), navPerShare: 1)
        let unknown = ValuedPosition(position: PnlPosition(vault: "0xu", symbol: "U", name: "U", sharesRaw: "1000000000000000000", costUsd: 1), navPerShare: nil)
        XCTAssertEqual(PnlMath.held([small, zero, unknown, big]).map(\.position.symbol), ["B", "S", "U"])
    }
}
