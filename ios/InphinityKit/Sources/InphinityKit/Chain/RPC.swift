import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// A JSON value for JSON-RPC params and results.
public indirect enum JSON: Codable, Equatable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSON])
    case object([String: JSON])

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSON].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSON].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let n): try c.encode(n)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    public var string: String? { if case .string(let s) = self { s } else { nil } }
    public subscript(key: String) -> JSON? { if case .object(let o) = self { o[key] } else { nil } }
    public var array: [JSON]? { if case .array(let a) = self { a } else { nil } }
}

public enum RPCError: Error, Equatable, LocalizedError, Sendable {
    /// The node answered with a JSON-RPC error; `data` is revert data when the call reverted.
    case node(code: Int, message: String, data: Data?)
    case http(Int)
    case malformed(String)
    case timeout(String)

    public var revertData: Data? { if case .node(_, _, let d) = self { d } else { nil } }

    public var errorDescription: String? {
        switch self {
        case .node(_, let m, _): m
        case .http(let c): "The Base RPC answered \(c)"
        case .malformed(let m): "Unexpected answer from the Base RPC: \(m)"
        case .timeout(let m): m
        }
    }
}

/// A transaction log: who emitted it, its topics and data.
public struct Log: Equatable, Sendable {
    public let address: String
    public let topics: [Data]
    public let data: Data
}

public struct Receipt: Equatable, Sendable {
    public let transactionHash: String
    public let status: Bool
    public let blockNumber: BigUInt
    public let logs: [Log]
}

/// `address → (slot → value)` storage overrides for eth_call (tests and the live simulation only; the app never
/// overrides state for a real trade).
public typealias StateOverride = [String: [String: String]]

/// Read-only Base JSON-RPC: what the app needs to simulate, estimate and confirm transactions. The app points it at
/// inphinity.trade's `/api/rpc` (the web's read-method allowlist; sending is never possible through it).
public protocol EthReading: Sendable {
    func call(from: String?, to: String, data: Data, value: BigUInt, stateOverride: StateOverride?) async throws -> Data
    func estimateGas(from: String, to: String, data: Data, value: BigUInt) async throws -> BigUInt
    func receipt(_ hash: String) async throws -> Receipt?
    func chainId() async throws -> Int
}

public extension EthReading {
    func call(to: String, data: Data, from: String? = nil) async throws -> Data {
        try await call(from: from, to: to, data: data, value: BigUInt(), stateOverride: nil)
    }

    /// Calls a view function and decodes its outputs.
    func read(_ fn: ABIFunction, at to: String, _ args: [ABIValue], from: String? = nil) async throws -> [ABIValue] {
        try fn.decodeOutput(try await call(to: to, data: try fn.encode(args), from: from))
    }
}

public struct RPCClient: EthReading {
    /// inphinity.trade's read-only proxy (DECISIONS §18): no Origin header from a native app, which it allows.
    public static let inphinity = URL(string: "https://www.inphinity.trade/api/rpc")!
    /// The public Base RPC, the fallback.
    public static let publicBase = URL(string: "https://mainnet.base.org")!

    public let url: URL
    let transport: HTTPTransport

    public init(url: URL = RPCClient.inphinity, transport: HTTPTransport = URLSessionTransport()) {
        self.url = url
        self.transport = transport
    }

    public func request(_ method: String, _ params: [JSON]) async throws -> JSON {
        let body = try JSONEncoder().encode(JSON.object([
            "jsonrpc": .string("2.0"), "id": .number(1), "method": .string(method), "params": .array(params),
        ]))
        let (data, code) = try await transport.post(url, body: body)
        guard (200..<300).contains(code) else { throw RPCError.http(code) }
        guard let reply = try? JSONDecoder().decode(JSON.self, from: data) else { throw RPCError.malformed("not JSON") }
        if let err = reply["error"] {
            let code: Int = { if case .number(let n) = err["code"] { Int(n) } else { 0 } }()
            let message = err["message"]?.string ?? "RPC error"
            // Revert data arrives as `data` (a hex string), or nested as `data.data` on some nodes.
            let hex = err["data"]?.string ?? err["data"]?["data"]?.string
            throw RPCError.node(code: code, message: message, data: hex.flatMap(Hex.decode))
        }
        guard let result = reply["result"] else { throw RPCError.malformed("no result") }
        return result
    }

    static func txObject(from: String?, to: String, data: Data, value: BigUInt) -> JSON {
        var o: [String: JSON] = ["to": .string(to), "data": .string(Hex.encode(data))]
        if let from { o["from"] = .string(from) }
        if !value.isZero { o["value"] = .string(value.hexQuantity) }
        return .object(o)
    }

    public func call(from: String?, to: String, data: Data, value: BigUInt, stateOverride: StateOverride?) async throws -> Data {
        var params: [JSON] = [Self.txObject(from: from, to: to, data: data, value: value), .string("latest")]
        if let stateOverride {
            params.append(.object(stateOverride.mapValues { slots in
                .object(["stateDiff": .object(slots.mapValues { .string($0) })])
            }))
        }
        guard let hex = try await request("eth_call", params).string, let out = Hex.decode(hex) else {
            throw RPCError.malformed("eth_call")
        }
        return out
    }

    public func estimateGas(from: String, to: String, data: Data, value: BigUInt) async throws -> BigUInt {
        guard let hex = try await request("eth_estimateGas", [Self.txObject(from: from, to: to, data: data, value: value)]).string,
              let gas = BigUInt(hex: hex) else { throw RPCError.malformed("eth_estimateGas") }
        return gas
    }

    public func receipt(_ hash: String) async throws -> Receipt? {
        let r = try await request("eth_getTransactionReceipt", [.string(hash)])
        if r == .null { return nil }
        return try Self.parseReceipt(r)
    }

    public func chainId() async throws -> Int {
        guard let hex = try await request("eth_chainId", []).string, let n = BigUInt(hex: hex)?.uint64 else {
            throw RPCError.malformed("eth_chainId")
        }
        return Int(n)
    }

    static func parseReceipt(_ r: JSON) throws -> Receipt {
        guard let hash = r["transactionHash"]?.string, let status = r["status"]?.string,
              let block = r["blockNumber"]?.string.flatMap({ BigUInt(hex: $0) }) else { throw RPCError.malformed("receipt") }
        let logs: [Log] = (r["logs"]?.array ?? []).compactMap { l in
            guard let a = l["address"]?.string, let d = l["data"]?.string.flatMap(Hex.decode) else { return nil }
            return Log(address: a.lowercased(), topics: (l["topics"]?.array ?? []).compactMap { $0.string.flatMap(Hex.decode) }, data: d)
        }
        return Receipt(transactionHash: hash, status: BigUInt(hex: status) == 1, blockNumber: block, logs: logs)
    }
}

extension HTTPTransport {
    /// Transports that only read (test fakes) don't post.
    public func post(_ url: URL, body: Data) async throws -> (Data, Int) {
        throw APIError.transport("POST is not supported by this transport")
    }
}

extension URLSessionTransport {
    public func post(_ url: URL, body: Data) async throws -> (Data, Int) {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue("application/json", forHTTPHeaderField: "accept")
        request.timeoutInterval = 30
        return try await withCheckedThrowingContinuation { continuation in
            let task = session.dataTask(with: request) { data, response, error in
                if let error {
                    continuation.resume(throwing: APIError.transport(error.localizedDescription))
                    return
                }
                continuation.resume(returning: (data ?? Data(), (response as? HTTPURLResponse)?.statusCode ?? 0))
            }
            task.resume()
        }
    }
}
