import SwiftUI
import InphinityKit

/// One index: NAV per token and 24h change, the price chart, four facts, the basket, and the way to trade it
/// (inphinity.trade in an in-app Safari view: no signing in the app in v1).
struct IndexDetailView: View {
    let address: String

    @Environment(IndexStore.self) private var store
    @Environment(LiveActivityController.self) private var activities
    @State private var detail: IndexDetail?
    @State private var error: String?
    @State private var web: WebLink?
    @State private var refreshes = 0
    @State private var trade: TradeRoute?

    var body: some View {
        ScrollView {
            if let d = detail ?? store.detail(address) {
                content(d)
            } else if let error {
                Notice(text: error, kind: .alert).padding()
            } else {
                ProgressView().padding(.top, 80).accessibilityLabel("Loading the index")
            }
        }
        .background(Ink.paper)
        .navigationTitle(detail?.symbol ?? store.detail(address)?.symbol ?? "Index")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ShareLink(item: Inphinity.indexPage(address)) { Image(systemName: "square.and.arrow.up") }
                    .accessibilityLabel("Share the index page")
            }
        }
        .task { await load(force: false) }
        .refreshable { await load(force: true) }
        .sensoryFeedback(.success, trigger: refreshes)
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
        .sheet(item: $trade) { r in TradeSheet(detail: r.detail, initialSide: r.side) }
    }

    private func load(force: Bool) async {
        do {
            detail = try await store.loadDetail(address, force: force)
            error = nil
        } catch {
            if detail == nil { self.error = "Could not load this index: \(error.localizedDescription)" }
        }
        if force { refreshes += 1 }
    }

    @ViewBuilder
    private func content(_ d: IndexDetail) -> some View {
        let change = store.change(address)
        VStack(alignment: .leading, spacing: 20) {
            // Price
            VStack(alignment: .leading, spacing: 4) {
                Text(d.name == d.symbol ? "\(d.components.count) tokenized stocks" : "\(d.name) · \(d.components.count) tokenized stocks")
                    .font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(Fmt.usd(d.navPerShareUsd)).font(.mono(36, .bold, relativeTo: .largeTitle)).monospacedDigit()
                    ChangeText(pct: change, size: 17)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(Fmt.usd(d.navPerShareUsd)) per token, \(ChangeText.spoken(change))")
                Text("NAV per token · 24h").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
            }

            ForEach(statusNotes(d), id: \.self) { Notice(text: $0) }

            NavChartView(address: d.address)

            // Trade, from the connected wallet (DECISIONS §46); the website stays one tap away.
            VStack(spacing: 10) {
                HStack(spacing: 8) {
                    Button { trade = TradeRoute(detail: d, side: .buy) } label: { Text("Buy") }
                        .buttonStyle(LedgerButtonStyle(solid: true))
                    Button { trade = TradeRoute(detail: d, side: .sell) } label: { Text("Sell") }
                        .buttonStyle(LedgerButtonStyle(solid: false))
                    Button { trade = TradeRoute(detail: d, side: .redeem) } label: { Text("Redeem") }
                        .buttonStyle(LedgerButtonStyle(solid: false))
                }
                .accessibilityHint("Opens the trade sheet; your own wallet app signs")
                Button { web = WebLink(url: Inphinity.indexPage(d.address)) } label: {
                    Label("Open on inphinity.trade", systemImage: "arrow.up.right.square")
                }
                .font(.grotesk(14, .medium, relativeTo: .subheadline))

                if activities.isAvailable {
                    Button {
                        Task { await activities.toggle(address: d.address, api: store.api) }
                    } label: {
                        Label(activities.isFollowing(d.address) ? "Stop following on Lock Screen" : "Follow on Lock Screen",
                              systemImage: activities.isFollowing(d.address) ? "bell.slash" : "bell.badge")
                    }
                    .buttonStyle(LedgerButtonStyle(solid: false))
                }
                Text("You buy, sell and redeem from your own wallet; the app prepares each transaction and your wallet app signs it. Not available to US persons.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
            }

            // Facts
            VStack(alignment: .leading, spacing: 12) {
                LedgerHeader(title: "Facts")
                Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 14) {
                    GridRow {
                        Fact(label: "Held in the basket", value: Fmt.usdCompact(d.navUsd))
                        Fact(label: "Fee per trade", value: Fmt.bps(d.feeBps))
                    }
                    GridRow {
                        Fact(label: "Rebalancing", value: rebalance(d), mono: false)
                        Fact(label: "Strength", value: Fmt.usdCompact(d.strengthUsd))
                    }
                }
                if let f = d.fees {
                    Text("Fee split: \(Fmt.bps(f.bankrBps)) Bankr · \(Fmt.bps(f.creatorBps)) creator · \(Fmt.bps(f.holdersBps)) holders. Strength is the largest trade the basket takes at 2% price impact.")
                        .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
            }

            BasketView(components: d.components)

            VStack(alignment: .leading, spacing: 6) {
                Text("Created by \(Address.short(d.creator ?? "")) on Bankr's index-token contracts. A listing is not a recommendation; Inphinity does not review or vouch for any index or its creator. An index token gives no rights in the companies in its basket.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                Button("View the contract on Basescan") { web = WebLink(url: Inphinity.explorerAddress(d.address)) }
                    .font(.grotesk(13, .medium, relativeTo: .footnote))
                ComplianceFooter()
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func rebalance(_ d: IndexDetail) -> String {
        switch d.rebalance?.mode ?? "" {
        case "auto": "Auto" + (d.rebalance?.rule.map { ", \($0)" } ?? "")
        case "manual": "Manual (creator)"
        case "off": "Off (weights drift)"
        default: "—"
        }
    }

    private func statusNotes(_ d: IndexDetail) -> [String] {
        var out: [String] = []
        if let b = d.status?.buysBlocked { out.append("Buys are paused: \(b)") }
        if let s = d.status?.sellsBlocked { out.append("Sells are paused: \(s). Redeeming for the basket stays open.") }
        if d.status?.marketOpen == false { out.append("US market is closed: some stocks only trade in market hours, so buys and sells may fail until it opens.") }
        if d.status?.navStale == true { out.append("NAV is stale right now; the last good figure is shown.") }
        return out
    }
}

/// The basket: blocks sized by target weight, then a row per stock with target vs current weight and price.
struct BasketView: View {
    let components: [IndexComponent]

    var body: some View {
        let sorted = components.sorted { $0.targetBps > $1.targetBps }
        VStack(alignment: .leading, spacing: 12) {
            LedgerHeader(title: "Basket", trailing: "\(components.count) stocks")
            BasketMap(components: sorted).frame(height: 132)
            VStack(spacing: 0) {
                HStack {
                    Text("Stock").frame(maxWidth: .infinity, alignment: .leading)
                    Text("Target").frame(width: 64, alignment: .trailing)
                    Text("Now").frame(width: 64, alignment: .trailing)
                    Text("Price").frame(width: 84, alignment: .trailing)
                }
                .font(.grotesk(11, .medium, relativeTo: .caption2)).foregroundStyle(Ink.muted)
                .padding(.bottom, 6)
                .accessibilityHidden(true)
                ForEach(sorted) { c in
                    Hairline(dashed: true).opacity(0.4)
                    HStack {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(Fmt.ticker(c.symbol)).font(.mono(14, .bold))
                            Text(c.name).font(.grotesk(11, relativeTo: .caption2)).foregroundStyle(Ink.muted).lineLimit(1)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        Text(Fmt.bps(c.targetBps)).frame(width: 64, alignment: .trailing)
                        Text(Fmt.bps(c.currentBps)).frame(width: 64, alignment: .trailing).foregroundStyle(Ink.muted)
                        Text(Fmt.usd(c.priceUsd)).frame(width: 84, alignment: .trailing)
                    }
                    .font(.mono(13))
                    .monospacedDigit()
                    .padding(.vertical, 8)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(c.name), \(Fmt.ticker(c.symbol)). Target \(Fmt.bps(c.targetBps)), now \(Fmt.bps(c.currentBps)), price \(Fmt.usd(c.priceUsd)).")
                }
            }
            Text("Tokenized stocks issued by Coinbase on Base; prices from Chainlink or Bankr-signed feeds. Weights drift between rebalances.")
                .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
        }
    }
}

/// The basket as a map: the biggest holding takes a column, the rest split the remaining width in rows of two
/// (a simple treemap that stays legible for 2–20 stocks).
struct BasketMap: View {
    let components: [IndexComponent]

    var body: some View {
        GeometryReader { geo in
            let total = CGFloat(max(1, components.reduce(0) { $0 + $1.targetBps }))
            let first = components.first
            let rest = Array(components.dropFirst())
            let firstW = first.map { geo.size.width * CGFloat($0.targetBps) / total } ?? 0
            HStack(spacing: 2) {
                if let first { block(first, index: 0).frame(width: max(40, firstW - 2)) }
                VStack(spacing: 2) {
                    ForEach(Array(stride(from: 0, to: rest.count, by: 2)), id: \.self) { i in
                        let pair = Array(rest[i..<min(i + 2, rest.count)])
                        let pairBps = CGFloat(pair.reduce(0) { $0 + $1.targetBps })
                        let restBps = CGFloat(max(1, rest.reduce(0) { $0 + $1.targetBps }))
                        HStack(spacing: 2) {
                            ForEach(Array(pair.enumerated()), id: \.element.id) { j, c in
                                block(c, index: i + j + 1)
                                    .frame(width: max(24, (geo.size.width - firstW - 2) * CGFloat(c.targetBps) / max(1, pairBps) - 2))
                            }
                        }
                        .frame(height: max(18, geo.size.height * pairBps / restBps - 2))
                    }
                }
            }
        }
        .accessibilityHidden(true)
    }

    private func block(_ c: IndexComponent, index: Int) -> some View {
        ZStack(alignment: .topLeading) {
            Rectangle().fill(BasketBar.shade(index))
            VStack(alignment: .leading, spacing: 0) {
                Text(Fmt.ticker(c.symbol)).font(.mono(11, .bold))
                Text(Fmt.bps(c.targetBps)).font(.mono(10))
            }
            .foregroundStyle(Ink.paper)
            .padding(4)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
        }
    }
}

/// Which trade sheet to open, and on which side.
struct TradeRoute: Identifiable {
    let detail: IndexDetail
    let side: Trade.Side
    var id: String { detail.address + side.rawValue }
}
