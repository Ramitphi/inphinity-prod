import XCTest
@testable import InphinityKit

final class AddressTests: XCTestCase {
    func testValidity() {
        XCTAssertTrue(Address.isValid(MAG7))
        XCTAssertTrue(Address.isValid("0x4A2F6E708868D503FD6401C24DD13BB44136591F"))
        XCTAssertFalse(Address.isValid("0x4a2f"))
        XCTAssertFalse(Address.isValid("4a2f6e708868d503fd6401c24dd13bb44136591f00"))
        XCTAssertFalse(Address.isValid("0x4a2f6e708868d503fd6401c24dd13bb44136591g"))
        XCTAssertEqual(Address.normalized("  0x4A2F6E708868D503FD6401C24DD13BB44136591F\n"), MAG7)
    }

    /// What a camera or the clipboard can hand over.
    func testExtract() {
        XCTAssertEqual(Address.extract(from: MAG7), MAG7)
        XCTAssertEqual(Address.extract(from: "ethereum:0x4A2F6E708868D503FD6401C24DD13BB44136591F@8453"), MAG7)
        XCTAssertEqual(Address.extract(from: "https://basescan.org/address/\(MAG7)#tokentxns"), MAG7)
        XCTAssertEqual(Address.extract(from: "send to \(MAG7) please"), MAG7)
        XCTAssertNil(Address.extract(from: "0x" + String(repeating: "a", count: 64)), "a transaction hash is not an address")
        XCTAssertNil(Address.extract(from: "hello"))
        XCTAssertNil(Address.extract(from: ""))
    }
}
