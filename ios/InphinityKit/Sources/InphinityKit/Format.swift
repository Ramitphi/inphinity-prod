import Foundation

/// Number and time formats, matching the web app's src/lib/format.ts so both show the same figures.
/// Always en-US grouping, as on the web, so a figure reads the same in the app, the widget and the browser.
public enum Fmt {
    /// `n` with between `min` and `max` decimals and comma grouping, like JavaScript's
    /// `toLocaleString('en-US', { minimumFractionDigits, maximumFractionDigits })`. Done by hand because
    /// NumberFormatter's fraction digits behave differently on Linux, where the tests run.
    static func fixed(_ n: Double, min: Int, max: Int) -> String {
        let rounded = String(format: "%.\(max)f", abs(n))
        var parts = rounded.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        var frac = parts.count > 1 ? parts[1] : ""
        while frac.count > min, frac.hasSuffix("0") { frac.removeLast() }
        var grouped = ""
        for (i, c) in parts[0].reversed().enumerated() {
            if i > 0, i % 3 == 0 { grouped.append(",") }
            grouped.append(c)
        }
        parts[0] = String(grouped.reversed())
        let isZero = Double(rounded) == 0
        return (n < 0 && !isZero ? "-" : "") + parts[0] + (frac.isEmpty ? "" : "." + frac)
    }

    /// USD: $1,234.56. Values under $1 keep four decimals. "—" for nil or not finite.
    public static func usd(_ n: Double?) -> String {
        guard let n, n.isFinite else { return "—" }
        let digits = n != 0 && abs(n) < 1 ? 4 : 2
        let body = fixed(abs(n), min: 2, max: digits)
        return n < 0 ? "−$\(body)" : "$\(body)"
    }

    /// Compact USD for large figures: $17.5K, $1.2M, $3.4B.
    public static func usdCompact(_ n: Double?) -> String {
        guard let n, n.isFinite else { return "—" }
        let a = abs(n)
        let sign = n < 0 ? "−" : ""
        if a >= 1e12 { return "\(sign)$\(fixed(a / 1e12, min: 2, max: 2))T" }
        if a >= 1e9 { return "\(sign)$\(fixed(a / 1e9, min: 1, max: 1))B" }
        if a >= 1e6 { return "\(sign)$\(fixed(a / 1e6, min: 1, max: 1))M" }
        if a >= 1e4 { return "\(sign)$\(fixed(a / 1e3, min: 1, max: 1))K" }
        return usd(n)
    }

    /// Signed USD for P&L: +$12.30 / −$4.00.
    public static func usdSigned(_ n: Double?) -> String {
        guard let n, n.isFinite else { return "—" }
        return (n >= 0 ? "+" : "") + usd(n)
    }

    /// Percent change with a sign and a true minus: +1.17% / −0.42%.
    public static func pct(_ v: Double?) -> String {
        guard let v, v.isFinite else { return "—" }
        return "\(v >= 0 ? "+" : "−")\(fixed(abs(v), min: 2, max: 2))%"
    }

    /// Basis points as percent, as the web: 50 → 0.50%, 2195 → 21.95%, 2000 → 20%.
    public static func bps(_ b: Int) -> String {
        if b % 100 == 0 { return "\(b / 100)%" }
        return fixed(Double(b) / 100, min: 2, max: 2) + "%"
    }

    /// The same for a fee split that can hold half basis points: 20 → 0.20%, 19.5 → 0.195%, 10.5 → 0.105%.
    public static func bps(_ b: Double) -> String {
        if b == b.rounded() { return bps(Int(b)) }
        return fixed(b / 100, min: 2, max: 3) + "%"
    }

    /// Coinbase tokenized stocks are c-suffixed (AAPLc); show the plain ticker.
    public static func ticker(_ symbol: String) -> String {
        symbol.hasSuffix("c") ? String(symbol.dropLast()) : symbol
    }

    /// Token amount with enough decimals that small amounts don't round to zero.
    public static func units(_ n: Double) -> String {
        fixed(n, min: 0, max: n == 0 ? 0 : n < 1 ? 6 : n < 100 ? 4 : 2)
    }

    /// "just now", "5m ago", "3h ago", "2d ago".
    public static func ago(_ date: Date, now: Date = Date()) -> String {
        let s = max(0, Int(now.timeIntervalSince(date)))
        if s < 60 { return "just now" }
        if s < 3600 { return "\(s / 60)m ago" }
        if s < 86_400 { return "\(s / 3600)h ago" }
        return "\(s / 86_400)d ago"
    }

    /// The same, from the API's ISO dates; "—" when the date doesn't parse.
    public static func ago(_ iso: String?, now: Date = Date()) -> String {
        guard let d = ISODate.parse(iso) else { return "—" }
        return ago(d, now: now)
    }
}

/// The API's ISO 8601 dates, with or without milliseconds.
public enum ISODate {
    public static func parse(_ s: String?) -> Date? {
        guard let s else { return nil }
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = withFraction.date(from: s) { return d }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: s)
    }
}

extension Fmt {
    /// A raw token amount for display, as the web's `units(v, decimals)`.
    public static func tokenUnits(_ v: BigUInt, decimals: Int) -> String {
        units(TokenAmount.double(v, decimals: decimals))
    }

    /// A number without trailing zeros, as JavaScript prints it ("1.5", "2").
    public static func trim(_ n: Double) -> String {
        n == n.rounded() && abs(n) < 1e15 ? String(Int64(n)) : String(n)
    }
}
