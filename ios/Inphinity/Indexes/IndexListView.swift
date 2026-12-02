import SwiftUI
import InphinityKit

/// The Indexes tab: every live stock index on Base with its NAV per token, 24h change, a 48-hour line and the basket.
struct IndexListView: View {
    @Environment(IndexStore.self) private var store

    var body: some View {
        @Bindable var store = store
        // A stack of raised cards on the wash, not a plain List: each index reads as one object you can press.
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("One token, a whole basket.").font(.grotesk(28, .bold, relativeTo: .largeTitle))
                    Text(store.indexes.isEmpty ? "Indexes of tokenized stocks, live on Base"
                         : "\(store.indexes.count) \(store.indexes.count == 1 ? "index" : "indexes") of tokenized stocks, live on Base")
                        .font(.grotesk(15, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                    Picker("Sort", selection: $store.sort) {
                        ForEach(IndexStore.Sort.allCases) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .padding(.top, 8)
                }

                if let error = store.error, store.indexes.isEmpty {
                    Notice(text: "Could not load indexes: \(error). Pull to try again.", kind: .alert)
                }

                if store.indexes.isEmpty, store.isLoading {
                    ForEach(0..<3, id: \.self) { _ in IndexRowSkeleton().ledgerCard() }
                }

                ForEach(store.sorted) { item in
                    NavigationLink(value: IndexRoute(address: item.address)) {
                        IndexRow(item: item, detail: store.detail(item.address), change: store.change(item.address),
                                 spark: store.spark(item.address))
                    }
                    .buttonStyle(LedgerCardButtonStyle())
                }

                Text("Only indexes made entirely of tokenized stocks are listed; a listing is not a recommendation. NAV is the basket at Chainlink or Bankr-signed prices. Buying, selling and redeeming happen on inphinity.trade.")
                    .font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                    .padding(.top, 4)
                ComplianceFooter()
            }
            .padding(.horizontal, 16)
            .padding(.top, 8)
            .padding(.bottom, 24)
        }
        .scrollIndicators(.hidden)
        .background(Ink.canvas)
        .navigationTitle("Indexes")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                NavigationLink { CreateView() } label: { Label("Build an index", systemImage: "plus.square") }
            }
        }
        .refreshable { await store.refresh() }
        .sensoryFeedback(.success, trigger: store.refreshCount)
    }
}

/// One index: ticker and name, NAV per token, 24h change, the 48-hour line, and the basket bar.
struct IndexRow: View {
    let item: IndexSummary
    let detail: IndexDetail?
    let change: Double?
    let spark: [NavPoint]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            // Head: ticker and name, the 24h change.
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.symbol).font(.grotesk(24, .bold, relativeTo: .title2))
                    Text(subtitle).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted).lineLimit(1)
                }
                Spacer(minLength: 8)
                ChangeChip(pct: change)
            }

            // Figure: NAV per token large, the 48-hour line beside it.
            HStack(alignment: .bottom, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(Fmt.usd(detail?.navPerShareUsd ?? spark.last?.nav))
                        .font(.mono(34, .bold, relativeTo: .largeTitle)).monospacedDigit()
                        .minimumScaleFactor(0.7).lineLimit(1)
                    Text("NAV per token").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
                Spacer(minLength: 8)
                Sparkline(values: spark.map(\.nav)).frame(width: 110, height: 40)
            }

            BasketBar(parts: parts, height: 26)

            // Meta, then the foot: what's held, strength, and where the card goes.
            Hairline(dashed: true).opacity(0.35)
            HStack(spacing: 16) {
                meta("Held", Fmt.usdCompact(item.navUsd))
                meta("Strength", Fmt.usdCompact(item.strengthUsd))
                Spacer(minLength: 4)
                if item.tradingPaused {
                    Text("Paused").font(.grotesk(13, .bold, relativeTo: .footnote)).foregroundStyle(Ink.loss)
                } else {
                    HStack(spacing: 4) {
                        Text("What's inside").font(.grotesk(13, .medium, relativeTo: .footnote))
                        Image(systemName: "arrow.right").font(.system(size: 12, weight: .bold))
                    }
                    .foregroundStyle(Ink.signal)
                }
            }
            if item.tradingPaused {
                Text("Trading paused · redeem stays open").font(.grotesk(12, .medium, relativeTo: .caption)).foregroundStyle(Ink.loss)
            }
        }
        .foregroundStyle(Ink.ink)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibility)
        .accessibilityHint("Opens the index")
    }

    private func meta(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label.uppercased()).font(.grotesk(10, .medium, relativeTo: .caption2)).tracking(0.6).foregroundStyle(Ink.muted)
            Text(value).font(.mono(13, .bold, relativeTo: .footnote)).monospacedDigit()
        }
    }

    private var subtitle: String {
        let name = item.name != item.symbol ? "\(item.name) · " : ""
        return "\(name)\(item.componentCount) \(item.componentCount == 1 ? "stock" : "stocks")"
    }

    /// Target weights when the detail has loaded; until then the preview tickers, equal width.
    private var parts: [BasketBar.Part] {
        if let detail {
            return detail.components.sorted { $0.targetBps > $1.targetBps }.map { .init(symbol: $0.symbol, bps: $0.targetBps) }
        }
        return item.componentsPreview.map { .init(symbol: $0.symbol, bps: 1) }
    }

    private var accessibility: String {
        let nav = Fmt.usd(detail?.navPerShareUsd ?? spark.last?.nav)
        let stocks = parts.prefix(4).map { Fmt.ticker($0.symbol) }.joined(separator: ", ")
        return "\(item.symbol), \(subtitle). \(nav) per token, \(ChangeText.spoken(change)). Holds \(stocks)."
    }
}

struct IndexRowSkeleton: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Rectangle().fill(Ink.wash).frame(width: 90, height: 20)
            Rectangle().fill(Ink.wash).frame(width: 140, height: 26)
            Rectangle().fill(Ink.wash).frame(height: 22)
        }
        .padding(.vertical, 8)
        .redacted(reason: .placeholder)
        .accessibilityHidden(true)
    }
}
