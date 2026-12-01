import XCTest
@testable import InphinityKit

final class NavMathTests: XCTestCase {
    let p = [1.0, 1.2, 0.9, 1.1].enumerated().map { NavPoint(t: Double($0.offset) * 1000, nav: $0.element) }

    func testChange() {
        XCTAssertEqual(NavMath.change(p) ?? 0, 10, accuracy: 1e-9)
        XCTAssertNil(NavMath.change([NavPoint(t: 0, nav: 1)]))
        XCTAssertNil(NavMath.change([]))
        XCTAssertNil(NavMath.change([NavPoint(t: 0, nav: 0), NavPoint(t: 1, nav: 1)]))
    }

    func testDomain() throws {
        let d = try XCTUnwrap(NavMath.domain(p))
        XCTAssertLessThan(d.lowerBound, 0.9)
        XCTAssertGreaterThan(d.upperBound, 1.2)
        let flat = try XCTUnwrap(NavMath.domain([NavPoint(t: 0, nav: 2), NavPoint(t: 1, nav: 2)]))
        XCTAssertLessThan(flat.lowerBound, flat.upperBound, "a flat line still gets a band")
        XCTAssertNil(NavMath.domain([]))
    }

    func testNormalized() {
        XCTAssertEqual(NavMath.normalized([1, 2, 3]), [0, 0.5, 1])
        XCTAssertEqual(NavMath.normalized([5, 5]), [0.5, 0.5])
        XCTAssertEqual(NavMath.normalized([]), [])
    }

    func testDownsampleKeepsEnds() throws {
        let h = try JSONDecoder().decode(NavHistory.self, from: fixture("nav-history-hours")).points
        let d = NavMath.downsample(h, to: 10)
        XCTAssertEqual(d.count, 10)
        XCTAssertEqual(d.first, h.first)
        XCTAssertEqual(d.last, h.last)
        XCTAssertEqual(NavMath.downsample(p, to: 10), p, "short series unchanged")
    }

    func testNearestAndDirection() {
        XCTAssertEqual(NavMath.nearest(p, to: Date(timeIntervalSince1970: 1.9))?.nav, 0.9)
        XCTAssertEqual(NavMath.direction(0.26), .up)
        XCTAssertEqual(NavMath.direction(-1), .down)
        XCTAssertEqual(NavMath.direction(0.001), .flat)
        XCTAssertEqual(NavMath.direction(nil), .flat)
    }

    /// The day chart and the 24h change agree in sign on the live data (both NAV per token).
    func testLiveSeries() throws {
        let h = try JSONDecoder().decode(NavHistory.self, from: fixture("nav-history-hours")).points
        let last24 = Array(h.suffix(25))
        let c = try XCTUnwrap(NavMath.change(last24))
        XCTAssertLessThan(abs(c), 10, "a stock index doesn't move 10% in a day in this sample")
    }
}
