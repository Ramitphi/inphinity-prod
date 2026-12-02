import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The free reads the Create tab needs from Bankr's public API (the web's `bankrApi` in src/lib/bankr.ts): the stocks
/// allowed in indexes, the create config, ticker availability and quote-create. Read-only: nothing here builds or signs a
/// transaction (build-create belongs to the wallet work, DECISIONS §46). Bankr rate-limits per IP; the app calls these
/// only on the Create tab, debounced, as the web does.
public struct BankrAPI: Sendable {
    public static let defaultBase = URL(string: "https://api.bankr.bot")!
    public static let chain = "base"

    public let base: URL
    let transport: HTTPTransport

    public init(base: URL = BankrAPI.defaultBase, transport: HTTPTransport = URLSessionTransport()) {
        self.base = base
        self.transport = transport
    }

    /// Tokenized stocks Bankr lists for new indexes, eligible or not (filter on `eligible`).
    public func stockComponents() async throws -> [EligibleComponent] {
        try await get("indexes/components", query: ["chain": Self.chain, "kind": "stocks"], as: ComponentList.self).components
    }

    public func createConfig() async throws -> CreateConfig {
        try await get("indexes/create-config", query: ["chain": Self.chain], as: CreateConfig.self)
    }

    /// Whether a ticker is free on Bankr. Send a cleaned ticker (`CreateRules.cleanTicker`).
    public func tickerAvailable(_ ticker: String) async throws -> Bool {
        try await get("indexes/ticker", query: ["chain": Self.chain, "ticker": ticker], as: TickerAnswer.self).available
    }

    /// Free check: index tokens the first buy would mint for `account`, the fee split, and `blockers` that must be empty
    /// before build-create. A watched (read-only) address works; its balance decides INSUFFICIENT_BALANCE.
    public func quoteCreate(account: String, body: CreateBody) async throws -> QuoteCreate {
        let json = try JSONEncoder().encode(AccountCreateBody(chain: Self.chain, account: account, body: body))
        let (data, code) = try await transport.post(base.appendingPathComponent("indexes/quote-create"), json: json)
        return try decode(data, code: code, as: QuoteCreate.self)
    }

    // MARK: -

    struct TickerAnswer: Decodable { let available: Bool }

    /// Bankr's error body: `{ error | message, details: [{ message }] }`, as the web's `call` reads it.
    struct ErrorBody: Decodable {
        struct Detail: Decodable { let message: String? }
        let error: String?
        let message: String?
        let details: [Detail]?
        var text: String? {
            let detail = details?.compactMap(\.message).joined(separator: "; ")
            let parts = [error ?? message, detail].compactMap { $0 }.filter { !$0.isEmpty }
            return parts.isEmpty ? nil : parts.joined(separator: " ")
        }
    }

    func url(_ path: String, query: [String: String]) -> URL {
        var c = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        c.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        return c.url!
    }

    func get<T: Decodable>(_ path: String, query: [String: String], as type: T.Type) async throws -> T {
        let (data, code) = try await transport.get(url(path, query: query))
        return try decode(data, code: code, as: type)
    }

    func decode<T: Decodable>(_ data: Data, code: Int, as type: T.Type) throws -> T {
        guard (200..<300).contains(code) else {
            let text = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.text
            throw APIError.status(code, message: text.map { "Bankr: \($0)" })
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw APIError.decoding(String(describing: error))
        }
    }
}
