import XCTest
@testable import InphinityKit

final class FeedMatchTests: XCTestCase {
    let mag7 = IndexBasket(address: "0x1", symbol: "MAG7", name: "MAG7",
                           weights: ["AAPLc": 2195, "NVDAc": 1984, "MSFTc": 1738, "GOOGLc": 1533, "AMZNc": 1237, "METAc": 688, "TSLAc": 625])
    let memory = IndexBasket(address: "0x2", symbol: "MEM", name: "Memory", weights: ["MUc": 6000, "SNDKc": 4000])

    func testExposureCountsOnlyTheStorysCompanies() {
        let s = Signal(stocks: ["GOOGLc": 0.95, "MSFTc": 0.4, "AAPLc": 0.03])
        XCTAssertEqual(FeedMatch.exposureBps(mag7.weights, s), 1533)
        XCTAssertEqual(FeedMatch.companies(s), ["GOOGLc"])
    }

    func testBestMatch() throws {
        let s = Signal(themes: ["memory": 0.96, "ai-chips": 0.88, "space": 0.1], stocks: ["MUc": 0.95, "SNDKc": 0.82, "NVDAc": 0.56])
        let m = try XCTUnwrap(FeedMatch.best(for: s, among: [mag7, memory]))
        XCTAssertEqual(m.index.symbol, "MEM")
        XCTAssertEqual(m.exposureBps, 10_000)
        XCTAssertEqual(m.companies, ["MUc", "SNDKc"])
        XCTAssertTrue(m.isStrong)
        XCTAssertEqual(FeedMatch.themes(s), ["Memory", "AI chips"])
    }

    func testLooseFitAndNoFit() throws {
        let google = Signal(stocks: ["GOOGLc": 0.95])
        let m = try XCTUnwrap(FeedMatch.best(for: google, among: [mag7, memory]))
        XCTAssertFalse(m.isStrong, "15% of MAG7 is a loose fit, as on the web")
        XCTAssertNil(FeedMatch.best(for: Signal(stocks: ["SPCXc": 0.9]), among: [mag7, memory]))
        XCTAssertNil(FeedMatch.best(for: Signal(stocks: ["MUc": 0.3]), among: [memory]), "below the stock threshold")
    }

    func testBasketFromLiveDetail() throws {
        let d = try JSONDecoder().decode(IndexDetail.self, from: fixture("index-detail"))
        let b = IndexBasket(d)
        XCTAssertEqual(b.weights.values.reduce(0, +), 10_000)
        let feed = try JSONDecoder().decode(FeedResponse.self, from: fixture("feed"))
        let m = try XCTUnwrap(FeedMatch.best(for: feed.items[0].signal, among: [b]))
        XCTAssertEqual(m.companies, ["GOOGLc"])
    }
}
