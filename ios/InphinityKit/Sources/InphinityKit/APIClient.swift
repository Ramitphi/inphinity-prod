import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Where the app reads from and links to. The API is inphinity.trade's own routes (CDN-cached, the same answers the web
/// app gets). The exceptions are the Create tab's free reads from Bankr's public API (`BankrAPI`) and the Mag 7 feed reads
/// through `/api/rpc` (DECISIONS §46).
public enum Inphinity {
    /// The host that serves the app and its API (inphinity.trade redirects here with a 308).
    public static let apiBase = URL(string: "https://www.inphinity.trade")!
    /// The name used in copy and links.
    public static let site = URL(string: "https://inphinity.trade")!

    /// The web app's page for an index, where trading, creating and redeeming happen.
    public static func indexPage(_ address: String) -> URL {
        site.appendingPathComponent("index").appendingPathComponent(address.lowercased())
    }
    public static let disclosures = site.appendingPathComponent("disclosures")
    public static let feedPage = site.appendingPathComponent("feed")
    public static let portfolioPage = site.appendingPathComponent("portfolio")
    public static let createPage = site.appendingPathComponent("create")
    public static func explorerAddress(_ address: String) -> URL {
        URL(string: "https://basescan.org/address/\(address)")!
    }
}

public enum APIError: Error, Equatable, LocalizedError, Sendable {
    /// The route answered with a non-2xx status; `message` is its `error` field when it had one.
    case status(Int, message: String?)
    case decoding(String)
    case invalidAddress
    case transport(String)

    public var errorDescription: String? {
        switch self {
        case .status(404, let m): m ?? "Not found"
        case .status(429, _): "Too many requests. Try again in a minute."
        case .status(let code, let m): m ?? "The server answered \(code)"
        case .decoding: "Unexpected answer from inphinity.trade"
        case .invalidAddress: "That isn't a 0x address"
        case .transport(let m): m
        }
    }
}

/// How bytes are fetched; tests pass a fake, the app uses URLSession.
public protocol HTTPTransport: Sendable {
    func get(_ url: URL) async throws -> (Data, Int)
    /// A JSON POST (Bankr's quote-create, `/api/rpc` reads). Transports that only read can leave the default.
    func post(_ url: URL, json: Data) async throws -> (Data, Int)
}

extension HTTPTransport {
    public func post(_ url: URL, json: Data) async throws -> (Data, Int) {
        throw APIError.transport("This transport can't POST")
    }
}

public struct URLSessionTransport: HTTPTransport {
    let session: URLSession
    public init(session: URLSession = .shared) { self.session = session }

    public func get(_ url: URL) async throws -> (Data, Int) {
        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "accept")
        request.timeoutInterval = 20
        return try await send(request)
    }

    public func post(_ url: URL, json: Data) async throws -> (Data, Int) {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "accept")
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = json
        request.timeoutInterval = 20
        return try await send(request)
    }

    func send(_ request: URLRequest) async throws -> (Data, Int) {
        // A continuation over dataTask works on every platform (async `data(for:)` is missing on older Linux Foundation).
        return try await withCheckedThrowingContinuation { continuation in
            let task = session.dataTask(with: request) { data, response, error in
                if let error {
                    continuation.resume(throwing: APIError.transport(error.localizedDescription))
                    return
                }
                let code = (response as? HTTPURLResponse)?.statusCode ?? 0
                continuation.resume(returning: (data ?? Data(), code))
            }
            task.resume()
        }
    }
}

/// Typed reads of the public routes. Stateless and Sendable, so views and widget timelines can share one.
public struct InphinityAPI: Sendable {
    public let base: URL
    let transport: HTTPTransport

    public init(base: URL = Inphinity.apiBase, transport: HTTPTransport = URLSessionTransport()) {
        self.base = base
        self.transport = transport
    }

    public func indexes() async throws -> [IndexSummary] {
        try await get("api/indexes", as: IndexList.self).items
    }

    public func indexDetail(_ address: String) async throws -> IndexDetail {
        guard let a = Address.normalized(address) else { throw APIError.invalidAddress }
        return try await get("api/index-detail", query: ["address": a], as: IndexDetail.self)
    }

    public func navHistory(_ address: String, range: NavRange) async throws -> [NavPoint] {
        guard let a = Address.normalized(address) else { throw APIError.invalidAddress }
        return try await get("api/nav-history", query: ["address": a, "range": range.rawValue], as: NavHistory.self).points
    }

    /// 24h NAV change by lowercase address. Sent lowercase and sorted, as the web does, so everyone shares one CDN entry.
    public func navChange(_ addresses: [String]) async throws -> [String: Double] {
        let list = NavChangeQuery.list(addresses)
        if list.isEmpty { return [:] }
        return try await get("api/nav-change", query: ["addresses": list.joined(separator: ",")], as: NavChange.self).change
    }

    public func feed() async throws -> FeedResponse {
        try await get("api/feed", as: FeedResponse.self)
    }

    public func pnl(wallet: String) async throws -> PnlResponse {
        guard let w = Address.normalized(wallet) else { throw APIError.invalidAddress }
        return try await get("api/pnl", query: ["wallet": w], as: PnlResponse.self)
    }

    public func stats() async throws -> Stats {
        try await get("api/stats", as: Stats.self)
    }

    // MARK: -

    func url(_ path: String, query: [String: String] = [:]) -> URL {
        var c = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty {
            c.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        }
        return c.url!
    }

    func get<T: Decodable>(_ path: String, query: [String: String] = [:], as type: T.Type) async throws -> T {
        let (data, code) = try await transport.get(url(path, query: query))
        guard (200..<300).contains(code) else {
            let message = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.error
            throw APIError.status(code, message: message)
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw APIError.decoding(String(describing: error))
        }
    }

    struct ErrorBody: Decodable { let error: String }
}

/// The `/api/nav-change` address list: unique, valid, lowercase, sorted, at most 40 (the route's limit).
public enum NavChangeQuery {
    public static let maxAddresses = 40
    public static func list(_ addresses: [String]) -> [String] {
        Array(Set(addresses.compactMap(Address.normalized))).sorted().prefix(maxAddresses).map { $0 }
    }
}
