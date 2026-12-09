import SwiftUI
import InphinityKit

/// The Stocks tab (design canvas D8; it takes About's place, which moved to the ••• menu): every tokenized stock
/// Bankr allows in an index, with how deep its pool is and which live indexes hold it. Build starts a new index in
/// Create with that stock picked.
struct StocksView: View {
    @Environment(IndexStore.self) private var store
    @Environment(AppRouter.self) private var router
    @State private var stocks: [EligibleComponent] = []
    @State private var error: String?
    @State private var loading = false
    @State private var query = ""

    private let bankr = BankrAPI()

    var body: some View {
        let baskets = store.baskets
        let shown = stocks.filter { s in
            query.isEmpty || Fmt.ticker(s.symbol).localizedCaseInsensitiveContains(query) || s.name.localizedCaseInsensitiveContains(query)
        }
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("The stocks you can index.").font(.grotesk(26, .bold, relativeTo: .largeTitle)).tracking(-0.8)
                    Text(stocks.isEmpty ? "Tokenized stocks Bankr allows in indexes" : "\(stocks.count) tokenized stocks Bankr allows in indexes, live on Base")
                        .font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                }
                if let error, stocks.isEmpty { Notice(text: "Could not load the stocks: \(error). Pull to try again.", kind: .alert) }
                if loading, stocks.isEmpty { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }

                VStack(spacing: 0) {
                    ForEach(Array(shown.enumerated()), id: \.element.id) { i, s in
                        let holders = baskets.filter { b in b.weights.keys.contains { $0.lowercased() == s.symbol.lowercased() } }
                        StockRow(stock: s, holders: holders.map(\.symbol)) {
                            router.startCreate(CreateHandoff(weights: [(symbol: s.symbol, bps: 10_000)]))
                        }
                        .overlay(alignment: .bottom) { if i < shown.count - 1 { Hairline(dashed: true).opacity(0.35) } }
                    }
                }
                .padding(.horizontal, 12)
                .background(Ink.paper)
                .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))

                Text("Depth 2% is the largest trade a stock's pool takes at 2% price impact. Bankr picks which stocks can go in an index from pool liquidity and price sources. A listing is not a recommendation, and a tokenized stock gives no rights in the company.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                ComplianceFooter()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .scrollIndicators(.hidden)
        .background(Ink.canvas)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "Ticker or company")
        .navigationTitle("Stocks")
        .navigationBarTitleDisplayMode(.inline)
        .appearanceToolbar()
        .task { if stocks.isEmpty { await load() } }
        .refreshable { await load() }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        await store.loadIfNeeded()
        do {
            stocks = try await bankr.stockComponents().filter(\.eligible)
                .sorted { ($0.depth2PctUsd ?? 0) > ($1.depth2PctUsd ?? 0) }
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// One stock: ticker and name, pool depth, the indexes that hold it, and Build.
struct StockRow: View {
    let stock: EligibleComponent
    let holders: [String]
    let build: () -> Void

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(Fmt.ticker(stock.symbol)).font(.mono(16, .bold, relativeTo: .headline))
                    Text(CreateRules.shortName(stock.name)).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted).lineLimit(1)
                }
                Text("Depth 2% \(Fmt.usdCompact(stock.depth2PctUsd))" + (holders.isEmpty ? " · in no index yet" : " · in \(holders.prefix(3).joined(separator: ", "))\(holders.count > 3 ? " +\(holders.count - 3)" : "")"))
                    .font(.mono(11, relativeTo: .caption)).foregroundStyle(Ink.muted).lineLimit(1).minimumScaleFactor(0.8)
            }
            Spacer(minLength: 6)
            Button("Build →", action: build)
                .buttonStyle(LedgerButtonStyle(solid: false, height: 36)).frame(width: 88)
                .accessibilityLabel("Build an index with \(Fmt.ticker(stock.symbol))")
        }
        .padding(.vertical, 10)
        .accessibilityElement(children: .contain)
    }
}
