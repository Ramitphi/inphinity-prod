import Foundation

/// An index's target basket: weight in basis points by Bankr symbol (AAPLc).
public struct IndexBasket: Sendable, Equatable, Hashable {
    public var address: String
    public var symbol: String
    public var name: String
    public var weights: [String: Int]

    public init(address: String, symbol: String, name: String, weights: [String: Int]) {
        self.address = address; self.symbol = symbol; self.name = name; self.weights = weights
    }

    public init(_ detail: IndexDetail) {
        self.init(address: detail.address, symbol: detail.symbol, name: detail.name,
                  weights: Dictionary(detail.components.map { ($0.symbol, $0.targetBps) }, uniquingKeysWith: +))
    }
}

/// The index that holds the most of a story's companies, and how much.
public struct StoryMatch: Sendable, Equatable {
    public var index: IndexBasket
    /// Share of the index (0–10000 bps) in the companies the story is about.
    public var exposureBps: Int
    /// The story's companies the index holds, largest weight first.
    public var companies: [String]

    /// The web's Feed shows a loose fit (under 25% of the index in the story's companies) quietly, not as a move.
    public var isStrong: Bool { exposureBps >= FeedMatch.weakExposureBps }
}

/// The read-only Feed's link from a story to an index, by holdings only (the plain-code part of the web's Feed:
/// `storyExposureBps` in src/lib/feed-order.ts, the thresholds in src/lib/mandate.ts). The app has no mandate and no
/// model pick in v1, so it never says "buy": it names the index that holds the story's companies and links to it.
public enum FeedMatch {
    /// A stock counts as part of a story when the tagger's probability reaches this (`STOCK_THRESHOLD`).
    public static let stockThreshold = 0.5
    /// A theme counts when its probability reaches this (`THEME_THRESHOLD`).
    public static let themeThreshold = 0.6
    /// Below this share of the index in the story's companies, a match is a loose fit (`WEAK_EXPOSURE_BPS`).
    public static let weakExposureBps = 2500

    /// The theme labels the web's Feed uses (`THEMES` in src/lib/mandate.ts).
    public static let themeLabels: [String: String] = [
        "ai-chips": "AI chips", "memory": "Memory", "ai-software": "AI software", "robotics": "Robotics",
        "space": "Space", "bitcoin": "Bitcoin treasuries", "big-tech": "Big Tech",
    ]

    /// The story's companies (Bankr symbols), most relevant first.
    public static func companies(_ signal: Signal) -> [String] {
        signal.stocks.filter { $0.value >= stockThreshold }
            .sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }
            .map(\.key)
    }

    /// The story's themes that clear the threshold, as labels, most likely first.
    public static func themes(_ signal: Signal) -> [String] {
        signal.themes.filter { $0.value >= themeThreshold }
            .sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }
            .map { themeLabels[$0.key] ?? $0.key }
    }

    /// How much of an index (bps) is in the companies the story is about.
    public static func exposureBps(_ weights: [String: Int], _ signal: Signal) -> Int {
        weights.reduce(0) { $0 + ((signal.stocks[$1.key] ?? 0) >= stockThreshold ? $1.value : 0) }
    }

    /// The index with the largest exposure to the story, or nil when no index holds any of its companies.
    /// Ties go to the index listed first (the API lists by Strength).
    public static func best(for signal: Signal, among baskets: [IndexBasket]) -> StoryMatch? {
        var best: StoryMatch?
        for b in baskets {
            let e = exposureBps(b.weights, signal)
            guard e > 0, e > (best?.exposureBps ?? 0) else { continue }
            let held = companies(signal).filter { b.weights[$0] != nil }
                .sorted { (b.weights[$0] ?? 0) > (b.weights[$1] ?? 0) }
            best = StoryMatch(index: b, exposureBps: e, companies: held)
        }
        return best
    }
}
