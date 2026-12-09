import Foundation

/// Solidity ABI types the app encodes and decodes (the subset Bankr, Uniswap, Permit2 and ERC-20 calls use).
public indirect enum ABIType: Equatable, Sendable {
    case address
    case uint(Int)
    case int(Int)
    case bool
    case bytes
    case string
    case fixedBytes(Int)
    case array(ABIType)
    case tuple([ABIType])

    /// The canonical name used in signatures: `uint256`, `(address,uint24)[]`.
    public var canonical: String {
        switch self {
        case .address: "address"
        case .uint(let b): "uint\(b)"
        case .int(let b): "int\(b)"
        case .bool: "bool"
        case .bytes: "bytes"
        case .string: "string"
        case .fixedBytes(let n): "bytes\(n)"
        case .array(let t): t.canonical + "[]"
        case .tuple(let ts): "(" + ts.map(\.canonical).joined(separator: ",") + ")"
        }
    }

    public var isDynamic: Bool {
        switch self {
        case .bytes, .string, .array: true
        case .tuple(let ts): ts.contains(where: \.isDynamic)
        default: false
        }
    }

    /// Bytes the type takes in the head of its enclosing tuple.
    var headSize: Int {
        if isDynamic { return 32 }
        if case .tuple(let ts) = self { return ts.reduce(0) { $0 + $1.headSize } }
        return 32
    }
}

/// A value to encode, or a decoded one. Addresses are lowercase `0x…` strings; `int` covers the small signed types
/// used here (int24 tick spacing).
public indirect enum ABIValue: Equatable, Sendable {
    case address(String)
    case uint(BigUInt)
    case int(Int64)
    case bool(Bool)
    case bytes(Data)
    case string(String)
    case fixedBytes(Data)
    case array([ABIValue])
    case tuple([ABIValue])

    public static func uint(_ v: UInt64) -> ABIValue { .uint(BigUInt(v)) }

    // Accessors for decoded values; nil when the case differs.
    public var address: String? { if case .address(let a) = self { a } else { nil } }
    public var uint: BigUInt? { if case .uint(let v) = self { v } else { nil } }
    public var int: Int64? { if case .int(let v) = self { v } else { nil } }
    public var bool: Bool? { if case .bool(let v) = self { v } else { nil } }
    public var bytes: Data? { if case .bytes(let v) = self { v } else if case .fixedBytes(let v) = self { v } else { nil } }
    public var string: String? { if case .string(let v) = self { v } else { nil } }
    public var array: [ABIValue]? { if case .array(let v) = self { v } else { nil } }
    public var tuple: [ABIValue]? { if case .tuple(let v) = self { v } else { nil } }
}

public enum ABIError: Error, Equatable {
    case typeMismatch(String)
    case outOfRange(String)
    case badData(String)
}

/// A contract function: its selector and how its inputs and outputs are laid out.
public struct ABIFunction: Sendable, Equatable {
    public let name: String
    public let inputs: [ABIType]
    public let outputs: [ABIType]

    public init(_ name: String, _ inputs: [ABIType], returns outputs: [ABIType] = []) {
        self.name = name
        self.inputs = inputs
        self.outputs = outputs
    }

    public var signature: String { name + "(" + inputs.map(\.canonical).joined(separator: ",") + ")" }
    public var selector: Data { Keccak.hash256(signature).prefix(4) }

    /// Calldata: selector + ABI-encoded arguments.
    public func encode(_ args: [ABIValue]) throws -> Data {
        selector + (try ABI.encode(args, as: inputs))
    }

    /// Arguments of calldata for this function. Nil when the selector differs or the data is malformed.
    public func decodeInput(_ data: Data) -> [ABIValue]? {
        guard data.count >= 4, Data(data.prefix(4)) == selector else { return nil }
        return try? ABI.decode(Data(data.dropFirst(4)), as: inputs)
    }

    /// Like `decodeInput`, but only when re-encoding the arguments gives back exactly `data`: no trailing bytes, no
    /// odd padding or offsets (viem's decode + encode check in src/lib/create-check.ts `decodeExact`).
    public func decodeExact(_ data: Data) -> [ABIValue]? {
        guard let args = decodeInput(data), let again = try? encode(args), again == data else { return nil }
        return args
    }

    public func decodeOutput(_ data: Data) throws -> [ABIValue] {
        try ABI.decode(data, as: outputs)
    }
}

/// A custom error: its selector and arguments.
public struct ABIErrorType: Sendable {
    public let name: String
    public let inputs: [ABIType]
    public init(_ name: String, _ inputs: [ABIType] = []) { self.name = name; self.inputs = inputs }
    public var selector: Data { Keccak.hash256(name + "(" + inputs.map(\.canonical).joined(separator: ",") + ")").prefix(4) }
}

/// Standard ABI encoding and strict decoding.
public enum ABI {
    public static func encode(_ values: [ABIValue], as types: [ABIType]) throws -> Data {
        guard values.count == types.count else { throw ABIError.typeMismatch("\(values.count) values for \(types.count) types") }
        return try encodeTuple(Array(zip(values, types)))
    }

    private static func encodeTuple(_ items: [(ABIValue, ABIType)]) throws -> Data {
        let headLength = items.reduce(0) { $0 + $1.1.headSize }
        var head = Data()
        var tail = Data()
        for (v, t) in items {
            if t.isDynamic {
                head += BigUInt(UInt64(headLength + tail.count)).word!
                tail += try encodeOne(v, t)
            } else {
                head += try encodeOne(v, t)
            }
        }
        return head + tail
    }

    private static func encodeOne(_ v: ABIValue, _ t: ABIType) throws -> Data {
        switch (t, v) {
        case (.address, .address(let a)):
            guard let b = Hex.decode(a), b.count == 20 else { throw ABIError.typeMismatch("bad address \(a)") }
            return Data(repeating: 0, count: 12) + b
        case (.uint(let bits), .uint(let n)):
            guard n.bitWidth <= bits, let w = n.word else { throw ABIError.outOfRange("\(n) does not fit uint\(bits)") }
            return w
        case (.int(let bits), .int(let n)):
            let limit = Int64(1) << Int64(min(bits, 63) - 1)
            guard bits >= 64 || (n >= -limit && n < limit) else { throw ABIError.outOfRange("\(n) does not fit int\(bits)") }
            let fill: UInt8 = n < 0 ? 0xff : 0
            var b = Data(repeating: fill, count: 24)
            let u = UInt64(bitPattern: n)
            for i in (0..<8).reversed() { b.append(UInt8((u >> (UInt64(i) * 8)) & 0xff)) }
            return b
        case (.bool, .bool(let b)):
            return BigUInt(b ? 1 : 0).word!
        case (.fixedBytes(let n), .fixedBytes(let d)):
            guard d.count == n else { throw ABIError.typeMismatch("bytes\(n) with \(d.count) bytes") }
            return d + Data(repeating: 0, count: 32 - n)
        case (.bytes, .bytes(let d)):
            return padded(d)
        case (.string, .string(let s)):
            return padded(Data(s.utf8))
        case (.array(let inner), .array(let vs)):
            return BigUInt(UInt64(vs.count)).word! + (try encodeTuple(vs.map { ($0, inner) }))
        case (.tuple(let ts), .tuple(let vs)):
            guard ts.count == vs.count else { throw ABIError.typeMismatch("tuple of \(ts.count) with \(vs.count) values") }
            return try encodeTuple(Array(zip(vs, ts)))
        default:
            throw ABIError.typeMismatch("\(v) is not a \(t.canonical)")
        }
    }

    private static func padded(_ d: Data) -> Data {
        let pad = (32 - d.count % 32) % 32
        return BigUInt(UInt64(d.count)).word! + d + Data(repeating: 0, count: pad)
    }

    // MARK: Decoding

    public static func decode(_ data: Data, as types: [ABIType]) throws -> [ABIValue] {
        try decodeTuple(types, [UInt8](data), at: 0)
    }

    private static func decodeTuple(_ types: [ABIType], _ d: [UInt8], at base: Int) throws -> [ABIValue] {
        var out: [ABIValue] = []
        var cursor = base
        for t in types {
            if t.isDynamic {
                let offset = try readInt(d, cursor)
                guard offset <= d.count, base + offset <= d.count else { throw ABIError.badData("offset out of range") }
                out.append(try decodeOne(t, d, at: base + offset))
                cursor += 32
            } else {
                out.append(try decodeOne(t, d, at: cursor))
                cursor += t.headSize
            }
        }
        return out
    }

    private static func word(_ d: [UInt8], _ at: Int) throws -> [UInt8] {
        guard at >= 0, at + 32 <= d.count else { throw ABIError.badData("data too short") }
        return Array(d[at..<(at + 32)])
    }

    /// A word that must hold a small length or offset.
    private static func readInt(_ d: [UInt8], _ at: Int) throws -> Int {
        let w = try word(d, at)
        guard w[0..<24].allSatisfy({ $0 == 0 }) else { throw ABIError.badData("length too large") }
        var n = 0
        for b in w[24..<32] { n = (n << 8) | Int(b) }
        guard n >= 0, n < 1 << 32 else { throw ABIError.badData("length too large") }
        return n
    }

    private static func decodeOne(_ t: ABIType, _ d: [UInt8], at: Int) throws -> ABIValue {
        switch t {
        case .address:
            let w = try word(d, at)
            guard w[0..<12].allSatisfy({ $0 == 0 }) else { throw ABIError.badData("dirty address") }
            return .address(Hex.encode(Data(w[12..<32])))
        case .uint(let bits):
            let v = BigUInt(bigEndian: Data(try word(d, at)))
            guard v.bitWidth <= bits else { throw ABIError.outOfRange("value wider than uint\(bits)") }
            return .uint(v)
        case .int(let bits):
            let w = try word(d, at)
            let negative = w[0] & 0x80 != 0
            guard w[0..<24].allSatisfy({ $0 == (negative ? 0xff : 0) }) else { throw ABIError.outOfRange("int too wide") }
            var u: UInt64 = 0
            for b in w[24..<32] { u = (u << 8) | UInt64(b) }
            let n = Int64(bitPattern: u)
            let limit = Int64(1) << Int64(min(bits, 63) - 1)
            guard bits >= 64 || (n >= -limit && n < limit) else { throw ABIError.outOfRange("value wider than int\(bits)") }
            return .int(n)
        case .bool:
            let v = BigUInt(bigEndian: Data(try word(d, at)))
            guard v <= 1 else { throw ABIError.badData("bool not 0 or 1") }
            return .bool(v == 1)
        case .fixedBytes(let n):
            return .fixedBytes(Data(try word(d, at)[0..<n]))
        case .bytes, .string:
            let len = try readInt(d, at)
            guard at + 32 + len <= d.count else { throw ABIError.badData("bytes past the end") }
            let raw = Data(d[(at + 32)..<(at + 32 + len)])
            if case .string = t {
                guard let s = String(data: raw, encoding: .utf8) else { throw ABIError.badData("string not UTF-8") }
                return .string(s)
            }
            return .bytes(raw)
        case .array(let inner):
            let count = try readInt(d, at)
            guard count <= d.count / 32 else { throw ABIError.badData("array too long") }
            return .array(try decodeTuple(Array(repeating: inner, count: count), d, at: at + 32))
        case .tuple(let ts):
            return .tuple(try decodeTuple(ts, d, at: at))
        }
    }
}
