import Foundation
import Observation
import InphinityKit
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The Create tab's state: the draft (`CreateDraft`, all rules in InphinityKit) plus what Bankr and inphinity.trade
/// say about it: the eligible stocks, the create config, the ticker check, the quote, the Mag 7 prices and the
/// visitor's location. Reads only; nothing here signs (DECISIONS §46).
@MainActor
@Observable
final class CreateModel {
    var draft = CreateDraft()

    /// Stocks Bankr allows in indexes, in Bankr's order (the board order the web keeps the basket in).
    private(set) var eligible: [EligibleComponent] = []
    private(set) var config: CreateConfig?
    private(set) var loadError: String?
    private(set) var isLoading = false

    private(set) var mag7: [Mag7.Row]?
    private(set) var mag7Error: String?

    /// Bankr's answer for `checkedTicker`; nil while unknown.
    private(set) var tickerFree: Bool?
    private(set) var checkedTicker = ""
    private(set) var isCheckingTicker = false

    private(set) var quote: QuoteCreate?
    private(set) var quoteError: String?
    private(set) var isQuoting = false
    /// The request and account the quote answers, so a stale quote is never shown as current.
    private(set) var quotedKey: QuoteKey?

    /// nil while asking inphinity.trade; `.unknown` when it couldn't tell.
    private(set) var location: Geo.Location?

    let bankr: BankrAPI
    let api: InphinityAPI

    init(bankr: BankrAPI = BankrAPI(), api: InphinityAPI = InphinityAPI()) {
        self.bankr = bankr
        self.api = api
    }

    var board: [String] { eligible.map(\.address) }
    /// Picked stocks in board order.
    var picked: [EligibleComponent] { eligible.filter { draft.contains($0.address) } }
    var feeBounds: CreateConfig.Bound { config?.bounds.feeBps ?? CreateConfig.fallbackFeeBounds }
    var seedFloorUsd: Double { config?.stockSeedFloorUsd ?? 100 }
    var creationPaused: Bool { config.map { !$0.isOpen } ?? false }

    /// The ticker answer applies only to the ticker as typed now.
    var tickerFreeNow: Bool? { checkedTicker == draft.cleanSymbol ? tickerFree : nil }
    var basketProblem: String? { draft.basketProblem }
    var nameProblem: String? { draft.nameProblem(tickerFree: tickerFreeNow) }
    var firstBuyProblem: String? {
        if !Units.isPositive(draft.firstBuyRaw) { return "Enter the first buy in USDC." }
        if draft.firstBuyUsd < seedFloorUsd { return "The first buy must be at least \(Fmt.usd(seedFloorUsd))." }
        return nil
    }

    var body: CreateBody { draft.body(board: board) }
    var request: CreateRequest { draft.request(eligible: eligible) }

    // MARK: Loading

    func loadIfNeeded() async {
        guard eligible.isEmpty, !isLoading else { return }
        await load()
    }

    func load() async {
        isLoading = true
        defer { isLoading = false }
        let bankr = self.bankr
        async let comps = settle { try await bankr.stockComponents() }
        async let conf = settle { try await bankr.createConfig() }
        let (c, f) = await (comps, conf)
        switch c {
        case .success(let list): eligible = list.filter(\.eligible); loadError = nil
        case .failure(let e): loadError = "Could not load the stocks Bankr allows: \(e.localizedDescription)"
        }
        if case .success(let cfg) = f {
            config = cfg
            if draft.picks.isEmpty, let d = cfg.defaults["stocks"] { draft.feeBps = d.feeBps; draft.holderPct = d.holderShareBps / 100 }
        }
        await loadMag7()
    }

    func loadMag7() async {
        do {
            mag7 = try await Mag7.load(api: api)
            mag7Error = nil
        } catch {
            mag7Error = error.localizedDescription
        }
    }

    // MARK: Ticker (debounced 400 ms, as the web)

    func checkTicker() async {
        let sym = draft.cleanSymbol
        guard CreateRules.isTicker(sym) else { tickerFree = nil; checkedTicker = ""; return }
        try? await Task.sleep(for: .milliseconds(400))
        guard !Task.isCancelled, sym == draft.cleanSymbol else { return }
        isCheckingTicker = true
        defer { isCheckingTicker = false }
        do {
            let free = try await bankr.tickerAvailable(sym)
            guard sym == draft.cleanSymbol else { return }
            tickerFree = free
            checkedTicker = sym
        } catch {
            // Unknown is not "taken": the web lets the user go on, and quote-create checks again.
            tickerFree = nil
            checkedTicker = ""
        }
    }

    // MARK: Quote (debounced 600 ms, only for a valid form)

    struct QuoteKey: Hashable { let account: String; let body: CreateBody }

    func quoteKey(account: String?) -> QuoteKey? {
        guard let account, basketProblem == nil, nameProblem == nil, Units.isPositive(draft.firstBuyRaw) else { return nil }
        return QuoteKey(account: account, body: body)
    }

    func refreshQuote(_ key: QuoteKey?) async {
        guard let key else { quote = nil; quoteError = nil; quotedKey = nil; return }
        if key == quotedKey { return }
        try? await Task.sleep(for: .milliseconds(600))
        guard !Task.isCancelled else { return }
        isQuoting = true
        defer { isQuoting = false }
        do {
            let q = try await bankr.quoteCreate(account: key.account, body: key.body)
            guard !Task.isCancelled else { return }
            quote = q
            quoteError = nil
            quotedKey = key
        } catch {
            guard !Task.isCancelled else { return }
            quote = nil
            quotedKey = nil
            quoteError = error.localizedDescription
        }
    }

    /// The quote for exactly this account and form, or nil.
    func currentQuote(account: String?) -> QuoteCreate? {
        guard let k = quoteKey(account: account), k == quotedKey else { return nil }
        return quote
    }

    // MARK: Location

    /// Asks inphinity.trade for one page (HEAD) and reads the `inphinity_geo` cookie its middleware sets from Vercel's
    /// IP geolocation, the same signal the web uses. Unknown on any failure (the attestation is still asked).
    func loadLocation() async {
        guard location == nil else { return }
        var req = URLRequest(url: Inphinity.apiBase.appendingPathComponent("create"))
        req.httpMethod = "HEAD"
        req.timeoutInterval = 10
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        let session = URLSession(configuration: config)
        do {
            let (_, response) = try await session.data(for: req)
            let header = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Set-Cookie")
            location = Geo.fromSetCookie(header)
        } catch {
            location = .unknown
        }
    }
}

/// A non-throwing wrapper so `async let` never holds a throwing child (the Swift 6.0 runtime issue in DECISIONS §45).
func settle<T: Sendable>(_ work: @Sendable () async throws -> T) async -> Result<T, Error> {
    do { return .success(try await work()) } catch { return .failure(error) }
}
