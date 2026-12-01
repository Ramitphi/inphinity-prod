import Foundation

/// Plain maths over a NAV series, shared by the chart, the list sparklines, the widgets and the Live Activity.
public enum NavMath {
    /// Percent change from the first to the last point; nil with fewer than two points or a zero start.
    public static func change(_ points: [NavPoint]) -> Double? {
        guard let first = points.first?.nav, let last = points.last?.nav, points.count > 1, first > 0 else { return nil }
        return (last - first) / first * 100
    }

    /// The y-axis domain for a chart: the series' low and high with a little room, never a zero-height band.
    public static func domain(_ points: [NavPoint], padding: Double = 0.08) -> ClosedRange<Double>? {
        guard let lo = points.map(\.nav).min(), let hi = points.map(\.nav).max() else { return nil }
        let span = hi - lo
        let pad = span > 0 ? span * padding : max(abs(hi) * 0.005, 0.0001)
        return (lo - pad)...(hi + pad)
    }

    /// Values scaled to 0…1 for a sparkline (0 is the low, 1 the high). A flat series sits at 0.5.
    public static func normalized(_ values: [Double]) -> [Double] {
        guard let lo = values.min(), let hi = values.max() else { return [] }
        let span = hi - lo
        return values.map { span > 0 ? ($0 - lo) / span : 0.5 }
    }

    /// At most `count` points, evenly picked, keeping the first and the last (a Live Activity's state must stay small).
    public static func downsample(_ points: [NavPoint], to count: Int) -> [NavPoint] {
        guard count >= 2, points.count > count else { return points }
        let step = Double(points.count - 1) / Double(count - 1)
        return (0..<count).map { points[Int((Double($0) * step).rounded())] }
    }

    /// The point nearest a date (for the chart's scrubber).
    public static func nearest(_ points: [NavPoint], to date: Date) -> NavPoint? {
        let t = date.timeIntervalSince1970 * 1000
        return points.min { abs($0.t - t) < abs($1.t - t) }
    }

    /// Direction of a change, for colour: up, down or flat (under half a basis point counts as flat).
    public static func direction(_ pct: Double?) -> Direction {
        guard let pct, pct.isFinite else { return .flat }
        if pct > 0.005 { return .up }
        if pct < -0.005 { return .down }
        return .flat
    }

    public enum Direction: Sendable { case up, down, flat }
}
