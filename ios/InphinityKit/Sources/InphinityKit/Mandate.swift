import Foundation

/// The Feed's rule engine, ported from the web: `src/lib/mandate.ts` (the mandate, `allocate`, `propose`, `indexName`,
/// `firstBuyFor`) and `src/lib/feed-order.ts` (`ctaPlan`, `tabOf`, `openTab`). A model tags the story; this turns one
/// tagged story into one proposal under the user's rules, so the app can show the same Buy / Create / blocked cards
/// as inphinity.trade. No model runs here, and none can override a refusal.
///
/// One difference from the web: Swift dictionaries have no insertion order, so where the web relies on the order of
/// a JSON object (ties between equal probabilities, the order of names in a sentence) this sorts by value and then
/// by symbol. Weights can differ from the web's by a basis point when two stocks tie exactly.
public enum ThemeId: String, CaseIterable, Codable, Sendable, Identifiable {
    case aiChips = "ai-chips", memory, aiSoftware = "ai-software", robotics, space, bitcoin, bigTech = "big-tech"

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .aiChips: "AI chips"
        case .memory: "Memory"
        case .aiSoftware: "AI software"
        case .robotics: "Robotics"
        case .space: "Space"
        case .bitcoin: "Bitcoin treasuries"
        case .bigTech: "Big Tech"
        }
    }

    /// Stocks Inphinity assumes are linked to the theme; shown only as a labelled assumption, never used for weights.
    public var related: [String] {
        switch self {
        case .aiChips: ["NVDAc", "MUc", "SNDKc"]
        case .memory: ["MUc", "SNDKc"]
        case .aiSoftware: ["PLTRc", "MSFTc", "GOOGLc", "METAc"]
        case .robotics: ["TSLAc", "NVDAc", "AMZNc", "GOOGLc"]
        case .space: ["SPCXc"]
        case .bitcoin: ["MSTRc"]
        case .bigTech: ["AAPLc", "AMZNc", "GOOGLc", "METAc", "MSFTc", "NVDAc", "TSLAc"]
        }
    }
}

/// The user's standing rules for the Feed (`Mandate` in src/lib/mandate.ts). Kept on the device.
public struct Mandate: Codable, Sendable, Equatable, Hashable {
    public var interests: [ThemeId]
    /// Bankr symbols (NVDAc) the user never wants to hold.
    public var exclude: [String]
    /// Largest weight any one company may have, in basis points.
    public var maxWeightBps: Int
    /// Default amount per bet, in USDC.
    public var amountUsd: Double

    public init(interests: [ThemeId], exclude: [String], maxWeightBps: Int, amountUsd: Double) {
        self.interests = interests; self.exclude = exclude; self.maxWeightBps = maxWeightBps; self.amountUsd = amountUsd
    }

    /// The web's `DEFAULT_MANDATE`.
    public static let `default` = Mandate(interests: [.memory, .aiSoftware, .robotics], exclude: ["TSLAc"], maxWeightBps: 3000, amountUsd: 50)

    /// The caps the rule editor offers (20%–50%), plus the current one if it is something else.
    public static let caps = [2000, 2500, 3000, 3500, 4000, 5000]
    /// Quick bet amounts.
    public static let bets: [Double] = [25, 50, 100]

    /// Applies a one-tap fix from a blocked card.
    public func applying(_ fix: MandateFix) -> Mandate {
        var m = self
        if let cap = fix.maxWeightBps { m.maxWeightBps = cap }
        if let ex = fix.exclude { m.exclude = ex }
        return m
    }
}

/// A one-tap change to the rules, offered from a blocked card (`Fix` in src/lib/mandate.ts).
public struct MandateFix: Sendable, Equatable, Hashable {
    public var label: String
    public var maxWeightBps: Int?
    public var exclude: [String]?
}

/// An index that overlaps the story but breaks the rules, so it is not offered.
public struct SkippedIndex: Sendable, Equatable, Hashable {
    public var index: IndexBasket
    public var overlapBps: Int
    public var reasons: [String]
}

/// One story's card under the rules (`Proposal` in src/lib/mandate.ts, without the AI pick: the app follows the
/// rules, as the web does when there are no picks).
public enum Proposal: Sendable, Equatable {
    /// The story matches none of the user's interests (hidden, counted under the feed).
    case offInterest(best: ThemeId?)
    /// The story names no stock an index on Base can hold.
    case noExposure(theme: ThemeId, related: [String])
    /// An existing index fits the story and the rules.
    case buy(theme: ThemeId, index: IndexBasket, overlapBps: Int, skipped: [SkippedIndex])
    /// No existing index fits; these weights do, within the rules.
    case create(theme: ThemeId, weights: [String: Int], name: String, symbol: String, skipped: [SkippedIndex])
    /// Nothing fits within the rules: why, and the changes that would make it fit.
    case blocked(theme: ThemeId, title: String, reason: String, fixes: [MandateFix], skipped: [SkippedIndex])

    /// The web's `kind`, for tabs and tests.
    public var kind: String {
        switch self {
        case .offInterest: "off-interest"
        case .noExposure: "no-exposure"
        case .buy: "buy"
        case .create: "create"
        case .blocked: "blocked"
        }
    }

    public var theme: ThemeId? {
        switch self {
        case .offInterest(let best): best
        case .noExposure(let t, _), .buy(let t, _, _, _), .create(let t, _, _, _, _), .blocked(let t, _, _, _, _): t
        }
    }
}

public enum MandateRules {
    /// Bankr's limits for an index basket.
    public static let minWeightBps = 100
    public static let maxNames = 20
    /// A story counts for an interest when the tagger's probability for that theme reaches this.
    public static let themeThreshold = 0.6
    /// A stock counts as part of a story when the tagger's probability reaches this.
    public static let stockThreshold = 0.5
    /// An existing index is offered when it shares at least this much weight with the story's stocks.
    public static let buyOverlapBps = 5000

    /// The stocks a Bankr index on Base could hold on 16 Nov 2026 (`UNIVERSE`).
    public static let universe: [(symbol: String, name: String)] = [
        ("AAPLc", "Apple"), ("AMZNc", "Amazon"), ("GOOGLc", "Alphabet"), ("METAc", "Meta Platforms"), ("MSFTc", "Microsoft"),
        ("MSTRc", "Strategy"), ("MUc", "Micron Technology"), ("NVDAc", "NVIDIA"), ("PLTRc", "Palantir"), ("SNDKc", "Sandisk"),
        ("SPCXc", "SpaceX"), ("TSLAc", "Tesla"),
    ]

    /// NVDAc → NVDA.
    public static func tk(_ s: String) -> String { s.hasSuffix("c") ? String(s.dropLast()) : s }

    /// "30%" or "12.5%".
    public static func pct(_ bps: Int) -> String {
        bps % 100 == 0 ? "\(bps / 100)%" : String(format: "%.1f%%", Double(bps) / 100)
    }

    /// Everyday company name: "Micron", not "Micron Technology" (`shortName`).
    public static func shortName(_ symbol: String) -> String {
        guard let n = universe.first(where: { $0.symbol == symbol })?.name else { return tk(symbol) }
        for suffix in [" Technology", " Platforms"] where n.hasSuffix(suffix) { return String(n.dropLast(suffix.count)) }
        return n
    }

    /// A dictionary's entries, largest value first, then by key (a stable order the web gets from JSON insertion).
    static func ranked<V: Comparable>(_ d: [String: V]) -> [(key: String, value: V)] {
        var out: [(key: String, value: V)] = d.map { (key: $0.key, value: $0.value) }
        out.sort { a, b in
            if a.value != b.value { return a.value > b.value }
            return a.key < b.key
        }
        return out
    }

    /// Shared weight between two baskets: the sum of the smaller weight of each stock both hold (0–10000).
    public static func overlapBps(_ a: [String: Int], _ b: [String: Int]) -> Int {
        a.reduce(0) { $0 + min($1.value, b[$1.key] ?? 0) }
    }

    /// The rules an existing index breaks, in plain words. Empty means it complies.
    public static func violations(_ basket: IndexBasket, _ m: Mandate) -> [String] {
        var out: [String] = []
        let held = ranked(basket.weights)
        let banned = held.filter { m.exclude.contains($0.key) }.map { tk($0.key) }
        if !banned.isEmpty { out.append("holds \(banned.joined(separator: ", ")), which you excluded") }
        let over = held.filter { $0.value > m.maxWeightBps }
        if !over.isEmpty {
            out.append("puts \(over.map { "\(pct($0.value)) in \(tk($0.key))" }.joined(separator: " and ")), above your \(pct(m.maxWeightBps)) cap")
        }
        return out
    }

    public enum Allocation: Sendable {
        /// Name and weight, in the order of the scores (largest first), which the index name follows.
        case ok([(symbol: String, bps: Int)])
        case tooFew(names: Int)
        case cap(names: Int, needBps: Int)
    }

    /// Weights proportional to `scores`, none above `capBps`, each at least 1%, summing to exactly 10000. Refuses
    /// (instead of bending the cap) when the names can't reach 100% under it.
    public static func allocate(_ scores: [String: Double], capBps: Int) -> Allocation {
        let names = Array(ranked(scores).filter { $0.value > 0 }.prefix(maxNames))
        if names.count < 2 { return .tooFew(names: names.count) }
        if names.count * capBps < 10_000 {
            return .cap(names: names.count, needBps: Int((10_000.0 / Double(names.count) / 100).rounded(.up)) * 100)
        }
        // Water-filling: pin any name over the cap at the cap and share the rest pro rata, until nothing is over.
        let cap = Double(capBps) / 10_000
        var pinned = Set<Int>()
        var w: [Double] = []
        while true {
            var free = 0.0
            for (i, n) in names.enumerated() where !pinned.contains(i) { free += n.value }
            let room: Double = 1 - Double(pinned.count) * cap
            w = []
            for (i, n) in names.enumerated() { w.append(pinned.contains(i) ? cap : n.value / free * room) }
            guard let over = w.indices.first(where: { !pinned.contains($0) && w[$0] > cap + 1e-12 }) else { break }
            pinned.insert(over)
        }
        guard var bps = CreateRules.toWeightsBps(w, minBps: minWeightBps) else { return .tooFew(names: names.count) }
        // Rounding can lift a pinned name one basis point over the cap; move it to the largest name with room.
        for i in bps.indices {
            while bps[i] > capBps {
                var j: Int? = nil
                for k in bps.indices where bps[k] < capBps {
                    // Largest weight with room; on a tie, the earlier name.
                    if let cur = j { if bps[k] > bps[cur] { j = k } } else { j = k }
                }
                guard let j else { break }
                bps[i] -= 1
                bps[j] += 1
            }
        }
        return .ok(zip(names.map(\.key), bps).map { (symbol: $0, bps: $1) })
    }

    /// The first buy to pre-fill when a card proposes creating an index: the bet, or Bankr's minimum plus 5%.
    public static func firstBuy(amountUsd: Double, seedUsd: Double) -> Double {
        amountUsd >= seedUsd ? amountUsd : (seedUsd * 1.05).rounded(.up)
    }

    /// A name and ticker for a proposed index: the story's topic when there is one, else the lead companies and the
    /// theme; the ticker joins the first four letters of the two largest holdings.
    public static func indexName(_ weights: [String: Int], theme: ThemeId, topic: String?) -> (name: String, symbol: String) {
        indexName(ordered: ranked(weights).map { (symbol: $0.key, bps: $0.value) }, theme: theme, topic: topic)
    }

    /// The same, for weights in a known order: equal weights keep that order (as the web's stable sort does).
    public static func indexName(ordered weights: [(symbol: String, bps: Int)], theme: ThemeId, topic: String?) -> (name: String, symbol: String) {
        var order: [(i: Int, symbol: String, bps: Int)] = []
        for (i, w) in weights.enumerated() { order.append((i: i, symbol: w.symbol, bps: w.bps)) }
        order.sort { a, b in
            if a.bps != b.bps { return a.bps > b.bps }
            return a.i < b.i
        }
        let top: [String] = order.map { $0.symbol }
        let clean = topic.map { t -> String in
            let kept = t.unicodeScalars.filter { CharacterSet.letters.contains($0) || CharacterSet.decimalDigits.contains($0) || " &'-".unicodeScalars.contains($0) }
            return String(kept).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        }
        let name: String
        if let clean, clean.count >= 3 {
            name = String(clean.prefix(40))
        } else {
            let words: [String] = theme.label.split(separator: " ").map { (w: Substring) -> String in
                let first: String = String(w.prefix(1)).uppercased()
                return first + String(w.dropFirst())
            }
            let lead: [String] = top.prefix(2).map { shortName($0) }
            name = lead.joined(separator: " & ") + " " + words.joined(separator: " ")
        }
        let parts: [String] = top.prefix(2).map { String(tk($0).prefix(4)) }
        let sym = String(parts.joined().uppercased().prefix(8))
        return (name, sym.isEmpty ? "NEWS" : sym)
    }

    /// Turns one tagged story into one proposal under the rules, given the live index baskets.
    public static func propose(_ signal: Signal, _ m: Mandate, indexes: [IndexBasket], topic: String? = nil) -> Proposal {
        // 1. Interest: the user's theme with the highest probability, if any clears the threshold.
        var themes: [(theme: ThemeId, p: Double)] = []
        for (k, v) in signal.themes {
            if let t = ThemeId(rawValue: k) { themes.append((theme: t, p: v)) }
        }
        let order: [ThemeId] = ThemeId.allCases
        themes.sort { a, b in
            if a.p != b.p { return a.p > b.p }
            return (order.firstIndex(of: a.theme) ?? 0) < (order.firstIndex(of: b.theme) ?? 0)
        }
        guard let hit = themes.first(where: { m.interests.contains($0.theme) && $0.p >= themeThreshold }) else {
            return .offInterest(best: themes.first?.theme)
        }
        let theme = hit.theme

        // 2. The story's stocks. None means nothing on Base gives direct exposure.
        let named: [String: Double] = signal.stocks.filter { $0.value >= stockThreshold }
        if named.isEmpty { return .noExposure(theme: theme, related: theme.related) }

        // 3. Exclusions come first; they are never traded around.
        let banned: [String] = ranked(named).map { $0.key }.filter { m.exclude.contains($0) }
        let allowed: [String: Double] = named.filter { !m.exclude.contains($0.key) }
        var allowAll: MandateFix? = nil
        if !banned.isEmpty {
            let label = "Allow " + banned.map { tk($0) }.joined(separator: ", ")
            let rest: [String] = m.exclude.filter { !banned.contains($0) }
            allowAll = MandateFix(label: label, maxWeightBps: nil, exclude: rest)
        }

        // 4. Existing indexes, compared with the story's stocks (weighted by relevance, before any cap).
        let keys: [String] = ranked(allowed).map { $0.key }
        let scores: [Double] = keys.map { allowed[$0] ?? 0 }
        let relevance: [Int] = keys.isEmpty ? [] : (CreateRules.toWeightsBps(scores, minBps: 1) ?? [])
        let target: [String: Int] = Dictionary(uniqueKeysWithValues: zip(keys, relevance))
        // Plain steps with explicit types: one chained expression here is too much for the type checker.
        var candidates: [(order: Int, s: SkippedIndex)] = []
        for (i, basket) in indexes.enumerated() {
            let overlap: Int = overlapBps(target, basket.weights)
            guard overlap >= buyOverlapBps else { continue }
            let reasons: [String] = violations(basket, m)
            candidates.append((order: i, s: SkippedIndex(index: basket, overlapBps: overlap, reasons: reasons)))
        }
        candidates.sort { a, b in
            if a.s.overlapBps != b.s.overlapBps { return a.s.overlapBps > b.s.overlapBps }
            return a.order < b.order
        }
        let scored: [SkippedIndex] = candidates.map { $0.s }
        let fit: SkippedIndex? = scored.first { $0.reasons.isEmpty }
        let fitBps: Int = fit?.overlapBps ?? -1
        let skipped: [SkippedIndex] = scored.filter { !$0.reasons.isEmpty && $0.overlapBps > fitBps }
        if let fit { return .buy(theme: theme, index: fit.index, overlapBps: fit.overlapBps, skipped: skipped) }

        // 5. A new index within the rules, or a refusal that names the rule and the ways out.
        if allowed.isEmpty {
            return .blocked(theme: theme, title: "Only stocks you excluded",
                            reason: "This story is only about \(banned.map(tk).joined(separator: ", ")), which you excluded.",
                            fixes: allowAll.map { [$0] } ?? [], skipped: skipped)
        }
        switch allocate(allowed, capBps: m.maxWeightBps) {
        case .ok(let ordered):
            let n = indexName(ordered: ordered, theme: theme, topic: topic)
            return .create(theme: theme, weights: Dictionary(uniqueKeysWithValues: ordered.map { ($0.symbol, $0.bps) }),
                           name: n.name, symbol: n.symbol, skipped: skipped)
        case .tooFew:
            var fixes: [MandateFix] = []
            if let allowAll, named.count * m.maxWeightBps >= 10_000 { fixes.append(allowAll) }
            return .blocked(theme: theme, title: "Only \(keys.map(shortName).joined(separator: ", ")) fits",
                            reason: "Only \(keys.map(tk).joined(separator: ", ")) fits this story, and an index needs at least two stocks.",
                            fixes: fixes, skipped: skipped)
        case .cap(let count, let need):
            var fixes = [MandateFix(label: "Raise the cap to \(pct(need))", maxWeightBps: need, exclude: nil)]
            if let allowAll, named.count * m.maxWeightBps >= 10_000 { fixes.append(allowAll) }
            return .blocked(theme: theme, title: "Your \(pct(m.maxWeightBps)) cap can't be met",
                            reason: "Only \(count) stocks fit this story (\(keys.map(tk).joined(separator: ", "))). At \(pct(m.maxWeightBps)) each they reach \(pct(count * m.maxWeightBps)), not 100%, and I won't break your cap.",
                            fixes: fixes, skipped: skipped)
        }
    }

    /// The story's companies the rules allow: tagged at or above the threshold and not on the never-hold list.
    public static func storyStocks(_ signal: Signal, _ m: Mandate) -> [String] {
        ranked(signal.stocks).filter { $0.value >= stockThreshold && !m.exclude.contains($0.key) }.map(\.key)
    }
}

/// Where a card is listed and how loudly (src/lib/feed-order.ts).
public enum FeedTab: String, CaseIterable, Sendable, Identifiable {
    case move, maybe, news
    public var id: String { rawValue }
    public var label: String {
        switch self {
        case .move: "Moves"
        case .maybe: "Maybe"
        case .news: "News"
        }
    }
}

public enum FeedCta: Sendable, Equatable {
    /// The solid button.
    case strong
    /// Shown quietly: a close call, or the index holds little of the story's companies.
    case weak(lowExposure: Bool)
    /// A strong buy of an index that already got a solid button a few cards above.
    case `repeat`
}

public enum FeedPlan {
    /// An existing index holding less than this share of the story's companies is a loose fit (`WEAK_EXPOSURE_BPS`).
    public static let weakExposureBps = 2500
    /// An index gets a prominent Buy at most once in this many consecutive cards (`REPEAT_WINDOW`).
    public static let repeatWindow = 4

    /// How each card's action is shown (`ctaPlan`; the app has no AI confidence, so only exposure and repeats count).
    public static func cta(_ cards: [Proposal], signals: [Signal]) -> [FeedCta] {
        var lastStrong: [String: Int] = [:]
        return cards.enumerated().map { i, p in
            switch p {
            case .buy(_, let index, _, _):
                if FeedMatch.exposureBps(index.weights, signals[i]) < weakExposureBps { return .weak(lowExposure: true) }
                let k = index.address.lowercased()
                if let last = lastStrong[k], i - last < repeatWindow { return .repeat }
                lastStrong[k] = i
                return .strong
            default:
                return .strong
            }
        }
    }

    /// Which tab a card is listed under (`tabOf`).
    public static func tab(_ p: Proposal, cta: FeedCta) -> FeedTab {
        switch p {
        case .buy, .create: cta == .strong ? .move : .maybe
        case .blocked(_, _, _, let fixes, _): fixes.isEmpty ? .news : .maybe
        default: .news
        }
    }

    /// The tab to show: the one picked, else the first with any cards (Moves when all are empty).
    public static func openTab(_ counts: [FeedTab: Int], picked: FeedTab?) -> FeedTab {
        picked ?? FeedTab.allCases.first { (counts[$0] ?? 0) > 0 } ?? .move
    }
}
