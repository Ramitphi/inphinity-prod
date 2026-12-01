import Foundation
import WidgetKit
import InphinityKit

/// How often the widgets ask for a new timeline. NAV moves with the stocks, but the API's 24h change and hourly line
/// are cached for 10 minutes at the CDN, so asking more often than this gains nothing (and iOS budgets refreshes).
enum WidgetRefresh {
    static let interval: TimeInterval = 15 * 60
    static func next(after date: Date = Date()) -> Date { date.addingTimeInterval(interval) }
}

/// The last good snapshot per widget kind, so a failed fetch (no network, a deploy) shows the last figure marked
/// with its time instead of an empty widget. Kept in the extension's own UserDefaults (no App Group needed in v1).
enum SnapshotCache {
    static func save(_ value: some Encodable, key: String) {
        if let data = try? JSONEncoder().encode(value) { UserDefaults.standard.set(data, forKey: "widget.\(key)") }
    }
    static func load<T: Decodable>(_ type: T.Type, key: String) -> T? {
        guard let data = UserDefaults.standard.data(forKey: "widget.\(key)") else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }
}

// MARK: - One index (small Home Screen + Lock Screen)

struct IndexEntry: TimelineEntry {
    let date: Date
    let snapshot: IndexSnapshot
    /// True when the fetch failed and this is the last good snapshot (or the placeholder).
    let isStale: Bool
}

struct IndexProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> IndexEntry {
        IndexEntry(date: Date(), snapshot: .placeholder, isStale: false)
    }

    func snapshot(for configuration: SelectIndexIntent, in context: Context) async -> IndexEntry {
        if context.isPreview { return placeholder(in: context) }
        return await entry(for: configuration)
    }

    func timeline(for configuration: SelectIndexIntent, in context: Context) async -> Timeline<IndexEntry> {
        Timeline(entries: [await entry(for: configuration)], policy: .after(WidgetRefresh.next()))
    }

    private func entry(for configuration: SelectIndexIntent) async -> IndexEntry {
        let address = configuration.index?.id ?? InphinityAPI.defaultIndex
        do {
            let s = try await InphinityAPI().snapshot(address)
            SnapshotCache.save(s, key: address)
            return IndexEntry(date: Date(), snapshot: s, isStale: false)
        } catch {
            let cached = SnapshotCache.load(IndexSnapshot.self, key: address)
            return IndexEntry(date: Date(), snapshot: cached ?? .placeholder, isStale: true)
        }
    }
}

// MARK: - Top three (medium Home Screen)

struct TopEntry: TimelineEntry {
    let date: Date
    let snapshots: [IndexSnapshot]
    let isStale: Bool
}

struct TopProvider: TimelineProvider {
    static let count = 3

    /// Three made-up rows for the placeholder and the widget gallery.
    static let sample: [IndexSnapshot] = ["MAG7", "CSUITE", "COMPUTE"].enumerated().map {
        var s = IndexSnapshot.placeholder
        s.address = "0x\(String(repeating: "0", count: 39))\($0.offset)"
        s.symbol = $0.element
        s.name = $0.element
        return s
    }

    func placeholder(in context: Context) -> TopEntry {
        TopEntry(date: Date(), snapshots: Self.sample, isStale: false)
    }

    func getSnapshot(in context: Context, completion: @escaping (TopEntry) -> Void) {
        if context.isPreview { completion(placeholder(in: context)); return }
        Task { completion(await entry(context)) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TopEntry>) -> Void) {
        Task { completion(Timeline(entries: [await entry(context)], policy: .after(WidgetRefresh.next()))) }
    }

    private func entry(_ context: Context) async -> TopEntry {
        do {
            let top = try await InphinityAPI().topSnapshots(count: Self.count)
            SnapshotCache.save(top, key: "top")
            return TopEntry(date: Date(), snapshots: top, isStale: false)
        } catch {
            return TopEntry(date: Date(), snapshots: SnapshotCache.load([IndexSnapshot].self, key: "top") ?? Self.sample,
                            isStale: true)
        }
    }
}
