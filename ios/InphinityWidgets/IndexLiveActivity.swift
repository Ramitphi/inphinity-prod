import ActivityKit
import SwiftUI
import WidgetKit
import InphinityKit

/// The followed index on the Lock Screen and in the Dynamic Island.
struct IndexLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: NavActivityAttributes.self) { context in
            LockScreenActivityView(attributes: context.attributes, state: context.state, isStale: context.isStale)
                .activityBackgroundTint(Ink.paper)
                .activitySystemActionForegroundColor(Ink.ink)
                .widgetURL(DeepLink.index(context.attributes.address))
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.attributes.symbol).font(.grotesk(15, .bold))
                        Text("NAV/token").font(.grotesk(10)).foregroundStyle(.secondary)
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 2) {
                        Text(Fmt.usd(s.navPerShare)).font(.mono(15, .bold)).monospacedDigit()
                        Text(Fmt.pct(s.change24h)).font(.mono(12, .medium)).foregroundStyle(islandColor(s.change24h))
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 4) {
                        Sparkline(values: s.spark, color: islandColor(s.change24h)).frame(height: 26)
                        HStack {
                            Text(context.isStale ? "Stale · open the app to update" : "Updated \(Fmt.ago(s.updatedAt))")
                            Spacer()
                            Text("24h · not advice")
                        }
                        .font(.grotesk(10)).foregroundStyle(.secondary)
                    }
                }
            } compactLeading: {
                Text(context.attributes.symbol).font(.mono(12, .bold)).lineLimit(1).minimumScaleFactor(0.6)
            } compactTrailing: {
                Text(Fmt.pct(s.change24h)).font(.mono(12, .medium)).foregroundStyle(islandColor(s.change24h))
            } minimal: {
                Image(systemName: arrow(s.change24h)).foregroundStyle(islandColor(s.change24h))
                    .accessibilityLabel("\(context.attributes.symbol) \(ChangeText.spoken(s.change24h))")
            }
            .widgetURL(DeepLink.index(context.attributes.address))
            .keylineTint(Ink.signal)
        }
    }

    /// The island is always black, so it uses the dark-mode gain/loss tones whatever the system appearance.
    private func islandColor(_ pct: Double?) -> Color {
        switch NavMath.direction(pct) {
        case .up: Color(UIColor(hex: 0x4CC38A))
        case .down: Color(UIColor(hex: 0xFF7A6B))
        case .flat: Color(UIColor(hex: 0xA3A3A3))
        }
    }
}

struct LockScreenActivityView: View {
    let attributes: NavActivityAttributes
    let state: NavActivityAttributes.ContentState
    let isStale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(attributes.symbol).font(.grotesk(17, .bold))
                if attributes.name != attributes.symbol {
                    Text(attributes.name).font(.grotesk(13)).foregroundStyle(Ink.muted).lineLimit(1)
                }
                Spacer()
                Text("INPHINITY").font(.grotesk(10, .bold)).tracking(1).foregroundStyle(Ink.muted)
            }
            Rectangle().fill(Ink.ink).frame(height: 1)
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(Fmt.usd(state.navPerShare)).font(.mono(26, .bold)).monospacedDigit()
                    ChangeText(pct: state.change24h, size: 13)
                }
                Sparkline(values: state.spark).frame(height: 36)
            }
            Text(isStale ? "Stale: open Inphinity to update · NAV per token, 24h · not advice"
                 : "Updated \(Fmt.ago(state.updatedAt)) · NAV per token, 24h · not advice")
                .font(.grotesk(10)).foregroundStyle(Ink.muted)
        }
        .foregroundStyle(Ink.ink)
        .padding(14)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(attributes.symbol), \(Fmt.usd(state.navPerShare)) per token, \(ChangeText.spoken(state.change24h))")
    }
}

#Preview("Lock Screen", as: .content, using: NavActivityAttributes(address: InphinityAPI.defaultIndex, symbol: "MAG7", name: "MAG7")) {
    IndexLiveActivity()
} contentStates: {
    NavActivityAttributes.ContentState(IndexSnapshot.placeholder)
}

#Preview("Island", as: .dynamicIsland(.expanded), using: NavActivityAttributes(address: InphinityAPI.defaultIndex, symbol: "MAG7", name: "MAG7")) {
    IndexLiveActivity()
} contentStates: {
    NavActivityAttributes.ContentState(IndexSnapshot.placeholder)
}
