import Foundation

/// What the Create tab hands over when the user taps "Create onchain": the exact request for Bankr (the web's
/// `CreateBody`) and the Bankr symbol of each component, by lowercase address (for the web link and the wallet's
/// review sheet). Built by `CreateDraft.request(eligible:)`.
public struct CreateRequest: Sendable, Equatable {
    public let body: CreateBody
    public let symbols: [String: String]

    public init(body: CreateBody, symbols: [String: String]) {
        self.body = body
        self.symbols = Dictionary(symbols.map { ($0.key.lowercased(), $0.value) }, uniquingKeysWith: { a, _ in a })
    }

    /// The `/create?…` parameters that pre-fill the whole web form and open it on Review (the web's `createLink`).
    public var linkParams: CreateLink.Params {
        let choice = RebalanceChoice(body: body.rebalance)
        let raw = Double(body.firstBuy.amountRaw) ?? 0
        return CreateLink.Params(
            basket: body.components.map { (symbols[$0.address.lowercased()] ?? $0.address, $0.weightBps) },
            name: body.name.isEmpty ? nil : body.name,
            symbol: body.symbol.isEmpty ? nil : body.symbol,
            rebalance: choice,
            drift: choice == .autoDrift ? body.rebalance.driftBps / 100 : nil,
            feeBps: body.fees.feeBps,
            holderPct: body.fees.holderShareBps / 100,
            firstBuy: raw > 0 ? CreateLink.jsNumber((raw / 10_000).rounded() / 100) : nil,
            review: true
        )
    }

    /// The hand-off page on inphinity.trade.
    public var webURL: URL { CreateLink.url(base: Inphinity.site, linkParams) }
}

public enum CreateResult: Sendable, Equatable {
    /// The request went to inphinity.trade, where the user's wallet signs; the app doesn't learn the outcome.
    case handedOff(URL)
    /// The index is live (a native signer sent the transactions): the new index token and the create transaction.
    case created(index: String, transaction: String)
}

/// Turns a reviewed request into an index onchain. The app's default is `WebHandoffCreator`; the wallet work replaces it
/// with a signer that calls build-create, checks it (the web's `checkBuildCreate`), shows the approval warning and
/// sends the transactions (DECISIONS §46, "How the wallet work plugs in").
public protocol IndexCreating: Sendable {
    func create(_ request: CreateRequest) async throws -> CreateResult
}

/// The default: opens inphinity.trade's Create page with everything pre-filled (in-app Safari view), where the web's
/// location check, attestation, build-create check and wallet run as they do in a browser.
public struct WebHandoffCreator: IndexCreating {
    let open: @Sendable @MainActor (URL) -> Void

    public init(open: @escaping @Sendable @MainActor (URL) -> Void) { self.open = open }

    public func create(_ request: CreateRequest) async throws -> CreateResult {
        let url = request.webURL
        await open(url)
        return .handedOff(url)
    }
}

/// `/create?…` links, the same string as the web's `createLink` (src/lib/create-form.ts).
public enum CreateLink {
    public struct Params: Sendable, Equatable {
        public var basket: [(symbol: String, bps: Int)]
        public var with: String?
        public var name: String?
        public var symbol: String?
        public var rebalance: RebalanceChoice?
        public var drift: Int?
        public var feeBps: Int?
        public var holderPct: Int?
        public var firstBuy: String?
        public var review: Bool

        public init(basket: [(symbol: String, bps: Int)] = [], with: String? = nil, name: String? = nil, symbol: String? = nil,
                    rebalance: RebalanceChoice? = nil, drift: Int? = nil, feeBps: Int? = nil, holderPct: Int? = nil,
                    firstBuy: String? = nil, review: Bool = false) {
            self.basket = basket; self.with = with; self.name = name; self.symbol = symbol; self.rebalance = rebalance
            self.drift = drift; self.feeBps = feeBps; self.holderPct = holderPct; self.firstBuy = firstBuy; self.review = review
        }

        public static func == (a: Params, b: Params) -> Bool {
            a.basket.map { "\($0.symbol):\($0.bps)" } == b.basket.map { "\($0.symbol):\($0.bps)" } && a.with == b.with
                && a.name == b.name && a.symbol == b.symbol && a.rebalance == b.rebalance && a.drift == b.drift
                && a.feeBps == b.feeBps && a.holderPct == b.holderPct && a.firstBuy == b.firstBuy && a.review == b.review
        }
    }

    public static func url(base: URL, _ f: Params) -> URL {
        var q: [(String, String)] = []
        if !f.basket.isEmpty { q.append(("basket", f.basket.map { "\($0.symbol):\($0.bps)" }.joined(separator: ","))) }
        if let w = f.with, !w.isEmpty { q.append(("with", w)) }
        if let n = f.name, !n.isEmpty { q.append(("name", n)) }
        if let s = f.symbol, !s.isEmpty { q.append(("symbol", s)) }
        if let r = f.rebalance { q.append(("rebalance", r.rawValue)) }
        if f.rebalance == .autoDrift, let d = f.drift { q.append(("drift", String(d))) }
        if let fee = f.feeBps { q.append(("fee", String(fee))) }
        if let h = f.holderPct { q.append(("holders", String(h))) }
        if let b = f.firstBuy, !b.isEmpty { q.append(("firstBuy", b)) }
        if f.review { q.append(("review", "1")) }
        var s = base.absoluteString
        while s.hasSuffix("/") { s.removeLast() }
        s += "/create"
        if !q.isEmpty { s += "?" + q.map { formEncode($0.0) + "=" + formEncode($0.1) }.joined(separator: "&") }
        return URL(string: s)!
    }

    /// `application/x-www-form-urlencoded` as `URLSearchParams.toString()` writes it: letters, digits and `*-._` stay,
    /// a space becomes `+`, everything else is UTF-8 percent-encoded in upper case.
    static func formEncode(_ s: String) -> String {
        var out = ""
        for byte in s.utf8 {
            switch byte {
            case UInt8(ascii: "a")...UInt8(ascii: "z"), UInt8(ascii: "A")...UInt8(ascii: "Z"), UInt8(ascii: "0")...UInt8(ascii: "9"),
                 UInt8(ascii: "*"), UInt8(ascii: "-"), UInt8(ascii: "."), UInt8(ascii: "_"):
                out.append(Character(UnicodeScalar(byte)))
            case UInt8(ascii: " "):
                out.append("+")
            default:
                out += String(format: "%%%02X", byte)
            }
        }
        return out
    }

    /// JavaScript's `String(n)` for amounts with at most two decimals: 105 → "105", 150.5 → "150.5".
    static func jsNumber(_ n: Double) -> String {
        if n == n.rounded(), abs(n) < 1e15 { return String(Int64(n)) }
        var s = String(format: "%.2f", n)
        while s.hasSuffix("0") { s.removeLast() }
        if s.hasSuffix(".") { s.removeLast() }
        return s
    }
}

extension CreateDraft {
    /// The request for `IndexCreating`, components in the eligible list's order.
    public func request(eligible: [EligibleComponent]) -> CreateRequest {
        var symbols: [String: String] = [:]
        for c in eligible where contains(c.address) { symbols[c.address.lowercased()] = c.symbol }
        return CreateRequest(body: body(board: eligible.map(\.address)), symbols: symbols)
    }
}
