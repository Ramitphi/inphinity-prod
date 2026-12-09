import Charts
import SwiftUI
import UIKit
import InphinityKit

/// NAV per token over time (design canvas D2): a boxed panel with Hour / Day / Week in its header, the line in ink over
/// a dotted fill with dotted guides, and the time span under it. Drag across it to read a point: a vertical line, a dot
/// and a label with the exact price and time, echoed in the header, with a light tick per point.
struct NavChartView: View {
    let address: String

    @Environment(IndexStore.self) private var store
    @Environment(\.colorScheme) private var scheme
    @State private var range: NavRange = .hours
    @State private var points: [NavRange: [NavPoint]] = [:]
    @State private var failed: Set<NavRange> = []
    @State private var selected: Date?

    var body: some View {
        let shown = points[range] ?? (range == .hours ? store.spark(address) : [])
        let change = NavMath.change(shown)
        let picked = selected.flatMap { NavMath.nearest(shown, to: $0) }

        VStack(spacing: 0) {
            HStack(alignment: .center, spacing: 8) {
                Group {
                    if let picked {
                        Text(Self.exact(picked.nav)).font(.mono(14, .bold)).monospacedDigit()
                        + Text("  ") + Text(picked.date, format: pointFormat).font(.grotesk(12, relativeTo: .caption)).foregroundColor(Ink.muted)
                    } else {
                        Text("Price per token ").font(.grotesk(13, .medium, relativeTo: .footnote))
                        + Text(change.map { "\($0 >= 0 ? "▲ +" : "▼ −")\(String(format: "%.2f", abs($0)))%" } ?? "")
                            .font(.mono(12, .bold)).foregroundColor(Ink.change(change))
                    }
                }
                .lineLimit(1).minimumScaleFactor(0.7)
                Spacer(minLength: 4)
                LedgerSegments(selection: $range, options: NavRange.allCases.map { ($0, $0.label) }, height: 30)
                    .frame(width: 156)
                    .onChange(of: range) { _, _ in selected = nil }
            }
            .padding(.horizontal, 10).padding(.vertical, 8)
            .overlay(alignment: .bottom) { Hairline() }

            Group {
                if shown.count > 1, let domain = NavMath.domain(shown) {
                    Chart(shown, id: \.t) { p in
                        AreaMark(x: .value("Time", p.date), yStart: .value("Low", domain.lowerBound), yEnd: .value("NAV", p.nav))
                            .foregroundStyle(ImagePaint(image: Self.dots(dark: scheme == .dark), scale: 1))
                            .opacity(0.55)
                        LineMark(x: .value("Time", p.date), y: .value("NAV", p.nav))
                            .foregroundStyle(Ink.ink)
                            .lineStyle(StrokeStyle(lineWidth: 2, lineJoin: .round))
                        if let picked, picked.t == p.t {
                            RuleMark(x: .value("Time", p.date)).foregroundStyle(Ink.ink).lineStyle(StrokeStyle(lineWidth: 1))
                                .annotation(position: .top, alignment: .center, spacing: 0,
                                            overflowResolution: .init(x: .fit(to: .chart), y: .disabled)) {
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(Self.exact(p.nav)).font(.mono(13, .bold))
                                        Text(p.date, format: pointFormat).font(.mono(11))
                                    }
                                    .foregroundStyle(Ink.paper)
                                    .padding(.horizontal, 8).padding(.vertical, 4)
                                    .background(Ink.ink)
                                }
                            PointMark(x: .value("Time", p.date), y: .value("NAV", p.nav))
                                .symbol { Circle().fill(Ink.paper).overlay(Circle().stroke(Ink.ink, lineWidth: 2)).frame(width: 9, height: 9) }
                        }
                    }
                    .chartYScale(domain: domain)
                    .chartXSelection(value: $selected)
                    .chartYAxis {
                        AxisMarks(position: .trailing, values: .automatic(desiredCount: 3)) { _ in
                            AxisGridLine(stroke: StrokeStyle(lineWidth: 1, dash: [1, 3])).foregroundStyle(Ink.ink.opacity(0.45))
                        }
                    }
                    .chartXAxis(.hidden)
                    .chartPlotStyle { $0.clipped() }
                    .sensoryFeedback(.selection, trigger: picked?.t)
                    .accessibilityLabel("Price chart, \(range.span)")
                    .accessibilityValue("From \(Fmt.usd(shown.first?.nav)) to \(Fmt.usd(shown.last?.nav)), low \(Fmt.usd(domain.lowerBound)), high \(Fmt.usd(domain.upperBound))")
                } else if failed.contains(range) {
                    placeholder("Couldn't read the price history right now.")
                } else if points[range] != nil {
                    placeholder("Not enough history to draw yet.")
                } else {
                    placeholder(nil)
                }
            }
            .frame(height: 150)
            .padding(.top, 4)

            HStack {
                Text(shown.first.map { $0.date.formatted(pointFormat) } ?? " ")
                Spacer()
                Text(shown.last.map { $0.date.formatted(pointFormat) } ?? " ")
            }
            .font(.grotesk(11, relativeTo: .caption2)).foregroundStyle(Ink.muted)
            .padding(.horizontal, 10).padding(.vertical, 6)
            .overlay(alignment: .top) { Hairline() }
        }
        .background(Ink.paper)
        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
        .task(id: range) { await load(range) }
    }

    /// The exact reading: four decimals, as the site's chart label.
    static func exact(_ v: Double) -> String { String(format: "$%.4f", v) }

    /// A 6-point tile with one dot, for the area under the line (the site's dotted fill).
    static func dots(dark: Bool) -> Image {
        let img = UIGraphicsImageRenderer(size: CGSize(width: 6, height: 6)).image { ctx in
            UIColor(white: dark ? 0.95 : 0.04, alpha: 1).setFill()
            ctx.cgContext.fillEllipse(in: CGRect(x: 0.2, y: 0.2, width: 1.6, height: 1.6))
        }
        return Image(uiImage: img)
    }

    /// Explicit types: a ternary of `.dateTime` members has no context to infer from inside a generic call.
    private var pointFormat: Date.FormatStyle {
        range == .hours ? Date.FormatStyle.dateTime.day().month().hour().minute() : Date.FormatStyle.dateTime.day().month().year()
    }
    private var axisFormat: Date.FormatStyle {
        range == .hours ? Date.FormatStyle.dateTime.hour() : Date.FormatStyle.dateTime.day().month(.abbreviated)
    }

    /// Loading (a pulsing dotted plot) or a one-line reason in the box.
    @ViewBuilder private func placeholder(_ text: String?) -> some View {
        if let text {
            Text(text).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted).frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ZStack {
                Rectangle().fill(ImagePaint(image: Self.dots(dark: scheme == .dark), scale: 1)).opacity(0.35)
                    .phaseAnimator([0.35, 1]) { v, o in v.opacity(o) } animation: { _ in .easeInOut(duration: 1.1) }
                Text("Loading \(range.span)…").font(.grotesk(13, relativeTo: .footnote))
                    .padding(.horizontal, 10).padding(.vertical, 6).background(Ink.paper)
                    .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
            }
            .accessibilityLabel("Loading the price chart")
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
