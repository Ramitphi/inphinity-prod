import Charts
import SwiftUI
import InphinityKit

/// NAV per token over time (Swift Charts), with the web's Hour / Day / Week ranges. Drag to read a point.
struct NavChartView: View {
    let address: String

    @Environment(IndexStore.self) private var store
    @State private var range: NavRange = .hours
    @State private var points: [NavRange: [NavPoint]] = [:]
    @State private var failed: Set<NavRange> = []
    @State private var selected: Date?

    var body: some View {
        let shown = points[range] ?? (range == .hours ? store.spark(address) : [])
        let change = NavMath.change(shown)
        let picked = selected.flatMap { NavMath.nearest(shown, to: $0) }

        VStack(alignment: .leading, spacing: 10) {
            LedgerHeader(title: "Price", trailing: range.span)

            HStack(alignment: .firstTextBaseline) {
                if let picked {
                    Text(Fmt.usd(picked.nav)).font(.mono(15, .medium)).monospacedDigit()
                    Text(picked.date, format: pointFormat)
                        .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                } else {
                    ChangeText(pct: change, size: 14)
                    Text("over the range").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
                Spacer()
            }
            .frame(height: 20)

            Group {
                if shown.count > 1, let domain = NavMath.domain(shown) {
                    Chart(shown, id: \.t) { p in
                        AreaMark(x: .value("Time", p.date), yStart: .value("Low", domain.lowerBound), yEnd: .value("NAV", p.nav))
                            .foregroundStyle(Ink.change(change).opacity(0.08))
                        LineMark(x: .value("Time", p.date), y: .value("NAV", p.nav))
                            .foregroundStyle(Ink.change(change))
                            .lineStyle(StrokeStyle(lineWidth: 1.5))
                        if let picked, picked.t == p.t {
                            RuleMark(x: .value("Time", p.date)).foregroundStyle(Ink.ink.opacity(0.4))
                            PointMark(x: .value("Time", p.date), y: .value("NAV", p.nav)).foregroundStyle(Ink.ink).symbolSize(30)
                        }
                    }
                    .chartYScale(domain: domain)
                    .chartXSelection(value: $selected)
                    .chartYAxis {
                        AxisMarks(position: .trailing, values: .automatic(desiredCount: 4)) { v in
                            AxisGridLine().foregroundStyle(Ink.ink.opacity(0.08))
                            AxisValueLabel { if let d = v.as(Double.self) { Text(Fmt.usd(d)).font(.mono(10)) } }
                        }
                    }
                    .chartXAxis {
                        AxisMarks(values: .automatic(desiredCount: 4)) { _ in
                            AxisValueLabel(format: axisFormat)
                                .font(.mono(10))
                        }
                    }
                    .accessibilityLabel("Price chart, \(range.span)")
                    .accessibilityValue("From \(Fmt.usd(shown.first?.nav)) to \(Fmt.usd(shown.last?.nav)), \(ChangeText.spoken(change).replacingOccurrences(of: " in 24 hours", with: ""))")
                } else if failed.contains(range) {
                    placeholder("Price history is unavailable right now.")
                } else if points[range] != nil {
                    placeholder("Not enough history yet for this range.")
                } else {
                    placeholder(nil)
                }
            }
            .frame(height: 200)

            Picker("Range", selection: $range) {
                ForEach(NavRange.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented)
        }
        .task(id: range) { await load(range) }
    }

    /// Explicit types: a ternary of `.dateTime` members has no context to infer from inside a generic call.
    private var pointFormat: Date.FormatStyle {
        range == .hours ? Date.FormatStyle.dateTime.day().month().hour().minute() : Date.FormatStyle.dateTime.day().month().year()
    }
    private var axisFormat: Date.FormatStyle {
        range == .hours ? Date.FormatStyle.dateTime.hour() : Date.FormatStyle.dateTime.day().month(.abbreviated)
    }

    private func placeholder(_ text: String?) -> some View {
        ZStack {
            Rectangle().fill(Ink.wash)
            if let text { Text(text).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted) } else { ProgressView() }
        }
    }

    private func load(_ r: NavRange) async {
        guard points[r] == nil else { return }
        do {
            points[r] = try await store.api.navHistory(address, range: r)
            failed.remove(r)
        } catch {
            failed.insert(r)
        }
    }
}
