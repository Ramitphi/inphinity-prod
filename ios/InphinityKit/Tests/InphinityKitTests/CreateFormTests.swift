import XCTest
@testable import InphinityKit

final class CreateFormTests: XCTestCase {
    let a = "0xb200000000000000000000c2e324d24d7eecd1fb", b = "0xb20000000000000000000078ee7ce2fe4908108c", c = "0xb2000000000000000000001e800a7f5189430cd0"

    func testEqualSplitAndChecksInTheWebsOrder() {
        XCTAssertEqual(CreateForm.equal(3), [3334, 3333, 3333])
        var f = CreateForm()
        XCTAssertEqual(f.basketWhy, "Pick at least 2 stocks to continue.")
        f.toggle(a); f.toggle(b); f.toggle(c)
        XCTAssertEqual(f.picks.map(\.bps), [3334, 3333, 3333])
        XCTAssertNil(f.basketWhy)
        f.toggle(b)
        XCTAssertEqual(f.picks.map(\.bps), [5000, 5000])
        f.setWeight(a, 50)
        XCTAssertEqual(f.basketWhy, "Every stock needs at least 1%. Raise it or remove the stock.")
        f.setWeight(a, 4000)
        XCTAssertEqual(f.basketWhy, "Weights add up to 90.00%. They need to total 100%.")
        XCTAssertEqual(f.nameWhy(tickerTaken: false), "Give your index a name to continue.")
        f.name = " Release Check "; f.symbolText = "rel-chk!"
        XCTAssertEqual(f.symbol, "RELCHK")
        XCTAssertNil(f.nameWhy(tickerTaken: false))
        XCTAssertEqual(f.nameWhy(tickerTaken: true), "The ticker RELCHK is taken. Try another.")
    }

    func testTheRequestMatchesTheWebShape() throws {
        var f = CreateForm()
        f.name = "Release Check"; f.symbolText = "RELCHK"
        f.toggle(a); f.toggle(b)
        let body = f.body
        XCTAssertEqual(body, CreateBody(name: "Release Check", symbol: "RELCHK", components: [.init(address: a, weightBps: 5000), .init(address: b, weightBps: 5000)],
                                        rebalance: .init(mode: "auto", rule: "monthly", driftBps: 0), firstBuy: .init(token: "stable", amountRaw: "105000000"),
                                        fees: .init(feeBps: 50, holderShareBps: 0)))
        f.rebalance = .autoDrift
        XCTAssertEqual(f.body.rebalance, .init(mode: "auto", rule: "drift", driftBps: 5000))
        f.rebalance = .off
        XCTAssertEqual(f.body.rebalance, .init(mode: "off", rule: "none", driftBps: 0))
    }
}
