import Foundation

// Bankr's Create API shapes (the web's `src/lib/bankr.ts`: EligibleComponent, CreateConfig, CreateBody, QuoteCreate).
// Docs: https://docs.bankr.bot/token-launching/index-tokens-for-developers

/// A tokenized stock Bankr lists for new indexes (`GET /indexes/components?kind=stocks`).
public struct EligibleComponent: Codable, Sendable, Hashable, Identifiable {
    public let address: String
    public let symbol: String
    public let name: String
    public let imageUrl: String?
    public let isStock: Bool
    public let priceSource: String
    /// The largest trade its pool takes at 2% price impact, in USD.
    public let depth2PctUsd: Double?
    public let eligible: Bool
    public let refusal: String?
    public let rebalanceable: Bool
    public let sessionOnly: Bool

    public var id: String { address.lowercased() }

    public init(address: String, symbol: String, name: String, imageUrl: String? = nil, isStock: Bool = true,
                priceSource: String = "chainlink", depth2PctUsd: Double? = nil, eligible: Bool = true,
                refusal: String? = nil, rebalanceable: Bool = true, sessionOnly: Bool = false) {
        self.address = address; self.symbol = symbol; self.name = name; self.imageUrl = imageUrl; self.isStock = isStock
        self.priceSource = priceSource; self.depth2PctUsd = depth2PctUsd; self.eligible = eligible; self.refusal = refusal
        self.rebalanceable = rebalanceable; self.sessionOnly = sessionOnly
    }
}

struct ComponentList: Decodable { let components: [EligibleComponent] }

/// `GET /indexes/create-config`: fee bounds, defaults, the first-buy floor and whether creation is open.
public struct CreateConfig: Codable, Sendable, Equatable {
    public struct Bound: Codable, Sendable, Equatable {
        public let min: Int
        public let max: Int
        public let step: Int
    }
    public struct Bounds: Codable, Sendable, Equatable {
        public let feeBps: Bound
        public let holderShareBps: Bound
    }
    public struct Defaults: Codable, Sendable, Equatable {
        public let feeBps: Int
        public let holderShareBps: Int
    }
    public struct Creation: Codable, Sendable, Equatable {
        public let status: String
    }
    public let factory: String
    public let bounds: Bounds
    public let defaults: [String: Defaults]
    public let seedFloorUsd: [String: Double]
    public let creation: Creation

    /// The first buy's floor for a stock index; $100 when Bankr doesn't say.
    public var stockSeedFloorUsd: Double { seedFloorUsd["stocks"] ?? 100 }
    public var isOpen: Bool { creation.status == "open" }

    /// The web's fallback while create-config loads.
    public static let fallbackFeeBounds = Bound(min: 25, max: 100, step: 5)
}

/// The request Bankr's quote-create and build-create take, without `chain` and `account` (the web's `CreateBody`).
/// Encoded, it is the same JSON the web sends (tests compare against `createBody` in src/lib/create-form.ts).
public struct CreateBody: Codable, Sendable, Equatable, Hashable {
    public struct Component: Codable, Sendable, Equatable, Hashable {
        public let address: String
        public let weightBps: Int
        public init(address: String, weightBps: Int) { self.address = address; self.weightBps = weightBps }
    }
    public struct Rebalance: Codable, Sendable, Equatable, Hashable {
        /// "off", "manual" or "auto".
        public let mode: String
        /// "none", "monthly" or "drift".
        public let rule: String
        public let driftBps: Int
        public init(mode: String, rule: String, driftBps: Int) { self.mode = mode; self.rule = rule; self.driftBps = driftBps }
    }
    public struct FirstBuy: Codable, Sendable, Equatable, Hashable {
        /// "stable" (USDC) or "weth". The app always pays USDC, as the web does.
        public let token: String
        /// USDC in 6-decimal units, as a decimal string.
        public let amountRaw: String
        public init(token: String = "stable", amountRaw: String) { self.token = token; self.amountRaw = amountRaw }
    }
    public struct Fees: Codable, Sendable, Equatable, Hashable {
        public let feeBps: Int
        public let holderShareBps: Int
        public init(feeBps: Int, holderShareBps: Int) { self.feeBps = feeBps; self.holderShareBps = holderShareBps }
    }

    public let name: String
    public let symbol: String
    public let description: String?
    public let components: [Component]
    public let rebalance: Rebalance
    public let firstBuy: FirstBuy
    public let fees: Fees

    public init(name: String, symbol: String, description: String? = nil, components: [Component], rebalance: Rebalance,
                firstBuy: FirstBuy, fees: Fees) {
        self.name = name; self.symbol = symbol; self.description = description; self.components = components
        self.rebalance = rebalance; self.firstBuy = firstBuy; self.fees = fees
    }

    enum CodingKeys: String, CodingKey { case name, symbol, description, components, rebalance, firstBuy, fees }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(symbol, forKey: .symbol)
        try c.encodeIfPresent(description, forKey: .description)
        try c.encode(components, forKey: .components)
        try c.encode(rebalance, forKey: .rebalance)
        try c.encode(firstBuy, forKey: .firstBuy)
        try c.encode(fees, forKey: .fees)
    }
}

/// `{ chain, account, ...body }`, the body of quote-create (and build-create).
public struct AccountCreateBody: Encodable, Sendable, Equatable {
    public let chain: String
    public let account: String
    public let body: CreateBody

    public init(chain: String = "base", account: String, body: CreateBody) {
        self.chain = chain; self.account = account; self.body = body
    }

    enum CodingKeys: String, CodingKey { case chain, account }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(chain, forKey: .chain)
        try c.encode(account, forKey: .account)
        try body.encode(to: encoder)
    }
}

/// One reason quote-create says the index can't be created yet.
public struct CreateBlocker: Codable, Sendable, Equatable, Hashable {
    public let code: String
    public let floorUsd: Double?
    public let seedUsd: Double?
    public let symbol: String?
    /// INSUFFICIENT_BALANCE: what the wallet needs in total (first buy plus Bankr's setup amount), in token units.
    public let neededRaw: String?
    /// SEED_BELOW_FLOOR: the smallest first buy that passes, in USDC units.
    public let minBuyRaw: String?

    public init(code: String, floorUsd: Double? = nil, seedUsd: Double? = nil, symbol: String? = nil,
                neededRaw: String? = nil, minBuyRaw: String? = nil) {
        self.code = code; self.floorUsd = floorUsd; self.seedUsd = seedUsd; self.symbol = symbol
        self.neededRaw = neededRaw; self.minBuyRaw = minBuyRaw
    }

    /// Exactly the web's `describeBlocker` text.
    public var webText: String {
        switch code {
        case "SEED_BELOW_FLOOR":
            return "The first buy must be worth at least $\(Self.jsNumber(floorUsd ?? 100)) (it is $\(String(format: "%.2f", seedUsd ?? 0)))."
        default:
            return code.replacingOccurrences(of: "_", with: " ").lowercased() + (symbol.map { " (\($0))" } ?? "")
        }
    }

    /// Plain words for the app. Known codes get a sentence that says what to do; others fall back to the web's text.
    public var plainText: String {
        switch code {
        case "SEED_BELOW_FLOOR":
            return webText
        case "INSUFFICIENT_BALANCE":
            let token = symbol ?? "USDC"
            if let neededRaw, token == "USDC", let usd = Units.toDouble(neededRaw, decimals: 6) {
                return "The wallet needs \(Fmt.fixed(usd, min: 2, max: 2)) USDC on Base for this (the first buy plus Bankr's small setup amount), and holds less."
            }
            return "The wallet doesn't hold enough \(token) on Base for the first buy."
        case "TICKER_TAKEN":
            return "That ticker is taken on Bankr. Pick another."
        default:
            let t = webText
            return t.prefix(1).uppercased() + t.dropFirst() + "."
        }
    }

    /// Whether the blocker is about the watched wallet (so it is no reason to stop a hand-off, where another wallet signs).
    public var isAboutWallet: Bool { code == "INSUFFICIENT_BALANCE" }

    /// JavaScript's `String(n)` for the small whole or decimal numbers in blocker text.
    static func jsNumber(_ n: Double) -> String {
        n == n.rounded() && abs(n) < 1e15 ? String(Int64(n)) : String(n)
    }
}

/// quote-create's answer: index tokens the first buy mints (18 decimals), blockers, and the fee split in bps.
public struct QuoteCreate: Codable, Sendable, Equatable {
    public struct Fees: Codable, Sendable, Equatable {
        // Doubles, not Ints: a holder share that doesn't divide the fee evenly gives half basis points (SPACE: 35% to
        // holders of a 0.30% creator cut → creator 19.5, holders 10.5). As Ints, one such index failed to decode and
        // dropped out of the app (UI tests, 8 Dec 2026).
        public let totalBps: Double
        public let bankrBps: Double
        public let creatorBps: Double
        public let holdersBps: Double
    }
    public let sharesOut: String
    public let blockers: [CreateBlocker]
    public let fees: Fees

    /// Index tokens out, as a number (0 while a blocker stops the quote).
    public var shares: Double { Units.toDouble(sharesOut, decimals: 18) ?? 0 }
}

/// Decimal strings of token units, without big-integer types.
public enum Units {
    /// `raw / 10^decimals` as a Double (display only).
    public static func toDouble(_ raw: String, decimals: Int) -> Double? {
        guard !raw.isEmpty, raw.allSatisfy(\.isNumber), let v = Double(raw) else { return nil }
        return v / pow(10, Double(decimals))
    }

    /// The web's `parse(v, d)` (src/lib/format.ts: viem's `parseUnits` when `Number(v) > 0`, else 0): the typed amount
    /// in units as a decimal string, rounding half up past `decimals` places. "0" for anything empty, negative or
    /// not a plain decimal ("1e3", "1,000", " 7 ").
    public static func parse(_ v: String, decimals: Int) -> String {
        let plain = v.range(of: #"^([0-9]+(\.[0-9]*)?|\.[0-9]+)$"#, options: .regularExpression) != nil
        guard plain else { return "0" }
        let parts = v.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        var integer = parts[0].isEmpty ? "0" : parts[0]
        var fraction = parts.count > 1 ? parts[1] : ""
        while fraction.hasSuffix("0") { fraction.removeLast() }
        if fraction.count > decimals {
            let roundUp = fraction[fraction.index(fraction.startIndex, offsetBy: decimals)] >= "5"
            fraction = String(fraction.prefix(decimals))
            if roundUp {
                let carried = increment(integer + fraction)
                integer = String(carried.dropLast(decimals))
                fraction = String(carried.suffix(decimals))
                if integer.isEmpty { integer = "0" }
            }
        }
        let digits = integer + fraction.padding(toLength: decimals, withPad: "0", startingAt: 0)
        let trimmed = digits.drop { $0 == "0" }
        return trimmed.isEmpty ? "0" : String(trimmed)
    }

    /// Adds one to a string of digits.
    static func increment(_ digits: String) -> String {
        var chars = Array(digits)
        var i = chars.count - 1
        while i >= 0 {
            if chars[i] == "9" { chars[i] = "0"; i -= 1 } else {
                chars[i] = Character(String(chars[i].wholeNumberValue! + 1))
                return String(chars)
            }
        }
        return "1" + String(chars)
    }

    /// Whether a decimal string of units is above zero.
    public static func isPositive(_ raw: String) -> Bool { raw.contains { $0 != "0" } && raw.allSatisfy(\.isNumber) }
}
