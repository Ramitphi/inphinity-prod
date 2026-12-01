import Foundation
import Observation
import InphinityKit

/// The live index data every tab reads: the list, each index's detail (NAV per token, basket), the 24h changes and
/// the hourly sparklines. One instance for the app, so the Feed and the Portfolio reuse what the Indexes tab loaded.
@MainActor
@Observable
final class IndexStore {
    enum Sort: String, CaseIterable, Identifiable {
        case held, move, new
        var id: String { rawValue }
        /// The web list's sort chips.
        var label: String {
            switch self { case .held: "Most held"; case .move: "Biggest move"; case .new: "Newest" }
        }
    }

    private(set) var indexes: [IndexSummary] = []
    private(set) var details: [String: IndexDetail] = [:]
    private(set) var changes: [String: Double] = [:]
    private(set) var sparks: [String: [NavPoint]] = [:]
    private(set) var isLoading = false
    private(set) var error: String?
    private(set) var loadedAt: Date?
    /// Bumped after each finished refresh; drives the refresh haptic.
    private(set) var refreshCount = 0
    var sort: Sort = .held

    let api: InphinityAPI

    init(api: InphinityAPI = InphinityAPI()) { self.api = api }

    /// The list in the chosen order, as on the web.
    var sorted: [IndexSummary] {
        indexes.sorted { a, b in
            switch sort {
            case .held: return (a.navUsd ?? -1) > (b.navUsd ?? -1)
            case .move: return abs(change(a.address) ?? 0) > abs(change(b.address) ?? 0)
            case .new: return (ISODate.parse(a.createdAt) ?? .distantPast) > (ISODate.parse(b.createdAt) ?? .distantPast)
            }
        }
    }

    func detail(_ address: String) -> IndexDetail? { details[address.lowercased()] }
    func change(_ address: String) -> Double? { changes[address.lowercased()] }
    func spark(_ address: String) -> [NavPoint] { sparks[address.lowercased()] ?? [] }
    func navPerShare(_ address: String) -> Double? { detail(address)?.navPerShareUsd ?? spark(address).last?.nav }

    /// Every loaded index's basket, in list order (the Feed matches stories against these).
    var baskets: [IndexBasket] { indexes.compactMap { detail($0.address) }.map(IndexBasket.init) }

    /// Loads once; later calls do nothing until `refresh`.
    func loadIfNeeded() async {
        guard loadedAt == nil, !isLoading else { return }
        await refresh()
    }

    /// The list first (so rows appear), then the 24h changes, details and sparklines side by side.
    func refresh() async {
        isLoading = true
        defer { isLoading = false; refreshCount += 1 }
        do {
            let list = try await api.indexes()
            indexes = list
            error = nil
            loadedAt = Date()
            let addresses = list.map(\.address)
            async let c = changesFor(addresses)
            async let d = detailsFor(addresses)
            async let s = sparksFor(addresses)
            let (cc, dd, ss) = await (c, d, s)
            changes = cc
            details.merge(dd) { _, new in new }
            sparks.merge(ss) { _, new in new }
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// One index's detail, from cache or the API (the detail page asks for an index the list may not have yet).
    func loadDetail(_ address: String, force: Bool = false) async throws -> IndexDetail {
        if !force, let d = detail(address) { return d }
        let d = try await api.indexDetail(address)
        details[d.id] = d
        return d
    }

    // MARK: -

    private nonisolated func changesFor(_ addresses: [String]) async -> [String: Double] {
        do { return try await api.navChange(addresses) } catch { return [:] }
    }

    private nonisolated func detailsFor(_ addresses: [String]) async -> [String: IndexDetail] {
        await withTaskGroup(of: IndexDetail?.self) { group in
            for a in addresses {
                group.addTask { do { return try await self.api.indexDetail(a) } catch { return nil } }
            }
            var out: [String: IndexDetail] = [:]
            for await d in group { if let d { out[d.id] = d } }
            return out
        }
    }

    private nonisolated func sparksFor(_ addresses: [String]) async -> [String: [NavPoint]] {
        await withTaskGroup(of: (String, [NavPoint]).self) { group in
            for a in addresses {
                group.addTask {
                    let points = (try? await self.api.navHistory(a, range: .hours)) ?? []
                    return (a.lowercased(), points)
                }
            }
            var out: [String: [NavPoint]] = [:]
            for await (k, v) in group where !v.isEmpty { out[k] = v }
            return out
        }
    }
}
