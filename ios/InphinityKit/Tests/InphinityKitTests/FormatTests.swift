import XCTest
@testable import InphinityKit

/// Same outputs as the web's src/lib/format.ts.
final class FormatTests: XCTestCase {
    func testUsd() {
        XCTAssertEqual(Fmt.usd(1234.5), "$1,234.50")
        XCTAssertEqual(Fmt.usd(2.0677672269077028), "$2.07")
        XCTAssertEqual(Fmt.usd(0.12345), "$0.1235")
        XCTAssertEqual(Fmt.usd(0), "$0.00")
        XCTAssertEqual(Fmt.usd(nil), "—")
        XCTAssertEqual(Fmt.usd(.nan), "—")
        XCTAssertEqual(Fmt.usd(-4), "−$4.00")
    }

    func testUsdCompact() {
        XCTAssertEqual(Fmt.usdCompact(748_971.43), "$749.0K")
        XCTAssertEqual(Fmt.usdCompact(17_500), "$17.5K")
        XCTAssertEqual(Fmt.usdCompact(9_999), "$9,999.00")
        XCTAssertEqual(Fmt.usdCompact(1_234_567), "$1.2M")
        XCTAssertEqual(Fmt.usdCompact(3.4e9), "$3.4B")
    }

    func testPctAndBps() {
        XCTAssertEqual(Fmt.pct(1.1709180291766597), "+1.17%")
        XCTAssertEqual(Fmt.pct(-0.4249), "−0.42%")
        XCTAssertEqual(Fmt.pct(0), "+0.00%")
        XCTAssertEqual(Fmt.pct(nil), "—")
        XCTAssertEqual(Fmt.usdSigned(12.3), "+$12.30")
        XCTAssertEqual(Fmt.usdSigned(-0.5), "−$0.50")
        XCTAssertEqual(Fmt.usd(0.123456), "$0.1235")
        XCTAssertEqual(Fmt.bps(50), "0.50%")
        XCTAssertEqual(Fmt.bps(2195), "21.95%")
        XCTAssertEqual(Fmt.bps(2000), "20%")
    }

    func testTickerAndShort() {
        XCTAssertEqual(Fmt.ticker("AAPLc"), "AAPL")
        XCTAssertEqual(Fmt.ticker("MAG7"), "MAG7")
        XCTAssertEqual(Address.short(MAG7), "0x4a2f…591f")
    }

    func testAgo() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertEqual(Fmt.ago(now.addingTimeInterval(-30), now: now), "just now")
        XCTAssertEqual(Fmt.ago(now.addingTimeInterval(-300), now: now), "5m ago")
        XCTAssertEqual(Fmt.ago(now.addingTimeInterval(-3 * 3600), now: now), "3h ago")
        XCTAssertEqual(Fmt.ago(now.addingTimeInterval(-2 * 86_400), now: now), "2d ago")
        XCTAssertEqual(Fmt.ago("not a date", now: now), "—")
    }

    func testIsoDates() {
        XCTAssertEqual(ISODate.parse("2026-12-01T19:00:00.000Z")?.timeIntervalSince1970, 1_796_151_600)
        XCTAssertEqual(ISODate.parse("2026-12-01T19:00:00Z")?.timeIntervalSince1970, 1_796_151_600)
        XCTAssertNil(ISODate.parse(nil))
    }
}
