import Foundation

/// 0x addresses: checks, normalising, and pulling one out of pasted or scanned text.
public enum Address {
    /// True for `0x` followed by exactly 40 hex characters.
    public static func isValid(_ text: String) -> Bool {
        let s = text.utf8
        guard s.count == 42, text.hasPrefix("0x") || text.hasPrefix("0X") else { return false }
        return s.dropFirst(2).allSatisfy(isHex)
    }

    /// Lowercase form of a valid address (what the API routes key on), or nil.
    public static func normalized(_ text: String) -> String? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard isValid(t) else { return nil }
        return "0x" + t.dropFirst(2).lowercased()
    }

    /// The first address in a piece of text: a plain address, an EIP-681 link (`ethereum:0x…@8453`), a Basescan URL or a
    /// sentence containing one. Nil when there is none, or when the 0x run is longer than 40 characters (a hash).
    public static func extract(from text: String) -> String? {
        let chars = Array(text.utf8)
        var i = 0
        while i + 42 <= chars.count {
            if chars[i] == UInt8(ascii: "0"), chars[i + 1] == UInt8(ascii: "x") || chars[i + 1] == UInt8(ascii: "X"),
               i == 0 || !isHex(chars[i - 1]) {
                var j = i + 2
                while j < chars.count, isHex(chars[j]) { j += 1 }
                if j - i == 42 {
                    return normalized(String(decoding: chars[i..<j], as: UTF8.self))
                }
                i = j
                continue
            }
            i += 1
        }
        return nil
    }

    /// `0x1234…abcd`, as on the web.
    public static func short(_ address: String) -> String {
        guard address.count > 10 else { return address }
        return "\(address.prefix(6))…\(address.suffix(4))"
    }

    private static func isHex(_ c: UInt8) -> Bool {
        (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)
    }
}
