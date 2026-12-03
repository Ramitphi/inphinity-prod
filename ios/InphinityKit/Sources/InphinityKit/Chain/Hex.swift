import Foundation

/// `0x` hex for bytes, as viem's `Hex`.
public enum Hex {
    /// Lowercase `0x…` for `data`.
    public static func encode(_ data: Data) -> String {
        let digits = Array("0123456789abcdef".utf8)
        var out = [UInt8](repeating: 0, count: 2 + data.count * 2)
        out[0] = UInt8(ascii: "0"); out[1] = UInt8(ascii: "x")
        for (i, b) in data.enumerated() {
            out[2 + i * 2] = digits[Int(b >> 4)]
            out[3 + i * 2] = digits[Int(b & 0x0f)]
        }
        return String(decoding: out, as: UTF8.self)
    }

    /// Bytes of `0x…` (or bare) hex with an even number of digits; nil otherwise.
    public static func decode(_ text: String) -> Data? {
        var s = Substring(text)
        if s.hasPrefix("0x") || s.hasPrefix("0X") { s = s.dropFirst(2) }
        let u = Array(s.utf8)
        guard u.count % 2 == 0 else { return nil }
        var out = Data(capacity: u.count / 2)
        var i = 0
        while i < u.count {
            guard let hi = nibble(u[i]), let lo = nibble(u[i + 1]) else { return nil }
            out.append(hi << 4 | lo)
            i += 2
        }
        return out
    }

    static func nibble(_ c: UInt8) -> UInt8? {
        switch c {
        case 48...57: c - 48
        case 65...70: c - 55
        case 97...102: c - 87
        default: nil
        }
    }
}
