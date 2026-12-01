import Foundation

/// A position from `/api/pnl` valued at the current NAV per token. Average-cost P&L, as the web's Portfolio:
/// value = tokens × NAV per token; unrealised = value − cost of the tokens still held.
public struct ValuedPosition: Sendable, Equatable, Identifiable {
    public let position: PnlPosition
    /// NAV per token in USD, from `/api/index-detail`; nil while unknown.
    public let navPerShare: Double?

    public var id: String { position.id }
    public var shares: Double { PnlMath.shares(position.sharesRaw) }
    public var valueUsd: Double? { navPerShare.map { shares * $0 } }

    /// Unrealised P&L in USD; nil when the NAV is unknown or the history is incomplete (the web shows no P&L then).
    public var unrealisedUsd: Double? {
        guard !position.incomplete, let v = valueUsd else { return nil }
        return v - position.costUsd
    }

    /// Unrealised P&L as a percent of cost; nil when there's no cost to compare with.
    public var unrealisedPct: Double? {
        guard let u = unrealisedUsd, position.costUsd > 0 else { return nil }
        return u / position.costUsd * 100
    }

    public init(position: PnlPosition, navPerShare: Double?) {
        self.position = position
        self.navPerShare = navPerShare
    }
}

/// Sums over a wallet's positions.
public struct PortfolioTotals: Sendable, Equatable {
    /// Value of every position whose NAV is known.
    public var valueUsd: Double
    /// Cost of the positions with a complete history and a known NAV (what unrealised is measured against).
    public var costUsd: Double
    public var unrealisedUsd: Double
    public var realisedUsd: Double
    /// Positions with an incomplete history (no P&L).
    public var incomplete: Int
    /// Positions whose NAV isn't known yet (not in the value).
    public var pricing: Int
    public var estimated: Bool

    public var unrealisedPct: Double? { costUsd > 0 ? unrealisedUsd / costUsd * 100 : nil }
}

public enum PnlMath {
    /// Index tokens from base units (18 decimals). Exact enough for display: Double keeps ~15 significant digits.
    public static func shares(_ raw: String, decimals: Int = 18) -> Double {
        guard let whole = Decimal(string: raw) else { return 0 }
        var scaled = whole
        var divisor = Decimal(1)
        for _ in 0..<decimals { divisor *= 10 }
        scaled /= divisor
        return NSDecimalNumber(decimal: scaled).doubleValue
    }

    public static func totals(_ positions: [ValuedPosition]) -> PortfolioTotals {
        var t = PortfolioTotals(valueUsd: 0, costUsd: 0, unrealisedUsd: 0, realisedUsd: 0, incomplete: 0, pricing: 0, estimated: false)
        for p in positions {
            t.realisedUsd += p.position.realisedUsd
            if p.position.estimated { t.estimated = true }
            if p.position.incomplete { t.incomplete += 1 }
            guard let v = p.valueUsd else { t.pricing += 1; continue }
            t.valueUsd += v
            if let u = p.unrealisedUsd {
                t.unrealisedUsd += u
                t.costUsd += p.position.costUsd
            }
        }
        return t
    }

    /// Positions worth showing: those still holding tokens, largest value first (unknown values last).
    public static func held(_ positions: [ValuedPosition]) -> [ValuedPosition] {
        positions.filter { $0.shares > 0 }.sorted { ($0.valueUsd ?? -1) > ($1.valueUsd ?? -1) }
    }
}
