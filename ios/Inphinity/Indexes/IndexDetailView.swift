import SwiftUI
import InphinityKit

/// One index (design canvas D2–D3): ticker and name, NAV per token large with the 24h change, the price chart, the
/// basket as a map, four facts, and two rows that open the description and the full weights. The tab bar hides here;
/// a buy bar takes its place, so the money action stays under the thumb at every scroll position.
struct IndexDetailView: View {
    let address: String
    var openBuy = false

    @Environment(IndexStore.self) private var store
    @Environment(LiveActivityController.self) private var activities
    @State private var detail: IndexDetail?
    @State private var error: String?
    @State private var web: WebLink?
    @State private var refreshes = 0
    @State private var trade: TradeRoute?
    @State private var amount = 50
    @State private var openedBuy = false

    var body: some View {
        let d = detail ?? store.detail(address)
        ScrollView {
            if let d {
                content(d)
            } else if let error {
                Notice(text: error, kind: .alert).padding()
            } else {
                ProgressView().padding(.top, 80).accessibilityLabel("Loading the index")
            }
        }
        .scrollIndicators(.hidden)
        .background(Ink.paper)
        .navigationTitle(d?.symbol ?? "Index")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text(d?.symbol ?? "Index").font(.mono(15, .bold, relativeTo: .headline))
            }
            ToolbarItemGroup(placement: .topBarTrailing) {
                if let d, activities.isAvailable {
                    Button {
                        Task { await activities.toggle(address: d.address, api: store.api) }
                    } label: {
                        Image(systemName: activities.isFollowing(d.address) ? "bell.fill" : "bell")
                    }
                    .accessibilityLabel(activities.isFollowing(d.address) ? "Stop following on the Lock Screen" : "Follow on the Lock Screen")
                }
                ShareLink(item: Inphinity.indexPage(address)) { Image(systemName: "square.and.arrow.up") }
                    .accessibilityLabel("Share the index page")
            }
        }
        .safeAreaInset(edge: .bottom) {
            if let d { BuyBar(detail: d, amount: $amount) { trade = TradeRoute(detail: d, side: .buy, amount: amount) } }
        }
        .task { await load(force: false) }
        .refreshable { await load(force: true) }
        .sensoryFeedback(.success, trigger: refreshes)
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
        .sheet(item: $trade) { r in TradeSheet(detail: r.detail, initialSide: r.side, initialAmount: r.amount.map { String($0) }) }
        .onChange(of: d?.address) { _, _ in openBuyOnce() }
        .onAppear { openBuyOnce() }
    }

    /// The Buy button on an index card lands here with the buy sheet open, once.
    private func openBuyOnce() {
        guard openBuy, !openedBuy, let d = detail ?? store.detail(address), d.status?.buysBlocked == nil else { return }
        openedBuy = true
        trade = TradeRoute(detail: d, side: .buy, amount: amount)
    }

    private func load(force: Bool) async {
        do {
            detail = try await store.loadDetail(address, force: force)
            error = nil
        } catch {
            if detail == nil, store.detail(address) == nil { self.error = "Could not load this index: \(error.localizedDescription)" }
        }
        if force { refreshes += 1 }
    }

    @ViewBuilder
    private func content(_ d: IndexDetail) -> some View {
        let change = store.change(address)
        VStack(alignment: .leading, spacing: 16) {
            // Price
            HStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(d.name == d.symbol ? "\(d.components.count) stocks" : "\(d.name) · \(d.components.count) stocks")
                        .font(.grotesk(13, relativeTo: .subheadline)).foregroundStyle(Ink.muted).lineLimit(1)
                    Text(Fmt.usd(d.navPerShareUsd)).font(.grotesk(46, .bold, relativeTo: .largeTitle)).tracking(-1.6)
                        .monospacedDigit().minimumScaleFactor(0.6).lineLimit(1)
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 4) {
                    ChangeChip(pct: change, size: 12)
                    Text("24h · NAV per token").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(d.symbol). \(Fmt.usd(d.navPerShareUsd)) per token, \(ChangeText.spoken(change))")

            ForEach(statusNotes(d), id: \.self) { Notice(text: $0) }

            NavChartView(address: d.address)

            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    Text("What one token holds").font(.grotesk(15, .bold, relativeTo: .headline))
                    Spacer()
                    Text("sized by share").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
                BasketMap(components: d.components).frame(height: 170)
            }

            FactsGrid(facts: [
                (rebalanceWord(d), rebalanceNote(d)),
                (Fmt.bps(d.feeBps), "fee on each buy and sell"),
                ("Free", "to redeem for the stocks, anytime"),
                (Fmt.usdCompact(d.navUsd), "held in the basket"),
            ])

            VStack(spacing: 8) {
                NavigationLink { IndexAboutPage(detail: d) } label: { FoldRow(title: "About this index", note: "from its creator") }
                NavigationLink { IndexWeightsPage(detail: d) } label: { FoldRow(title: "Weights, prices and how it works", note: nil) }
            }
            .buttonStyle(.plain)

            HStack(spacing: 8) {
                Text("Already hold \(d.symbol)?").font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                Button("Sell") { trade = TradeRoute(detail: d, side: .sell) }.underline()
                Text("·").foregroundStyle(Ink.muted)
                Button("Redeem") { trade = TradeRoute(detail: d, side: .redeem) }.underline()
            }
            .font(.grotesk(14, .bold, relativeTo: .subheadline))
            .foregroundStyle(Ink.ink)
            .frame(minHeight: 44)

            ComplianceFooter()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func rebalanceWord(_ d: IndexDetail) -> String {
        switch d.rebalance?.mode ?? "" {
        case "auto": d.rebalance?.rule == "drift" ? "On drift" : "Monthly"
        case "manual": "Manual"
        case "off": "Off"
        default: "—"
        }
    }

    private func rebalanceNote(_ d: IndexDetail) -> String {
        switch d.rebalance?.mode ?? "" {
        case "auto": "rebalanced back to target, 48h notice"
        case "manual": "rebalanced when the creator proposes"
        case "off": "no rebalancing: weights drift"
        default: "rebalancing"
        }
    }

    private func statusNotes(_ d: IndexDetail) -> [String] {
        var out: [String] = []
        if let b = d.status?.buysBlocked { out.append("Buys are paused: \(b)") }
        if let s = d.status?.sellsBlocked { out.append("Sells are paused: \(s). Redeeming for the basket stays open.") }
        if d.status?.marketOpen == false { out.append("US market is closed: stocks are priced from 24-hour quotes; trades still fill within each stock's off-hours band.") }
        if d.status?.navStale == true { out.append("NAV is stale right now; the last good figure is shown.") }
        return out
    }
}

/// The bar pinned at the bottom of an index page (D2): four quick amounts and one blue button that names the trade.
struct BuyBar: View {
    let detail: IndexDetail
    @Binding var amount: Int
    let buy: () -> Void
    static let amounts = [25, 50, 100, 250]

    var body: some View {
        VStack(spacing: 8) {
            if let paused = detail.status?.buysBlocked {
                Text("Buying is paused: \(paused). Sell and Redeem stay open above.")
                    .font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.loss).frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: 6) {
                    ForEach(Self.amounts, id: \.self) { a in
                        Button("$\(a)") { amount = a }
                            .buttonStyle(ChipStyle(on: amount == a, height: 38))
                            .accessibilityAddTraits(amount == a ? [.isSelected] : [])
                    }
                }
                Button("Buy $\(amount) of \(detail.symbol)", action: buy)
                    .buttonStyle(LedgerButtonStyle(solid: true, height: 50))
            }
        }
        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 8)
        .background(.bar)
        .overlay(alignment: .top) { Hairline() }
        .sensoryFeedback(.selection, trigger: amount)
    }
}

/// A square chip: black when chosen.
struct ChipStyle: ButtonStyle {
    var on: Bool
    var height: CGFloat = 36
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.grotesk(14, .bold, relativeTo: .subheadline))
            .lineLimit(1).minimumScaleFactor(0.8)
            .padding(.horizontal, 8)
            .frame(maxWidth: .infinity, minHeight: height)
            .foregroundStyle(on ? Ink.paper : Ink.ink)
            .background(on ? Ink.ink : Ink.paper)
            .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
            .opacity(configuration.isPressed ? 0.7 : 1)
            .contentShape(Rectangle())
    }
}

/// Facts as big words, two by two (D3).
struct FactsGrid: View {
    let facts: [(String, String)]
    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(stride(from: 0, to: facts.count, by: 2)), id: \.self) { r in
                HStack(spacing: 0) {
                    ForEach(r..<min(r + 2, facts.count), id: \.self) { i in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(facts[i].0).font(.mono(19, .bold, relativeTo: .title3)).lineLimit(1).minimumScaleFactor(0.7)
                            Text(facts[i].1).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                        .padding(12)
                        .overlay(alignment: .trailing) { if i % 2 == 0 { Rectangle().fill(Ink.ink).frame(width: 1) } }
                        .accessibilityElement(children: .combine)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .overlay(alignment: .bottom) { if r + 2 < facts.count { Rectangle().fill(Ink.ink).frame(height: 1) } }
            }
        }
        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
    }
}

/// A full-width row that opens a page: title, a muted note, and a chevron.
struct FoldRow: View {
    let title: String
    let note: String?
    var body: some View {
        HStack {
            Text(title).font(.grotesk(15, .bold, relativeTo: .subheadline))
            Spacer()
            if let note { Text(note).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted) }
            Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold))
        }
        .foregroundStyle(Ink.ink)
        .padding(.horizontal, 14)
        .frame(minHeight: 48)
        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
        .contentShape(Rectangle())
    }
}

/// "About this index": the creator's own description, who made it, and links (pushed from D3).
struct IndexAboutPage: View {
    let detail: IndexDetail
    @State private var web: WebLink?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("From its creator, not Inphinity").font(.grotesk(12, .bold, relativeTo: .caption)).foregroundStyle(Ink.muted)
                Text(detail.description?.isEmpty == false ? detail.description! : "The creator hasn't written a description.")
                    .font(.grotesk(16, relativeTo: .body)).fixedSize(horizontal: false, vertical: true)
                Hairline(dashed: true).opacity(0.4)
                KVRow(key: "Creator", value: Address.short(detail.creator ?? ""))
                KVRow(key: "Contract", value: Address.short(detail.address))
                if let c = detail.createdAt { KVRow(key: "Created", value: String(c.prefix(10))) }
                Button("View the contract on Basescan ↗") { web = WebLink(url: Inphinity.explorerAddress(detail.address)) }
                    .buttonStyle(LedgerButtonStyle(solid: false))
                Button("Open on inphinity.trade ↗") { web = WebLink(url: Inphinity.indexPage(detail.address)) }
                    .buttonStyle(LedgerButtonStyle(solid: false))
                Text("Created on Bankr's index-token contracts. A listing is not a recommendation; Inphinity does not review or vouch for any index or its creator. An index token gives no rights in the companies in its basket.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                ComplianceFooter()
            }
            .padding(16)
        }
        .background(Ink.paper)
        .navigationTitle("About \(detail.symbol)")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
    }
}

/// "Weights, prices and how it works": the full table and the rules (pushed from D3).
struct IndexWeightsPage: View {
    let detail: IndexDetail

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                BasketView(components: detail.components)
                VStack(alignment: .leading, spacing: 0) {
                    LedgerHeader(title: "How this index works")
                    KVRow(key: "Rebalancing", value: rebalance, mono: false)
                    KVRow(key: "Fee per trade", value: Fmt.bps(detail.feeBps))
                    if let f = detail.fees {
                        KVRow(key: "Fee split", value: "Bankr \(Fmt.bps(f.bankrBps)) · creator \(Fmt.bps(f.creatorBps)) · holders \(Fmt.bps(f.holdersBps))")
                    }
                    KVRow(key: "Strength", value: Fmt.usdCompact(detail.strengthUsd))
                    KVRow(key: "Held in the basket", value: Fmt.usdCompact(detail.navUsd))
                }
                Text("Strength is the largest trade the basket takes at 2% price impact. Rebalances are announced 48 hours ahead and trade through public auctions.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                ComplianceFooter()
            }
            .padding(16)
        }
        .background(Ink.paper)
        .navigationTitle("Weights")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
    }

    private var rebalance: String {
        switch detail.rebalance?.mode ?? "" {
        case "auto": "Auto" + (detail.rebalance?.rule.map { ", \($0)" } ?? "")
        case "manual": "Manual (creator)"
        case "off": "Off (weights drift)"
        default: "—"
        }
    }
}

/// The basket: blocks sized by target weight, then a row per stock with target vs current weight and price.
struct BasketView: View {
    let components: [IndexComponent]

    var body: some View {
        let sorted = components.sorted { $0.targetBps > $1.targetBps }
        VStack(alignment: .leading, spacing: 12) {
            LedgerHeader(title: "Basket", trailing: "\(components.count) stocks")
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

/// The basket as a map (D2): a block per stock sized by its current share, largest first in one to three rows, each
/// row as tall as the share it holds; shades run ink to paper by size (`Ink.mapShade`), with ticker, share and price.
struct BasketMap: View {
    let components: [IndexComponent]

    var body: some View {
        let list = components.filter { $0.currentBps > 0 }.sorted { $0.currentBps > $1.currentBps }
        let rows = Self.rows(list.map(\.currentBps))
        let total = CGFloat(max(1, list.reduce(0) { $0 + $1.currentBps }))
        GeometryReader { geo in
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { r, range in
                    let rowBps = CGFloat(list[range].reduce(0) { $0 + $1.currentBps })
                    HStack(spacing: 0) {
                        ForEach(Array(range), id: \.self) { i in
                            block(list[i], index: i, count: list.count)
                                .frame(width: geo.size.width * CGFloat(list[i].currentBps) / max(1, rowBps))
                                .overlay(alignment: .trailing) { if i != range.upperBound - 1 { Rectangle().fill(Ink.ink).frame(width: 1) } }
                        }
                    }
                    .frame(height: geo.size.height * rowBps / total)
                    .overlay(alignment: .bottom) { if r < rows.count - 1 { Rectangle().fill(Ink.ink).frame(height: 1) } }
                }
            }
        }
        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Basket: " + list.map { "\(Fmt.ticker($0.symbol)) \(Fmt.bps($0.currentBps))" }.joined(separator: ", "))
    }

    /// Splits the shares into rows: one for 3 stocks or fewer, two up to 8, three above (the web's BasketMap).
    static func rows(_ bps: [Int]) -> [Range<Int>] {
        guard !bps.isEmpty else { return [] }
        let want = bps.count <= 3 ? 1 : bps.count <= 8 ? 2 : 3
        let total = Double(bps.reduce(0, +))
        var out: [Range<Int>] = []
        var start = 0, acc = 0.0
        for i in bps.indices {
            acc += Double(bps[i])
            if out.count < want - 1, acc >= total / Double(want) * Double(out.count + 1) {
                out.append(start..<(i + 1)); start = i + 1
            }
        }
        if start < bps.count { out.append(start..<bps.count) }
        return out
    }

    private func block(_ c: IndexComponent, index: Int, count: Int) -> some View {
        let shade = Ink.mapShade(index, of: count)
        return ZStack(alignment: .topLeading) {
            Rectangle().fill(shade.fill)
            VStack(alignment: .leading) {
                Text(Fmt.ticker(c.symbol)).font(.mono(13, .bold))
                Spacer(minLength: 0)
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(Fmt.bps(c.currentBps)).font(.mono(16, .bold))
                    Spacer(minLength: 0)
                    Text(Fmt.usd(c.priceUsd)).font(.mono(10.5)).opacity(0.75)
                }
            }
            .foregroundStyle(shade.text)
            .padding(8)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
        }
    }
}

/// Which trade sheet to open, and on which side.
struct TradeRoute: Identifiable {
    let detail: IndexDetail
    let side: Trade.Side
    /// A dollar amount to pre-fill for a buy (the buy bar's chip, or the Feed's bet).
    var amount: Int? = nil
    var id: String { detail.address + side.rawValue + String(amount ?? 0) }
}
