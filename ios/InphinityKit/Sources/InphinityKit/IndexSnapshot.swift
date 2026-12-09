import Foundation

/// Everything a widget or a Live Activity shows for one index: small, Codable, and built from three cached routes.
public struct IndexSnapshot: Codable, Sendable, Equatable, Hashable, Identifiable {
    public var address: String
    public var symbol: String
    public var name: String
    /// NAV per token in USD.
    public var navPerShare: Double?
    /// 24h change in NAV per token, percent (from `/api/nav-change`).
    public var change24h: Double?
    /// Hourly NAV for the sparkline, downsampled.
    public var points: [NavPoint]
    public var asOf: Date

    public var id: String { address.lowercased() }

    public init(address: String, symbol: String, name: String, navPerShare: Double?, change24h: Double?,
                points: [NavPoint], asOf: Date) {
        self.address = address; self.symbol = symbol; self.name = name; self.navPerShare = navPerShare
        self.change24h = change24h; self.points = points; self.asOf = asOf
    }

    /// What a widget shows before the first fetch, and in the gallery.
    public static let placeholder = IndexSnapshot(
        address: "0x4a2f6e708868d503fd6401c24dd13bb44136591f", symbol: "MAG7", name: "MAG7",
        navPerShare: 2.0678, change24h: 0.26,
        points: [2.037, 2.044, 2.039, 2.048, 2.051, 2.036, 2.030, 2.040, 2.045, 2.050, 2.050, 2.056, 2.062, 2.068]
            .enumerated().map { NavPoint(t: 1_796_000_000_000 + Double($0.offset) * 3_600_000, nav: $0.element) },
        asOf: Date(timeIntervalSince1970: 1_796_153_283))
}

extension InphinityAPI {
    /// The address of MAG7, the default index for a widget nobody has configured yet.
    public static let defaultIndex = "0x4a2f6e708868d503fd6401c24dd13bb44136591f"

    /// One index's snapshot. The detail is required; the 24h change and the sparkline are extras that may be missing
    /// (a young index has no 24h change), so their failures don't fail the snapshot.
    public func snapshot(_ address: String, sparkPoints: Int = 24, now: Date = Date()) async throws -> IndexSnapshot {
        // `async let` over small non-throwing helpers: `async let x = try? …` trips a Swift 6.0 runtime bug
        // ("freed pointer was not the last allocation") inside task groups, found by `swift test` on Linux.
        async let detail = indexDetail(address)
        async let change = optionalChange([address])
        async let history = optionalHistory(address)
        let d = try await detail
        let c = await change
        let h = await history
        return IndexSnapshot(address: d.address, symbol: d.symbol, name: d.name, navPerShare: d.navPerShareUsd,
                             change24h: c?[d.address.lowercased()],
                             points: NavMath.downsample(Array(h.suffix(sparkPoints)), to: sparkPoints), asOf: now)
    }

    func optionalDetail(_ address: String) async -> IndexDetail? {
        do { return try await indexDetail(address) } catch { return nil }
    }
    func optionalChange(_ addresses: [String]) async -> [String: Double]? {
        do { return try await navChange(addresses) } catch { return nil }
    }
    func optionalHistory(_ address: String) async -> [NavPoint] {
        do { return try await navHistory(address, range: .hours) } catch { return [] }
    }

    /// The `count` most-held indexes (the web list's default order: USD held in the basket), as snapshots.
    /// One nav-change call covers all of them.
    public func topSnapshots(count: Int, sparkPoints: Int = 24, now: Date = Date()) async throws -> [IndexSnapshot] {
        let list = try await indexes().sorted { ($0.navUsd ?? -1) > ($1.navUsd ?? -1) }.prefix(count)
        let changes = await optionalChange(list.map(\.address)) ?? [:]
        return try await withThrowingTaskGroup(of: (Int, IndexSnapshot).self) { group in
            for (i, item) in list.enumerated() {
                group.addTask {
                    // One after the other inside each child: the three children already run side by side.
                    let d = await optionalDetail(item.address)
                    let h = await optionalHistory(item.address)
                    return (i, IndexSnapshot(address: item.address, symbol: item.symbol, name: item.name,
                                             navPerShare: d?.navPerShareUsd ?? h.last?.nav,
                                             change24h: changes[item.address.lowercased()],
                                             points: NavMath.downsample(Array(h.suffix(sparkPoints)), to: sparkPoints),
                                             asOf: now))
                }
            }
            var out: [(Int, IndexSnapshot)] = []
            for try await r in group { out.append(r) }
            return out.sorted { $0.0 < $1.0 }.map(\.1)
        }
    }
}
