import Foundation

/// The "Mag 7, live market cap" preset (the web's src/lib/mag7.ts and `useMag7Weights`): each stock's Chainlink price
/// on Base × shares outstanding from its latest SEC filing, turned into weights by `CreateRules.toWeightsBps`.
/// Prices are read with `latestRoundData()` through inphinity.trade's `/api/rpc` (read methods only; DECISIONS §18, §46).
/// Update `stocks` together with src/lib/mag7.ts each quarter; a test checks the two match.
public enum Mag7 {
    public struct Stock: Sendable, Equatable {
        /// Coinbase B20 symbol on Base, as Bankr lists it.
        public let symbol: String
        public let company: String
        /// Chainlink feed on Base (8 decimals; the answer is the token price).
        public let feed: String
        public let shares: Double
    }

    public struct Row: Sendable, Equatable {
        public let stock: Stock
        public let price: Double
        /// Feed update time, Unix seconds.
        public let updatedAt: Int
        public var cap: Double { price * stock.shares }
        public let bps: Int
    }

    public static let stocks: [Stock] = [
        Stock(symbol: "AAPLc", company: "Apple", feed: "0x787f13dEa48Db0897CbCDD985de77809D837F988", shares: 14_532_182_000),
        Stock(symbol: "MSFTc", company: "Microsoft", feed: "0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c", shares: 7_426_194_552),
        Stock(symbol: "GOOGLc", company: "Alphabet", feed: "0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2", shares: 12_294_000_000),
        Stock(symbol: "AMZNc", company: "Amazon", feed: "0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295", shares: 10_813_138_306),
        Stock(symbol: "NVDAc", company: "NVIDIA", feed: "0x04689a41629776563E6822F76f2e57D148d28513", shares: 24_100_000_000),
        Stock(symbol: "METAc", company: "Meta", feed: "0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D", shares: 2_556_241_253),
        Stock(symbol: "TSLAc", company: "Tesla", feed: "0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4", shares: 3_952_757_946),
    ]

    public static let symbols = Set(stocks.map(\.symbol))
    /// Where the share counts come from, for the preset's note (the web's wording).
    public static let sourceNote = "shares outstanding from its latest SEC filing (Oct 2026; NVIDIA Aug 2026)"
    public static let feedDecimals = 8
    /// `latestRoundData()`.
    static let selector = "0xfeaf968c"

    /// Weights for prices in `stocks` order. Nil when a price is missing or not positive.
    public static func rows(prices: [(price: Double, updatedAt: Int)]) -> [Row]? {
        guard prices.count == stocks.count else { return nil }
        let caps = zip(stocks, prices).map { $0.shares * $1.price }
        guard let bps = CreateRules.toWeightsBps(caps) else { return nil }
        return stocks.indices.map { Row(stock: stocks[$0], price: prices[$0].price, updatedAt: prices[$0].updatedAt, bps: bps[$0]) }
    }

    // MARK: JSON-RPC

    struct RpcCall: Encodable {
        struct Tx: Encodable { let to: String; let data: String }
        let jsonrpc = "2.0"
        let id: Int
        let method = "eth_call"
        let params: [Param]
        enum Param: Encodable {
            case tx(Tx), tag(String)
            func encode(to encoder: Encoder) throws {
                var c = encoder.singleValueContainer()
                switch self {
                case .tx(let t): try c.encode(t)
                case .tag(let s): try c.encode(s)
                }
            }
        }
    }

    struct RpcAnswer: Decodable {
        struct Err: Decodable { let message: String }
        let id: Int
        let result: String?
        let error: Err?
    }

    /// The batch request body: one `latestRoundData()` call per stock, id = index in `stocks`.
    public static func rpcBody() throws -> Data {
        try JSONEncoder().encode(stocks.enumerated().map {
            RpcCall(id: $0.offset, params: [.tx(.init(to: $0.element.feed.lowercased(), data: selector)), .tag("latest")])
        })
    }

    /// Prices from the batch answer, in `stocks` order; throws when any call failed.
    public static func prices(fromRpc data: Data) throws -> [(price: Double, updatedAt: Int)] {
        let answers = try JSONDecoder().decode([RpcAnswer].self, from: data)
        return try stocks.indices.map { i in
            guard let a = answers.first(where: { $0.id == i }), let hex = a.result,
                  let round = decodeRound(hex) else {
                throw APIError.decoding("No price for \(stocks[i].symbol)")
            }
            return round
        }
    }

    /// `(roundId, answer, startedAt, updatedAt, answeredInRound)` → answer / 1e8 and updatedAt. Nil for a negative or
    /// zero answer or a malformed result.
    static func decodeRound(_ hex: String) -> (price: Double, updatedAt: Int)? {
        let h = hex.hasPrefix("0x") ? String(hex.dropFirst(2)) : hex
        guard h.count >= 64 * 5 else { return nil }
        func word(_ i: Int) -> Substring {
            let start = h.index(h.startIndex, offsetBy: i * 64)
            return h[start..<h.index(start, offsetBy: 64)]
        }
        let answer = word(1), updated = word(3)
        // A negative int256 starts with f; prices this large never need more than the low 16 bytes.
        guard answer.prefix(32).allSatisfy({ $0 == "0" }), updated.prefix(48).allSatisfy({ $0 == "0" }),
              let low = UInt64(answer.suffix(16), radix: 16), answer.dropLast(16).dropFirst(32).allSatisfy({ $0 == "0" }),
              let at = UInt64(updated.suffix(16), radix: 16), low > 0 else { return nil }
        return (Double(low) / pow(10, Double(feedDecimals)), Int(at))
    }

    /// Reads the seven feeds through `api`'s host (`/api/rpc`) and returns the preset's rows.
    public static func load(api: InphinityAPI) async throws -> [Row] {
        let data = try await api.rpc(try rpcBody())
        guard let rows = rows(prices: try prices(fromRpc: data)) else { throw APIError.decoding("Mag 7 prices") }
        return rows
    }
}

extension InphinityAPI {
    /// A JSON-RPC read through inphinity.trade's `/api/rpc` (read methods only, rate limited per IP).
    public func rpc(_ body: Data) async throws -> Data {
        let (data, code) = try await transport.post(base.appendingPathComponent("api/rpc"), json: body)
        guard (200..<300).contains(code) else { throw APIError.status(code, message: nil) }
        return data
    }
}
