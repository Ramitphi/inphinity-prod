import XCTest
@testable import InphinityKit

/// Every live index's detail (saved from /api/index-detail on 8 Dec 2026) decodes. A detail that fails to decode is
/// dropped by the app's store, and its card then shows a placeholder basket with no weights (found by the UI tests:
/// SPACE on 8 Dec 2026).
final class LiveDetailsDecodingTests: XCTestCase {
    func testEveryLiveDetailDecodes() throws {
        let dir = try XCTUnwrap(Bundle.module.url(forResource: "details-live", withExtension: nil, subdirectory: "Fixtures"))
        let files = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil).filter { $0.pathExtension == "json" }
        XCTAssertGreaterThanOrEqual(files.count, 6)
        for f in files {
            do {
                let d = try JSONDecoder().decode(IndexDetail.self, from: Data(contentsOf: f))
                XCTAssertEqual(d.components.reduce(0) { $0 + $1.targetBps }, 10_000, d.symbol)
            } catch {
                XCTFail("\(f.lastPathComponent): \(error)")
            }
        }
    }

    /// SPACE's fee split has half basis points; it must decode and read as the web shows it.
    func testHalfBasisPointFeeSplit() throws {
        let dir = try XCTUnwrap(Bundle.module.url(forResource: "details-live", withExtension: nil, subdirectory: "Fixtures"))
        let d = try JSONDecoder().decode(IndexDetail.self, from: Data(contentsOf: dir.appendingPathComponent("0xfb6c6bad1ab0c4a14ac7b86593c3f099b615df41.json")))
        XCTAssertEqual(d.symbol, "SPACE")
        XCTAssertEqual(d.fees?.creatorBps, 19.5)
        XCTAssertEqual(Fmt.bps(d.fees!.creatorBps), "0.195%")
        XCTAssertEqual(Fmt.bps(d.fees!.holdersBps), "0.105%")
        XCTAssertEqual(Fmt.bps(d.fees!.bankrBps), "0.20%")
        XCTAssertEqual(Fmt.bps(50.0), "0.50%")
    }
}
