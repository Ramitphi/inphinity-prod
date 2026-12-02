import SwiftUI
import InphinityKit

/// The Indexes tab: every live stock index on Base with its NAV per token, 24h change, a 48-hour line and the basket.
struct IndexListView: View {
    @Environment(IndexStore.self) private var store

    var body: some View {
        @Bindable var store = store
        List {
            Section {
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
                .listRowSeparator(.hidden)
            }

            if let error = store.error, store.indexes.isEmpty {
                Notice(text: "Could not load indexes: \(error). Pull to try again.", kind: .alert)
                    .listRowSeparator(.hidden)
            }

            if store.indexes.isEmpty, store.isLoading {
                ForEach(0..<3, id: \.self) { _ in IndexRowSkeleton() }
            }

            ForEach(store.sorted) { item in
                NavigationLink(value: IndexRoute(address: item.address)) {
                    IndexRow(item: item, detail: store.detail(item.address), change: store.change(item.address),
                             spark: store.spark(item.address))
                }
                .listRowSeparatorTint(Ink.ink)
            }

            Section {
                Text("Only indexes made entirely of tokenized stocks are listed; a listing is not a recommendation. NAV is the basket at Chainlink or Bankr-signed prices. Buying, selling and redeeming happen on inphinity.trade.")
                    .font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                ComplianceFooter()
            }
            .listRowSeparator(.hidden)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background(Ink.paper)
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
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.symbol).font(.grotesk(20, .bold, relativeTo: .title3))
                    Text(subtitle).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted).lineLimit(1)
                }
                Spacer()
                ChangeChip(pct: change)
            }
            HStack(alignment: .bottom, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(Fmt.usd(detail?.navPerShareUsd ?? spark.last?.nav)).font(.mono(22, .medium, relativeTo: .title2)).monospacedDigit()
                    Text("per token · \(Fmt.usdCompact(item.navUsd)) held").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
                Spacer(minLength: 8)
                Sparkline(values: spark.map(\.nav)).frame(width: 96, height: 32)
            }
            BasketBar(parts: parts)
            if item.tradingPaused {
                Text("Trading paused · redeem stays open").font(.grotesk(12, .medium, relativeTo: .caption)).foregroundStyle(Ink.loss)
            }
        }
        .padding(.vertical, 8)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibility)
        .accessibilityHint("Opens the index")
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
