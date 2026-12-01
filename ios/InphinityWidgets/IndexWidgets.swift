import SwiftUI
import WidgetKit
import InphinityKit

@main
struct InphinityWidgetsBundle: WidgetBundle {
    var body: some Widget {
        IndexWidget()
        TopIndexesWidget()
        IndexLiveActivity()
    }
}

// MARK: - One index: small Home Screen, and the three Lock Screen shapes

struct IndexWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "trade.inphinity.index", intent: SelectIndexIntent.self, provider: IndexProvider()) { entry in
            IndexWidgetView(entry: entry)
                .containerBackground(Ink.paper, for: .widget)
                .widgetURL(DeepLink.index(entry.snapshot.address))
        }
        .configurationDisplayName("Index")
        .description("One index's NAV per token, 24h change and 24-hour line. Not advice.")
        .supportedFamilies([.systemSmall, .accessoryInline, .accessoryCircular, .accessoryRectangular])
    }
}

struct IndexWidgetView: View {
    let entry: IndexEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let s = entry.snapshot
        switch family {
        case .accessoryInline:
            Text("\(s.symbol) \(Fmt.usd(s.navPerShare)) \(Fmt.pct(s.change24h))")
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text(s.symbol).font(.mono(10, .bold)).minimumScaleFactor(0.6).lineLimit(1)
                    Image(systemName: arrow(s.change24h)).font(.system(size: 10, weight: .bold))
                    Text(shortPct(s.change24h)).font(.mono(11, .medium)).minimumScaleFactor(0.6).lineLimit(1)
                }
                .padding(4)
            }
            .accessibilityLabel("\(s.symbol), \(ChangeText.spoken(s.change24h))")
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                HStack {
                    Text(s.symbol).font(.grotesk(14, .bold)).widgetAccentable()
                    Spacer()
                    Text(Fmt.pct(s.change24h)).font(.mono(12, .medium))
                }
                Text(Fmt.usd(s.navPerShare)).font(.mono(15, .medium)).monospacedDigit()
                Sparkline(values: s.points.map(\.nav), color: .primary, lineWidth: 1.2).frame(height: 14).widgetAccentable()
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(s.symbol), \(Fmt.usd(s.navPerShare)) per token, \(ChangeText.spoken(s.change24h))")
        default:
            small(s)
        }
    }

    private func small(_ s: IndexSnapshot) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(s.symbol).font(.grotesk(16, .bold)).lineLimit(1).minimumScaleFactor(0.7)
                Spacer(minLength: 4)
                Text(Fmt.pct(s.change24h)).font(.mono(11, .medium)).foregroundStyle(Ink.change(s.change24h))
                    .padding(.horizontal, 4).padding(.vertical, 2).background(Ink.changeWash(s.change24h))
            }
            Rectangle().fill(Ink.ink).frame(height: 1)
            Spacer(minLength: 0)
            Text(Fmt.usd(s.navPerShare)).font(.mono(24, .bold)).monospacedDigit().minimumScaleFactor(0.6).lineLimit(1)
            Sparkline(values: s.points.map(\.nav)).frame(height: 28)
            Text(footer(s)).font(.grotesk(9)).foregroundStyle(Ink.muted).lineLimit(1)
        }
        .foregroundStyle(Ink.ink)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(s.symbol), \(Fmt.usd(s.navPerShare)) per token, \(ChangeText.spoken(s.change24h)). \(footer(s)).")
    }

    private func footer(_ s: IndexSnapshot) -> String {
        entry.isStale ? "Last seen \(Fmt.ago(s.asOf))" : "NAV/token · 24h"
    }
}

// MARK: - Top three: medium Home Screen

struct TopIndexesWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "trade.inphinity.top", provider: TopProvider()) { entry in
            TopIndexesView(entry: entry)
                .containerBackground(Ink.paper, for: .widget)
        }
        .configurationDisplayName("Top indexes")
        .description("The three most-held stock indexes on Base. Not advice.")
        .supportedFamilies([.systemMedium])
    }
}

struct TopIndexesView: View {
    let entry: TopEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("INPHINITY").font(.grotesk(11, .bold)).tracking(1)
                Rectangle().fill(Ink.signal).frame(width: 6, height: 6)
                Spacer()
                Text(entry.isStale ? "Last seen \(Fmt.ago(entry.snapshots.first?.asOf ?? entry.date))" : "NAV/token · 24h")
                    .font(.grotesk(10)).foregroundStyle(Ink.muted)
            }
            .padding(.bottom, 6)
            ForEach(Array(entry.snapshots.enumerated()), id: \.element.id) { i, s in
                Rectangle().fill(Ink.ink.opacity(i == 0 ? 1 : 0.25)).frame(height: 1)
                Link(destination: DeepLink.index(s.address)) {
                    HStack(spacing: 10) {
                        Text(s.symbol).font(.grotesk(14, .bold)).frame(width: 78, alignment: .leading).lineLimit(1).minimumScaleFactor(0.7)
                        Sparkline(values: s.points.map(\.nav)).frame(height: 18)
                        Text(Fmt.usd(s.navPerShare)).font(.mono(13, .medium)).monospacedDigit().frame(width: 70, alignment: .trailing)
                        Text(Fmt.pct(s.change24h)).font(.mono(12, .medium)).foregroundStyle(Ink.change(s.change24h))
                            .frame(width: 62, alignment: .trailing)
                    }
                    .frame(maxHeight: .infinity)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(s.symbol), \(Fmt.usd(s.navPerShare)) per token, \(ChangeText.spoken(s.change24h))")
            }
        }
        .foregroundStyle(Ink.ink)
    }
}

// MARK: - helpers

func arrow(_ pct: Double?) -> String {
    switch NavMath.direction(pct) {
    case .up: "arrow.up.right"
    case .down: "arrow.down.right"
    case .flat: "arrow.right"
    }
}

/// "+1.2%" for the tight circular widget.
func shortPct(_ pct: Double?) -> String {
    guard let pct else { return "—" }
    return "\(pct >= 0 ? "+" : "−")\(String(format: "%.1f", abs(pct)))%"
}

#Preview(as: .systemSmall) {
    IndexWidget()
} timeline: {
    IndexEntry(date: .now, snapshot: .placeholder, isStale: false)
}

#Preview(as: .accessoryRectangular) {
    IndexWidget()
} timeline: {
    IndexEntry(date: .now, snapshot: .placeholder, isStale: false)
}

#Preview(as: .systemMedium) {
    TopIndexesWidget()
} timeline: {
    TopEntry(date: .now, snapshots: TopProvider.sample, isStale: false)
}
