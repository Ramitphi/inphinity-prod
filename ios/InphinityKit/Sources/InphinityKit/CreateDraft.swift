import Foundation

/// How the index rebalances (the web's `Rebalance` in src/lib/create-form.ts).
public enum RebalanceChoice: String, CaseIterable, Sendable, Codable, Identifiable {
    case autoMonthly = "auto-monthly"
    case autoDrift = "auto-drift"
    case manual
    case off

    public var id: String { rawValue }

    /// The option's title and note, as on the web's Rules step.
    public var title: String {
        switch self {
        case .autoMonthly: "Auto, monthly"
        case .autoDrift: "Auto, when a weight drifts"
        case .manual: "Manual"
        case .off: "Off"
        }
    }

    public var note: String {
        switch self {
        case .autoMonthly: "Back to these weights"
        case .autoDrift: "Only when a stock moves away from its target"
        case .manual: "I propose new weights"
        case .off: "Weights drift with prices"
        }
    }

    /// The short label on the summary (the web's `REBALANCE_LABEL`).
    public var label: String {
        switch self {
        case .autoMonthly: "Auto, monthly"
        case .autoDrift: "Auto, on drift"
        case .manual: "Manual (you propose)"
        case .off: "Off (weights drift)"
        }
    }

    /// The request's `rebalance` for this choice (the web's `rebalanceBody`).
    public func body(drift: Int) -> CreateBody.Rebalance {
        switch self {
        case .autoMonthly: .init(mode: "auto", rule: "monthly", driftBps: 0)
        case .autoDrift: .init(mode: "auto", rule: "drift", driftBps: drift * 100)
        case .manual: .init(mode: "manual", rule: "none", driftBps: 0)
        case .off: .init(mode: "off", rule: "none", driftBps: 0)
        }
    }

    /// The choice a request's `rebalance` came from.
    public init?(body: CreateBody.Rebalance) {
        switch (body.mode, body.rule) {
        case ("auto", "monthly"): self = .autoMonthly
        case ("auto", "drift"): self = .autoDrift
        case ("manual", _): self = .manual
        case ("off", _): self = .off
        default: return nil
        }
    }
}

/// One stock in the basket and its weight in basis points.
public struct Pick: Sendable, Equatable, Hashable, Codable {
    public let address: String
    public var bps: Int
    public init(address: String, bps: Int) { self.address = address; self.bps = bps }
}

/// The Create form's rules, a port of src/lib/create-form.ts (and `toWeightsBps` from src/lib/mag7.ts). Tests compare
/// every function with the web's answers (`Fixtures/create-web.json`, written by `bun scripts/ios-create-fixtures.ts`).
public enum CreateRules {
    public static let minComponents = 2
    public static let maxComponents = 20
    public static let minWeightBps = 100
    public static let nameMax = 32
    public static let feeChoices = [25, 50, 75, 100]
    public static let bankrFeeSharePct = 40
    public static let driftRange = 10...200
    public static let driftStep = 10
    public static let driftInitial = 50
    public static let firstBuyDefault = "105"
    /// The web's Strength note: the basket needs this much pool depth (Bankr's rule, stated on the web's Basket step).
    public static let strengthMinUsd = 5_000.0

    /// 100% split into `n` weights that add up to exactly 10000, the first ones taking the remainder.
    public static func equal(_ n: Int) -> [Int] {
        guard n > 0 else { return [] }
        return (0..<n).map { 10_000 / n + ($0 < 10_000 % n ? 1 : 0) }
    }

    public static func splitEqually(_ addresses: [String]) -> [Pick] {
        let w = equal(addresses.count)
        return addresses.enumerated().map { Pick(address: $0.element, bps: w[$0.offset]) }
    }

    public static func clampBps(_ v: Double) -> Int {
        max(0, min(10_000, Int((v).rounded(.toNearestOrAwayFromZero))))
    }

    /// Upper-case letters and digits, at most 10 (what the ticker field keeps).
    public static func cleanTicker(_ s: String) -> String {
        String(s.uppercased().unicodeScalars.filter { ("A"..."Z").contains($0) || ("0"..."9").contains($0) }.prefix(10).map(Character.init))
    }

    public static func isTicker(_ s: String) -> Bool {
        (2...10).contains(s.count) && s.unicodeScalars.allSatisfy { ("A"..."Z").contains($0) || ("0"..."9").contains($0) }
    }

    /// Why the basket can't go on, in the order the user can fix it; nil when it can.
    public static func basketProblem(_ picks: [Pick]) -> String? {
        let total = picks.reduce(0) { $0 + $1.bps }
        if picks.count < minComponents { return "Pick at least 2 stocks to continue." }
        if picks.count > maxComponents { return "An index holds at most 20 stocks. Remove some to continue." }
        if !picks.allSatisfy({ $0.bps >= minWeightBps }) { return "Every stock needs at least 1%. Raise it or remove the stock." }
        if total != 10_000 { return "Weights add up to \(pct2(total)). They need to total 100%." }
        return nil
    }

    /// Why the name and ticker can't go on; nil when they can. `tickerFree` is Bankr's answer, nil while unknown.
    public static func nameProblem(name: String, symbol: String, tickerFree: Bool?) -> String? {
        let sym = symbol.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Give your index a name to continue." }
        if !isTicker(sym) { return "The ticker needs 2 to 10 letters or digits." }
        if tickerFree == false { return "The ticker \(sym) is taken. Try another." }
        return nil
    }

    /// "100.00% ■ fully allocated" / "95.00% (under by 5.00%)".
    public static func totalText(_ total: Int) -> String {
        if total == 10_000 { return "\(pct2(total)) ■ fully allocated" }
        return "\(pct2(total)) (\(total > 10_000 ? "over" : "under") by \(pct2(abs(10_000 - total))))"
    }

    /// bps as "12.34%" (two decimals, like JavaScript's `(b / 100).toFixed(2)`).
    static func pct2(_ bps: Int) -> String {
        String(format: "%@%d.%02d%%", bps < 0 ? "-" : "", abs(bps) / 100, abs(bps) % 100)
    }

    /// The fee split in hundredths of a basis point (parts add up to the fee).
    public struct FeeSplit: Equatable, Sendable {
        public let bankr: Int
        public let creator: Int
        public let holders: Int
    }

    public static func feeSplit(feeBps: Int, holderPct: Int) -> FeeSplit {
        let bankr = feeBps * bankrFeeSharePct
        // Math.round in JavaScript rounds .5 up; the value here is never negative.
        let holders = Int((Double((feeBps * 100 - bankr) * holderPct) / 100).rounded(.toNearestOrAwayFromZero))
        return FeeSplit(bankr: bankr, creator: feeBps * 100 - bankr - holders, holders: holders)
    }

    /// A fee part in hundredths of a bps as percent: 2000 → "0.20%", 15 → "0.0015%".
    public static func feePart(_ h: Int) -> String {
        let digits = h % 100 == 0 ? 2 : 4
        return String(format: "%.\(digits)f%%", Double(h) / 10_000)
    }

    /// Positive values → integer bps summing to exactly 10000, each at least `minBps`, largest remainder first.
    /// A port of `toWeightsBps` (src/lib/mag7.ts), operation for operation so the doubles match.
    public static func toWeightsBps(_ values: [Double], minBps: Int = 100) -> [Int]? {
        let total = values.reduce(0, +)
        guard total > 0, values.allSatisfy({ $0 > 0 }), values.count * minBps <= 10_000 else { return nil }
        var floored = Set<Int>()
        func freeTotal() -> Double {
            values.enumerated().reduce(0.0) { s, e in floored.contains(e.offset) ? s : s + e.element }
        }
        while true {
            let ft = freeTotal()
            let room = Double(10_000 - floored.count * minBps)
            guard let next = values.indices.first(where: { !floored.contains($0) && (values[$0] / ft) * room < Double(minBps) }) else { break }
            floored.insert(next)
        }
        let ft = freeTotal()
        let room = Double(10_000 - floored.count * minBps)
        let exact = values.indices.map { floored.contains($0) ? Double(minBps) : (values[$0] / ft) * room }
        var out = exact.map { Int($0.rounded(.down)) }
        var left = 10_000 - out.reduce(0, +)
        // JavaScript's sort is stable: equal remainders keep index order.
        let order = exact.indices.map { ($0, exact[$0] - exact[$0].rounded(.down)) }
            .sorted { $0.1 != $1.1 ? $0.1 > $1.1 : $0.0 < $1.0 }
        for (i, _) in order {
            if left <= 0 { break }
            out[i] += 1
            left -= 1
        }
        return out
    }
}

/// Everything the user has set on the Create tab. A value type: the app's view model holds one, tests build them.
public struct CreateDraft: Sendable, Equatable {
    public enum Preset: String, Sendable { case mag7Cap = "mag7-cap" }

    public var name = ""
    public var symbol = ""
    /// The basket, in the order `toggle` and the presets left it (weights follow that order, as on the web).
    public var picks: [Pick] = []
    public var preset: Preset?
    public var rebalance: RebalanceChoice = .autoMonthly
    public var drift = CreateRules.driftInitial
    public var feeBps = 50
    public var holderPct = 0
    /// The first buy as typed, in USDC.
    public var firstBuy = CreateRules.firstBuyDefault

    public init() {}

    public var total: Int { picks.reduce(0) { $0 + $1.bps } }
    public var cleanSymbol: String { symbol.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() }
    public func bps(of address: String) -> Int { picks.first { $0.address == address }?.bps ?? 0 }
    public func contains(_ address: String) -> Bool { picks.contains { $0.address == address } }

    /// Adds or removes a stock and splits the basket equally again (the web's tile tap). `board` is the eligible list's
    /// order, which the web keeps the basket in.
    public mutating func toggle(_ address: String, board: [String]) {
        preset = nil
        let now = board.filter(contains)
        picks = CreateRules.splitEqually(now.contains(address) ? now.filter { $0 != address } : now + [address])
    }

    public mutating func setWeight(_ address: String, bps: Double) {
        preset = nil
        let v = CreateRules.clampBps(bps)
        picks = picks.map { $0.address == address ? Pick(address: $0.address, bps: v) : $0 }
    }

    /// The − and + buttons: one percentage point.
    public mutating func step(_ address: String, by delta: Int) {
        setWeight(address, bps: Double(bps(of: address) + delta))
    }

    public mutating func splitEqually(board: [String]) {
        preset = nil
        picks = CreateRules.splitEqually(board.filter(contains))
    }

    /// Mag 7, equal: the Mag 7 stocks that are eligible, in board order, split equally.
    public mutating func applyMag7Equal(eligible: [EligibleComponent]) {
        preset = nil
        picks = CreateRules.splitEqually(eligible.filter { Mag7.symbols.contains($0.symbol) }.map(\.address))
    }

    /// Mag 7 by live market cap. Nil when a Mag 7 stock isn't eligible on Bankr right now (the web says so in a toast).
    /// Sets rebalancing to Manual: Bankr's Auto mode would restore these starting weights while caps keep moving.
    @discardableResult
    public mutating func applyMag7Cap(_ rows: [Mag7.Row], eligible: [EligibleComponent]) -> Bool {
        var bySymbol: [String: String] = [:]
        for c in eligible { bySymbol[c.symbol] = c.address }
        guard !rows.isEmpty, rows.allSatisfy({ bySymbol[$0.stock.symbol] != nil }) else { return false }
        picks = rows.map { Pick(address: bySymbol[$0.stock.symbol]!, bps: $0.bps) }
        if name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { name = "Magnificent 7" }
        rebalance = .manual
        preset = .mag7Cap
        return true
    }

    public var basketProblem: String? { CreateRules.basketProblem(picks) }
    public func nameProblem(tickerFree: Bool?) -> String? {
        CreateRules.nameProblem(name: name, symbol: symbol, tickerFree: tickerFree)
    }

    /// The first buy in USDC units (6 decimals), as the web's `parse(firstBuy, 6)`.
    public var firstBuyRaw: String { Units.parse(firstBuy, decimals: 6) }
    public var firstBuyUsd: Double { Units.toDouble(firstBuyRaw, decimals: 6) ?? 0 }
    public var feeSplit: CreateRules.FeeSplit { CreateRules.feeSplit(feeBps: feeBps, holderPct: holderPct) }

    /// "Auto at 50% drift" or the choice's label.
    public var rebalanceText: String {
        rebalance == .autoDrift ? "Auto at \(drift)% drift" : rebalance.label
    }

    /// The request for quote-create / build-create, components in board order (as the web sends them).
    public func body(board: [String]) -> CreateBody {
        let ordered = board.filter(contains)
        return CreateBody(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
            symbol: cleanSymbol,
            components: ordered.map { .init(address: $0, weightBps: bps(of: $0)) },
            rebalance: rebalance.body(drift: drift),
            firstBuy: .init(token: "stable", amountRaw: firstBuyRaw),
            fees: .init(feeBps: feeBps, holderShareBps: holderPct * 100)
        )
    }
}

extension CreateRules {
    /// Company name without legal suffixes, for tiles: "Micron Technology, Inc." → "Micron" (the web's `shortName`).
    public static func shortName(_ name: String) -> String {
        if name == "Space Exploration Technologies Corp." { return "SpaceX" }
        let suffix = #",?\s+(Inc\.?|Corporation|Corp\.?|Technologies|Technology|Platforms|Holdings|Co\.?)$"#
        var s = name
        while let r = s.range(of: suffix, options: [.regularExpression, .caseInsensitive]) {
            let next = String(s[..<r.lowerBound])
            if next.trimmingCharacters(in: .whitespaces).isEmpty { return s }
            s = next
        }
        return s
    }
}
