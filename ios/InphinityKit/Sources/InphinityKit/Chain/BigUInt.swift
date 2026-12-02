import Foundation

/// An unsigned integer of any size, enough for EVM words (amounts, gas, allowances). Small on purpose: the app needs
/// +, −, ×, division by a small number, comparison, and decimal / hex / 32-byte forms. No dependency, so InphinityKit
/// stays a plain package that builds and tests on Linux. Limbs are 32-bit, least significant first, with no
/// trailing zero limbs (zero is `[]`).
public struct BigUInt: Sendable, Hashable, Comparable, CustomStringConvertible, ExpressibleByIntegerLiteral {
    public private(set) var limbs: [UInt32]

    public init() { limbs = [] }

    public init(_ value: UInt64) {
        limbs = [UInt32(truncatingIfNeeded: value), UInt32(truncatingIfNeeded: value >> 32)]
        normalize()
    }

    public init(_ value: Int) {
        precondition(value >= 0, "BigUInt from a negative Int")
        self.init(UInt64(value))
    }

    public init(integerLiteral value: UInt64) { self.init(value) }

    init(limbs: [UInt32]) {
        self.limbs = limbs
        normalize()
    }

    /// Parses a base-10 string of digits only ("1500000"). Nil for anything else, including an empty string.
    public init?(_ decimal: String) {
        guard !decimal.isEmpty, decimal.utf8.allSatisfy({ $0 >= 48 && $0 <= 57 }) else { return nil }
        var v = BigUInt()
        for c in decimal.utf8 { v = v.multiplied(by: 10) + BigUInt(UInt64(c - 48)) }
        self = v
    }

    /// Parses hex, with or without `0x` ("0x", "0x0" and "" are zero). Nil when a character is not hex.
    public init?(hex: String) {
        var s = Substring(hex)
        if s.hasPrefix("0x") || s.hasPrefix("0X") { s = s.dropFirst(2) }
        var v = BigUInt()
        for c in s.utf8 {
            guard let d = Hex.nibble(c) else { return nil }
            v = v.multiplied(by: 16) + BigUInt(UInt64(d))
        }
        self = v
    }

    /// From big-endian bytes (an EVM word, or any length).
    public init(bigEndian bytes: Data) {
        var out: [UInt32] = []
        let b = [UInt8](bytes)
        var i = b.count
        while i > 0 {
            let lo = max(0, i - 4)
            var limb: UInt32 = 0
            for k in lo..<i { limb = (limb << 8) | UInt32(b[k]) }
            out.append(limb)
            i = lo
        }
        self.init(limbs: out)
    }

    private mutating func normalize() {
        while let last = limbs.last, last == 0 { limbs.removeLast() }
    }

    public var isZero: Bool { limbs.isEmpty }

    /// Number of bits needed (0 for zero).
    public var bitWidth: Int {
        guard let top = limbs.last else { return 0 }
        return (limbs.count - 1) * 32 + (32 - top.leadingZeroBitCount)
    }

    /// The value as a UInt64, or nil when it doesn't fit.
    public var uint64: UInt64? {
        guard limbs.count <= 2 else { return nil }
        let lo = limbs.first.map(UInt64.init) ?? 0
        let hi = limbs.count > 1 ? UInt64(limbs[1]) : 0
        return lo | (hi << 32)
    }

    /// Minimal big-endian bytes (empty for zero).
    public var bigEndianBytes: Data {
        var out = [UInt8]()
        for limb in limbs.reversed() {
            out.append(contentsOf: [UInt8(limb >> 24), UInt8((limb >> 16) & 0xff), UInt8((limb >> 8) & 0xff), UInt8(limb & 0xff)])
        }
        while let first = out.first, first == 0 { out.removeFirst() }
        return Data(out)
    }

    /// The 32-byte big-endian EVM word. Nil when the value is wider than 256 bits.
    public var word: Data? {
        let b = bigEndianBytes
        guard b.count <= 32 else { return nil }
        return Data(repeating: 0, count: 32 - b.count) + b
    }

    /// `0x`-prefixed lowercase hex with no leading zeros ("0x0" for zero): a JSON-RPC quantity.
    public var hexQuantity: String {
        guard !isZero else { return "0x0" }
        var s = Hex.encode(bigEndianBytes)
        s.removeFirst(2)
        while s.hasPrefix("0") { s.removeFirst() }
        return "0x" + s
    }

    public var description: String {
        guard !isZero else { return "0" }
        var digits: [Character] = []
        var v = self
        while !v.isZero {
            let (q, r) = v.quotientAndRemainder(dividingBy: 10)
            digits.append(Character(String(r)))
            v = q
        }
        return String(digits.reversed())
    }

    // MARK: Arithmetic

    public func multiplied(by m: UInt32) -> BigUInt {
        guard m != 0, !isZero else { return BigUInt() }
        var out = [UInt32]()
        out.reserveCapacity(limbs.count + 1)
        var carry: UInt64 = 0
        for l in limbs {
            let p = UInt64(l) * UInt64(m) + carry
            out.append(UInt32(truncatingIfNeeded: p))
            carry = p >> 32
        }
        if carry > 0 { out.append(UInt32(carry)) }
        return BigUInt(limbs: out)
    }

    public func quotientAndRemainder(dividingBy d: UInt32) -> (quotient: BigUInt, remainder: UInt32) {
        precondition(d != 0, "division by zero")
        var out = [UInt32](repeating: 0, count: limbs.count)
        var rem: UInt64 = 0
        for i in stride(from: limbs.count - 1, through: 0, by: -1) {
            let cur = (rem << 32) | UInt64(limbs[i])
            out[i] = UInt32(cur / UInt64(d))
            rem = cur % UInt64(d)
        }
        return (BigUInt(limbs: out), UInt32(rem))
    }

    public static func + (a: BigUInt, b: BigUInt) -> BigUInt {
        let n = max(a.limbs.count, b.limbs.count)
        var out = [UInt32]()
        out.reserveCapacity(n + 1)
        var carry: UInt64 = 0
        for i in 0..<n {
            let s = UInt64(i < a.limbs.count ? a.limbs[i] : 0) + UInt64(i < b.limbs.count ? b.limbs[i] : 0) + carry
            out.append(UInt32(truncatingIfNeeded: s))
            carry = s >> 32
        }
        if carry > 0 { out.append(UInt32(carry)) }
        return BigUInt(limbs: out)
    }

    /// `a − b`; traps when b > a (callers compare first, as with Swift's own unsigned integers).
    public static func - (a: BigUInt, b: BigUInt) -> BigUInt {
        precondition(a >= b, "BigUInt subtraction underflow")
        var out = [UInt32]()
        out.reserveCapacity(a.limbs.count)
        var borrow: Int64 = 0
        for i in 0..<a.limbs.count {
            var d = Int64(a.limbs[i]) - Int64(i < b.limbs.count ? b.limbs[i] : 0) - borrow
            if d < 0 { d += 1 << 32; borrow = 1 } else { borrow = 0 }
            out.append(UInt32(d))
        }
        return BigUInt(limbs: out)
    }

    public static func * (a: BigUInt, b: BigUInt) -> BigUInt {
        guard !a.isZero, !b.isZero else { return BigUInt() }
        var out = [UInt32](repeating: 0, count: a.limbs.count + b.limbs.count)
        for i in 0..<a.limbs.count {
            var carry: UInt64 = 0
            for j in 0..<b.limbs.count {
                let t = UInt64(a.limbs[i]) * UInt64(b.limbs[j]) + UInt64(out[i + j]) + carry
                out[i + j] = UInt32(truncatingIfNeeded: t)
                carry = t >> 32
            }
            var k = i + b.limbs.count
            while carry > 0 {
                let t = UInt64(out[k]) + carry
                out[k] = UInt32(truncatingIfNeeded: t)
                carry = t >> 32
                k += 1
            }
        }
        return BigUInt(limbs: out)
    }

    /// Floor division by a small number.
    public static func / (a: BigUInt, d: UInt32) -> BigUInt { a.quotientAndRemainder(dividingBy: d).quotient }

    public static func < (a: BigUInt, b: BigUInt) -> Bool {
        if a.limbs.count != b.limbs.count { return a.limbs.count < b.limbs.count }
        for i in stride(from: a.limbs.count - 1, through: 0, by: -1) where a.limbs[i] != b.limbs[i] {
            return a.limbs[i] < b.limbs[i]
        }
        return false
    }

    /// 10^n.
    public static func pow10(_ n: Int) -> BigUInt {
        var v: BigUInt = 1
        for _ in 0..<n { v = v.multiplied(by: 10) }
        return v
    }

    /// 2^bits − 1 (the largest value of a `uint<bits>`).
    public static func maxValue(bits: Int) -> BigUInt {
        var limbs = [UInt32](repeating: .max, count: bits / 32)
        if bits % 32 != 0 { limbs.append((1 << UInt32(bits % 32)) - 1) }
        return BigUInt(limbs: limbs)
    }
}

extension BigUInt: Codable {
    /// JSON as a decimal string (how the API sends raw amounts).
    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let s = try? c.decode(String.self) {
            guard let v = BigUInt(s) ?? (s.hasPrefix("0x") ? BigUInt(hex: s) : nil) else {
                throw DecodingError.dataCorruptedError(in: c, debugDescription: "not an unsigned integer: \(s)")
            }
            self = v
        } else {
            let n = try c.decode(UInt64.self)
            self.init(n)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(description)
    }
}

/// Decimal amounts with a fixed number of decimals, as viem's `parseUnits` / `formatUnits`.
public enum TokenAmount {
    /// "12.5" with 6 decimals → 12500000. Nil for anything that isn't a plain non-negative decimal or has more decimals
    /// than allowed (the web's `parse` refuses those too, by showing 0).
    public static func parse(_ text: String, decimals: Int) -> BigUInt? {
        let t = text.trimmingCharacters(in: .whitespaces)
        let parts = t.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count <= 2 else { return nil }
        let whole = parts[0].isEmpty ? "0" : String(parts[0])
        let frac = parts.count == 2 ? String(parts[1]) : ""
        guard !(parts[0].isEmpty && frac.isEmpty), frac.count <= decimals else { return nil }
        guard let w = BigUInt(whole) else { return nil }
        var f = BigUInt()
        if !frac.isEmpty {
            guard let parsed = BigUInt(frac) else { return nil }
            f = parsed
        }
        return w * BigUInt.pow10(decimals) + f * BigUInt.pow10(decimals - frac.count)
    }

    /// 12500000 with 6 decimals → "12.5" (no trailing zeros, no grouping).
    public static func format(_ value: BigUInt, decimals: Int) -> String {
        let s = value.description
        guard decimals > 0 else { return s }
        let padded = String(repeating: "0", count: max(0, decimals + 1 - s.count)) + s
        let cut = padded.index(padded.endIndex, offsetBy: -decimals)
        let whole = padded[..<cut]
        var frac = String(padded[cut...])
        while frac.hasSuffix("0") { frac.removeLast() }
        return frac.isEmpty ? String(whole) : "\(whole).\(frac)"
    }

    /// The value as a Double (for display and dollar estimates only, never for amounts sent onchain).
    public static func double(_ value: BigUInt, decimals: Int) -> Double {
        Double(format(value, decimals: decimals)) ?? 0
    }
}
