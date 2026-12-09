import XCTest
@testable import InphinityKit

/// The wording AGENTS.md requires stays in the app.
final class ComplianceTests: XCTestCase {
    func testFooter() {
        for phrase in ["Not available to US persons", "Not an offer or advice", "No rights in the listed companies",
                       "Not affiliated with or endorsed by Coinbase, Base, Bankr"] {
            XCTAssertTrue(Compliance.footer.contains(phrase), phrase)
        }
    }

    func testSections() {
        let all = Compliance.sections.flatMap(\.paragraphs).joined(separator: " ")
        XCTAssertTrue(all.contains("not available to US persons"))
        XCTAssertTrue(all.contains("no ownership, voting, dividend or other shareholder rights"))
        XCTAssertTrue(all.contains("not affiliated with, sponsored by or endorsed by"))
        XCTAssertFalse(all.lowercased().contains("guaranteed"))
    }

    func testLinks() {
        XCTAssertEqual(Inphinity.indexPage("0x4A2F6E708868D503FD6401C24DD13BB44136591F").absoluteString,
                       "https://inphinity.trade/index/0x4a2f6e708868d503fd6401c24dd13bb44136591f")
        XCTAssertEqual(Inphinity.disclosures.absoluteString, "https://inphinity.trade/disclosures")
    }
}
