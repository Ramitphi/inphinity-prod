import SwiftUI
import InphinityKit

/// The Indexes tab (design canvas D1): every live stock index on Base as a card with its NAV per token, the 24h
/// change, a 48-hour line, the basket bar and two buttons; then one card to build your own.
struct IndexListView: View {
    @Environment(IndexStore.self) private var store
    @Environment(AppRouter.self) private var router

    var body: some View {
        @Bindable var store = store
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("One token, a whole basket.").font(.grotesk(26, .bold, relativeTo: .largeTitle)).tracking(-0.8)
                    Text(store.indexes.isEmpty ? "Indexes of tokenized stocks, live on Base"
                         : "\(store.indexes.count) \(store.indexes.count == 1 ? "index" : "indexes") of tokenized stocks, live on Base")
                        .font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                }
                LedgerSegments(selection: $store.sort, options: IndexStore.Sort.allCases.map { ($0, $0.label) })

                if let error = store.error, store.indexes.isEmpty {
                    Notice(text: "Could not load indexes: \(error). Pull to try again.", kind: .alert)
                }

                if store.indexes.isEmpty, store.isLoading {
                    ForEach(0..<3, id: \.self) { _ in IndexRowSkeleton().ledgerCard() }
                }

                ForEach(store.sorted) { item in
                    IndexRow(item: item, detail: store.detail(item.address), change: store.change(item.address),
                             spark: store.spark(item.address))
                        .ledgerCard()
                }

                if !store.indexes.isEmpty { BuildCard { router.tab = .create }.ledgerCard() }

                Text("Only indexes made entirely of tokenized stocks are listed; a listing is not a recommendation. NAV is the basket at Chainlink or Bankr-signed prices. Every buy and sell pays the index's fee plus pool costs; redeeming for the basket is free.")
                    .font(.grotesk(12, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                    .padding(.top, 4)
                ComplianceFooter()
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, 24)
        }
        .scrollIndicators(.hidden)
        .background(Ink.canvas)
        .navigationTitle("Indexes")
        .appearanceToolbar()
        .refreshable { await store.refresh() }
        .sensoryFeedback(.success, trigger: store.refreshCount)
    }
}

/// A full-width segmented control in the ledger style (black fill for the chosen one), 36pt tall.
struct LedgerSegments<T: Hashable>: View {
    @Binding var selection: T
    let options: [(T, String)]
    var height: CGFloat = 36

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Array(options.enumerated()), id: \.offset) { i, o in
                let on = o.0 == selection
                Button { selection = o.0 } label: {
                    Text(o.1).font(.grotesk(13, .bold, relativeTo: .footnote)).lineLimit(1).minimumScaleFactor(0.8)
                        .frame(maxWidth: .infinity, minHeight: height)
                        .foregroundStyle(on ? Ink.paper : Ink.ink)
                        .background(on ? Ink.ink : Ink.paper)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .overlay(alignment: .trailing) { if i < options.count - 1 { Rectangle().fill(Ink.ink).frame(width: 1) } }
                .accessibilityAddTraits(on ? [.isSelected] : [])
            }
        }
        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
        .sensoryFeedback(.selection, trigger: selection)
    }
}

/// One index (D1): ticker and name, the 24h chip, NAV per token large with the 48-hour line, the basket bar, then
/// What's inside and Buy. Both open the index page; Buy also opens its buy sheet.
struct IndexRow: View {
    let item: IndexSummary
    let detail: IndexDetail?
    let change: Double?
    let spark: [NavPoint]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.symbol).font(.mono(22, .bold, relativeTo: .title2))
                    Text(subtitle).font(.grotesk(12, relativeTo: .footnote)).foregroundStyle(Ink.muted).lineLimit(1)
                }
                Spacer(minLength: 8)
                ChangeChip(pct: change, size: 12)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(accessibility)

            HStack(alignment: .bottom, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(Fmt.usd(detail?.navPerShareUsd ?? spark.last?.nav))
                        .font(.grotesk(34, .bold, relativeTo: .largeTitle)).tracking(-1).monospacedDigit()
                        .minimumScaleFactor(0.7).lineLimit(1)
                    Text("per token · \(Fmt.usdCompact(item.navUsd)) held").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
                Spacer(minLength: 8)
                Sparkline(values: spark.map(\.nav)).frame(width: 120, height: 40)
            }
            .accessibilityHidden(true)

            BasketBar(parts: parts, height: 40, showWeights: detail != nil)

            HStack(spacing: 8) {
                NavigationLink(value: IndexRoute(address: item.address)) {
                    Text("What's inside")
                }
                .buttonStyle(LedgerButtonStyle(solid: false, height: 46))
                if item.tradingPaused {
                    NavigationLink(value: IndexRoute(address: item.address)) { Text("Paused · redeem") }
                        .buttonStyle(LedgerButtonStyle(solid: false, height: 46))
                        .foregroundStyle(Ink.loss)
                } else {
                    NavigationLink(value: IndexRoute(address: item.address, openBuy: true)) { Text("Buy") }
                        .buttonStyle(LedgerButtonStyle(solid: true, height: 46))
                        .accessibilityHint("Opens \(item.symbol) with the buy sheet")
                }
            }
        }
        .foregroundStyle(Ink.ink)
    }

    private var subtitle: String {
        let name = item.name != item.symbol ? "\(item.name) · " : ""
        return "\(name)\(item.componentCount) \(item.componentCount == 1 ? "stock" : "stocks")"
    }

    /// Target weights when the detail has loaded; until then the preview tickers, equal width.
    private var parts: [BasketBar.Part] {
        if let detail {
            return detail.components.filter { $0.targetBps > 0 }.sorted { $0.targetBps > $1.targetBps }.map { .init(symbol: $0.symbol, bps: $0.targetBps) }
        }
        return item.componentsPreview.map { .init(symbol: $0.symbol, bps: 1) }
    }

    private var accessibility: String {
        let nav = Fmt.usd(detail?.navPerShareUsd ?? spark.last?.nav)
        let stocks = parts.prefix(4).map { Fmt.ticker($0.symbol) }.joined(separator: ", ")
        return "\(item.symbol), \(subtitle). \(nav) per token, \(ChangeText.spoken(change)). Holds \(stocks)."
    }
}

/// The last card on the list: build your own index, one button (the site's Build card).
struct BuildCard: View {
    let action: () -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Build your own").font(.grotesk(20, .bold, relativeTo: .title3))
            Text("Pick the stocks, set the weights, launch it as one token.").font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
            HStack(spacing: 0) {
                ForEach(0..<4, id: \.self) { _ in
                    Text("+").font(.mono(13)).foregroundStyle(Ink.muted)
                        .frame(maxWidth: .infinity, minHeight: 36)
                        .overlay(Rectangle().strokeBorder(Ink.ink, style: StrokeStyle(lineWidth: 1, dash: [3, 3])))
                }
            }
            .accessibilityHidden(true)
            Button("Build an index →", action: action).buttonStyle(LedgerButtonStyle(solid: false, ink: true, height: 46))
        }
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
