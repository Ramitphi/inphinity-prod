import Foundation

// The JSON shapes of inphinity.trade's public API routes (`api/*.ts` in the web app). Fields the app doesn't use are
// left out; fields the server can send as null are optional, so a null never fails a whole list.

// MARK: - /api/indexes

/// `GET /api/indexes`: Bankr's live stock indexes, by Strength.
public struct IndexList: Codable, Sendable, Equatable {
    public var items: [IndexSummary]
    public var generatedAt: String?
}

/// One index in the list (`IndexSummary` in src/lib/bankr.ts).
public struct IndexSummary: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var address: String
    public var name: String
    public var symbol: String
    public var imageUrl: String?
    public var kind: String
    public var componentCount: Int
    public var componentsPreview: [ComponentPreview]
    public var strengthUsd: Double?
    /// USD held in the basket (the whole index, not per token). Null when Bankr has no fresh NAV.
    public var navUsd: Double?
    /// Bankr's change of the index token's own pool price. The app shows NAV change from `/api/nav-change` instead.
    public var change24hPct: Double?
    public var vol24hUsd: Double?
    public var creator: String?
    public var createdAt: String?
    public var tradingPaused: Bool

    public var id: String { address.lowercased() }

    public init(address: String, name: String, symbol: String, imageUrl: String? = nil, kind: String = "stocks",
                componentCount: Int, componentsPreview: [ComponentPreview], strengthUsd: Double? = nil,
                navUsd: Double? = nil, change24hPct: Double? = nil, vol24hUsd: Double? = nil, creator: String? = nil,
                createdAt: String? = nil, tradingPaused: Bool = false) {
        self.address = address; self.name = name; self.symbol = symbol; self.imageUrl = imageUrl; self.kind = kind
        self.componentCount = componentCount; self.componentsPreview = componentsPreview; self.strengthUsd = strengthUsd
        self.navUsd = navUsd; self.change24hPct = change24hPct; self.vol24hUsd = vol24hUsd; self.creator = creator
        self.createdAt = createdAt; self.tradingPaused = tradingPaused
    }
}

public struct ComponentPreview: Codable, Sendable, Equatable, Hashable {
    public var symbol: String
    public var imageUrl: String?
    public init(symbol: String, imageUrl: String? = nil) { self.symbol = symbol; self.imageUrl = imageUrl }
}

// MARK: - /api/index-detail

/// `GET /api/index-detail?address=0x…` (`IndexDetail` in src/lib/bankr.ts).
public struct IndexDetail: Codable, Sendable, Equatable, Identifiable {
    public var address: String
    public var name: String
    public var symbol: String
    public var imageUrl: String?
    public var description: String?
    public var creator: String?
    public var createdAt: String?
    /// USD held in the basket.
    public var navUsd: Double?
    /// NAV per index token in USD. Null together with `navUsd` when Bankr's NAV is stale.
    public var navPerShareUsd: Double?
    public var navAsOf: String?
    public var circulatingSupplyRaw: String?
    public var strengthUsd: Double?
    public var feeBps: Int
    public var holderShareBps: Int?
    public var fees: Fees?
    public var rebalance: Rebalance?
    public var status: IndexStatus?
    public var components: [IndexComponent]

    public var id: String { address.lowercased() }

    public struct Fees: Codable, Sendable, Equatable {
        // Doubles, not Ints: a holder share that doesn't divide the fee evenly gives half basis points (SPACE: 35% to
        // holders of a 0.30% creator cut → creator 19.5, holders 10.5). As Ints, one such index failed to decode and
        // dropped out of the app (UI tests, 8 Dec 2026).
        public var totalBps: Double
        public var bankrBps: Double
        public var creatorBps: Double
        public var holdersBps: Double
    }

    public struct Rebalance: Codable, Sendable, Equatable {
        /// `off`, `manual` or `auto`.
        public var mode: String
        public var rule: String?
        public var driftBps: Int?
    }

    public struct IndexStatus: Codable, Sendable, Equatable {
        public var buysBlocked: String?
        public var sellsBlocked: String?
        public var marketOpen: Bool?
        public var navStale: Bool?
    }
}

/// One stock in an index's basket.
public struct IndexComponent: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var address: String
    public var symbol: String
    public var name: String
    public var decimals: Int
    public var isStock: Bool?
    public var targetBps: Int
    public var currentBps: Int
    public var balanceRaw: String?
    public var valueUsd: Double?
    public var priceUsd: Double?
    public var priceSource: String?
    public var sessionOnly: Bool?

    public var id: String { address.lowercased() }

    public init(address: String, symbol: String, name: String, decimals: Int = 8, isStock: Bool? = true,
                targetBps: Int, currentBps: Int, balanceRaw: String? = nil, valueUsd: Double? = nil,
                priceUsd: Double? = nil, priceSource: String? = nil, sessionOnly: Bool? = nil) {
        self.address = address; self.symbol = symbol; self.name = name; self.decimals = decimals; self.isStock = isStock
        self.targetBps = targetBps; self.currentBps = currentBps; self.balanceRaw = balanceRaw; self.valueUsd = valueUsd
        self.priceUsd = priceUsd; self.priceSource = priceSource; self.sessionOnly = sessionOnly
    }
}

// MARK: - /api/nav-history, /api/nav-change

/// The chart ranges, as the web app's Hour / Day / Week buttons (`NavRange` in src/lib/nav.ts).
public enum NavRange: String, Codable, Sendable, CaseIterable, Identifiable {
    case hours, days, weeks
    public var id: String { rawValue }
    /// The button label, as on the web.
    public var label: String {
        switch self { case .hours: "Hour"; case .days: "Day"; case .weeks: "Week" }
    }
    /// What the points cover, as on the web.
    public var span: String {
        switch self {
        case .hours: "hourly, last 48 hours"
        case .days: "daily, last 60 days"
        case .weeks: "weekly, last 52 weeks"
        }
    }
}

/// One chart point: `t` in milliseconds since 1970, `nav` the NAV per token in USD.
public struct NavPoint: Codable, Sendable, Equatable, Hashable {
    public var t: Double
    public var nav: Double
    public init(t: Double, nav: Double) { self.t = t; self.nav = nav }
    public var date: Date { Date(timeIntervalSince1970: t / 1000) }
}

/// `GET /api/nav-history?address=0x…&range=…`.
public struct NavHistory: Codable, Sendable, Equatable {
    public var range: NavRange
    public var points: [NavPoint]
    public var generatedAt: String?
}

/// `GET /api/nav-change?addresses=…`: 24h change in NAV per token, in percent, by lowercase address. An index with
/// under a day of complete NAV has no entry.
public struct NavChange: Codable, Sendable, Equatable {
    public var change: [String: Double]
    public var generatedAt: String?
}

// MARK: - /api/feed

/// `GET /api/feed` (`FeedResponse` in api/feed.ts).
public struct FeedResponse: Codable, Sendable, Equatable {
    public var items: [NewsItem]
    /// `model` for real stories, `sample` for the hand-written ones.
    public var tagger: String
    public var source: String
    /// Why the samples are shown, when they are.
    public var note: String?
    public var updatedAt: String?
    public var lastRunAt: String?
    public var lastRunErrors: Int?
    public var failingSince: String?
    public var generatedAt: String?

    public var isSample: Bool { tagger == "sample" || source == "sample" }
}

/// One story (`NewsItem` in src/lib/news.ts).
public struct NewsItem: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var id: String
    /// True for the made-up sample stories; the app stamps them SAMPLE.
    public var sample: Bool
    public var headline: String
    public var topic: String?
    public var summary: String
    public var source: Source
    public var publishedAt: String
    /// Bankr symbol of the filer or newsroom owner (GOOGLc).
    public var symbol: String?
    public var facts: [Fact]
    /// Inphinity's interpretation, labelled as opinion.
    public var opinions: [String]
    public var signal: Signal

    public struct Source: Codable, Sendable, Equatable, Hashable {
        public var name: String
        public var url: String?
        /// `sec`, `newsroom` or `sample`.
        public var kind: String?
    }

    public struct Fact: Codable, Sendable, Equatable, Hashable {
        public var text: String
        public var cite: String?
        public var quote: String?
    }

    public init(id: String, sample: Bool = false, headline: String, topic: String? = nil, summary: String = "",
                source: Source = .init(name: "test"), publishedAt: String, symbol: String? = nil, facts: [Fact] = [],
                opinions: [String] = [], signal: Signal) {
        self.id = id; self.sample = sample; self.headline = headline; self.topic = topic; self.summary = summary
        self.source = source; self.publishedAt = publishedAt; self.symbol = symbol; self.facts = facts
        self.opinions = opinions; self.signal = signal
    }
}

/// What the tagger returned for a story: probability per theme and per stock (Bankr symbol).
public struct Signal: Codable, Sendable, Equatable, Hashable {
    public var themes: [String: Double]
    public var stocks: [String: Double]
    public init(themes: [String: Double] = [:], stocks: [String: Double]) { self.themes = themes; self.stocks = stocks }
}

extension NewsItem.Source {
    public init(name: String) { self.init(name: name, url: nil, kind: nil) }
}

// MARK: - /api/pnl

/// `GET /api/pnl?wallet=0x…`: a wallet's stock-index positions with cost basis and realised P&L.
public struct PnlResponse: Codable, Sendable, Equatable {
    public var wallet: String
    public var positions: [PnlPosition]
    public var syncedAt: String?
    /// False while a fresh database is still catching up: P&L may be partial.
    public var caughtUp: Bool
}

/// One position (`PnlPosition` in server/queries.ts).
public struct PnlPosition: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var vault: String
    public var symbol: String
    public var name: String
    /// Index tokens held, in base units (18 decimals), as a decimal string.
    public var sharesRaw: String
    /// Average cost of the tokens still held, in USD.
    public var costUsd: Double
    public var realisedUsd: Double
    public var paidUsd: Double
    public var receivedUsd: Double
    public var moves: Int
    /// Some moves weren't paid in USDC and were valued at NAV at the time.
    public var estimated: Bool
    /// The history couldn't be read in full: no P&L is shown.
    public var incomplete: Bool
    public var firstAt: String?
    public var lastAt: String?

    public var id: String { vault.lowercased() }

    public init(vault: String, symbol: String, name: String, sharesRaw: String, costUsd: Double, realisedUsd: Double = 0,
                paidUsd: Double = 0, receivedUsd: Double = 0, moves: Int = 1, estimated: Bool = false,
                incomplete: Bool = false, firstAt: String? = nil, lastAt: String? = nil) {
        self.vault = vault; self.symbol = symbol; self.name = name; self.sharesRaw = sharesRaw; self.costUsd = costUsd
        self.realisedUsd = realisedUsd; self.paidUsd = paidUsd; self.receivedUsd = receivedUsd; self.moves = moves
        self.estimated = estimated; self.incomplete = incomplete; self.firstAt = firstAt; self.lastAt = lastAt
    }
}

// MARK: - /api/stats

/// `GET /api/stats`: trades, wallets and volume on stock indexes, overall and through Inphinity.
public struct Stats: Codable, Sendable, Equatable {
    public var all: Totals
    public var inphinity: Totals
    public var perIndex: [PerIndex]
    public var syncedAt: String?
    public var caughtUp: Bool

    public struct Totals: Codable, Sendable, Equatable {
        public var trades: Int
        public var wallets: Int
        public var volumeUsd: Double
    }

    public struct PerIndex: Codable, Sendable, Equatable {
        public var symbol: String
        public var vault: String
        public var trades: Int
        public var wallets: Int
        public var volumeUsd: Double
    }
}
