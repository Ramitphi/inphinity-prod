import Foundation

/// The Create form's rules and request, as the web's src/pages/Create.tsx: basket and name checks in the order the user
/// can fix them, the equal split, the rebalance choices and the `CreateBody` sent to quote-create and build-create.
public struct CreateForm: Equatable, Sendable {
    public enum Rebalance: String, CaseIterable, Identifiable, Sendable {
        case autoMonthly = "auto-monthly", autoDrift = "auto-drift", manual, off
        public var id: String { rawValue }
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
    }

    public struct Pick: Equatable, Sendable { public var address: String; public var bps: Int }

    public static let feeChoices = [25, 50, 75, 100]
    public var name = ""
    public var symbolText = ""
    public var picks: [Pick] = []
    public var rebalance: Rebalance = .autoMonthly
    /// Drift threshold in percent (auto-drift).
    public var driftPct = 50
    public var feeBps = 50
    public var holderPct = 0
    public var firstBuy = "105"

    public init() {}

    /// The ticker as typed, uppercased with anything but A–Z and 0–9 removed, at most 10.
    public var symbol: String { String(symbolText.uppercased().filter { ($0 >= "A" && $0 <= "Z") || ($0 >= "0" && $0 <= "9") }.prefix(10)) }
    public var total: Int { picks.reduce(0) { $0 + $1.bps } }

    /// `n` weights that add up to 100% (the first ones take the remainder).
    public static func equal(_ n: Int) -> [Int] {
        guard n > 0 else { return [] }
        return (0..<n).map { 10_000 / n + ($0 < 10_000 % n ? 1 : 0) }
    }

    public mutating func toggle(_ address: String) {
        var list = picks.map(\.address)
        if let i = list.firstIndex(of: address) { list.remove(at: i) } else { list.append(address) }
        let w = Self.equal(list.count)
        picks = list.enumerated().map { Pick(address: $1, bps: w[$0]) }
    }

    public mutating func setWeight(_ address: String, _ bps: Int) {
        guard let i = picks.firstIndex(where: { $0.address == address }) else { return }
        picks[i].bps = max(0, min(10_000, bps))
    }

    public var basketWhy: String? {
        if picks.count < 2 { return "Pick at least 2 stocks to continue." }
        if picks.count > 20 { return "An index holds at most 20 stocks. Remove some to continue." }
        if !picks.allSatisfy({ $0.bps >= 100 }) { return "Every stock needs at least 1%. Raise it or remove the stock." }
        if total != 10_000 { return "Weights add up to \(String(format: "%.2f", Double(total) / 100))%. They need to total 100%." }
        return nil
    }

    /// `tickerTaken`: Bankr's ticker check said no.
    public func nameWhy(tickerTaken: Bool) -> String? {
        if name.trimmingCharacters(in: .whitespaces).isEmpty { return "Give your index a name to continue." }
        if !(2...10).contains(symbol.count) { return "The ticker needs 2 to 10 letters or digits." }
        if tickerTaken { return "The ticker \(symbol) is taken. Try another." }
        return nil
    }

    public var firstBuyRaw: BigUInt { Units.parse(firstBuy, decimals: 6) ?? BigUInt() }

    public var body: CreateBody {
        let reb: CreateBody.Rebalance = switch rebalance {
        case .autoMonthly: .init(mode: "auto", rule: "monthly", driftBps: 0)
        case .autoDrift: .init(mode: "auto", rule: "drift", driftBps: driftPct * 100)
        case .manual: .init(mode: "manual", rule: "none", driftBps: 0)
        case .off: .init(mode: "off", rule: "none", driftBps: 0)
        }
        return CreateBody(
            name: name.trimmingCharacters(in: .whitespaces), symbol: symbol,
            components: picks.map { .init(address: $0.address, weightBps: $0.bps) }, rebalance: reb,
            firstBuy: .init(token: "stable", amountRaw: firstBuyRaw.description), fees: .init(feeBps: feeBps, holderShareBps: holderPct * 100))
    }

    /// The wallet steps for a checked build-create (Create.tsx `plan`): titles from `CreateCheck`, the app's own words.
    public static func steps(_ checked: [CreateCheck.Step], symbol: String, firstBuy: String) -> [StepDef] {
        checked.enumerated().map { i, s in
            s.kind == .create
                ? .raw(id: "create-\(i)", title: s.title,
                       why: "Deploys your index token on Base, opens its pools and makes your first buy, minted to you and locked for 24 hours.",
                       pending: "Creating \(symbol)", s.tx)
                : .raw(id: "\(s.kind.rawValue)-\(i)", title: s.title,
                       why: "Lets Bankr's index factory take your first buy (\(firstBuy) USDC) plus Bankr's small setup amount from your wallet. Only this amount.",
                       pending: "Approving USDC", s.tx)
        }
    }
}
