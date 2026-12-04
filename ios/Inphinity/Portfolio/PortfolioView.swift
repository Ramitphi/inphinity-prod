import SwiftUI
import InphinityKit

/// The Portfolio tab (design canvas D9–D10): the connected wallet's index positions (DECISIONS §46), or, with no
/// wallet connected, a watch-only address the user pastes or scans, kept on this device (UserDefaults; DECISIONS §45).
/// The total large, P&L as chips, where the money sits as one bar, spare USDC, then a card per holding with Buy, Sell
/// and Redeem. Positions and average-cost P&L come from `/api/pnl`; the connected wallet also gets its creator fees.
struct PortfolioView: View {
    @Environment(IndexStore.self) private var store
    @Environment(WalletStore.self) private var wallet
    @Environment(AppRouter.self) private var router
    @AppStorage("portfolio.wallet") private var watched = ""
    @State private var pnl: PnlResponse?
    @State private var error: String?
    @State private var loading = false
    @State private var refreshes = 0
    @State private var web: WebLink?
    @State private var trade: TradeRoute?
    @State private var usdc: BigUInt?

    private let rpc = RPCClient()

    var body: some View {
        Group {
            if let address = wallet.account ?? Address.normalized(watched) {
                positions(address)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Your indexes, in one place.").font(.grotesk(26, .bold, relativeTo: .largeTitle)).tracking(-0.8)
                            Text("Connect the wallet you trade with to see what you hold, your P&L, and to buy, sell or redeem.")
                                .font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                        }
                        WalletBar()
                        HStack(spacing: 8) {
                            Rectangle().fill(Ink.ink.opacity(0.3)).frame(height: 1)
                            Text("or watch a wallet").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted).fixedSize()
                            Rectangle().fill(Ink.ink.opacity(0.3)).frame(height: 1)
                        }
                    }
                    .padding(16)
                    WalletEntryView { watched = $0 }
                }
                .scrollIndicators(.hidden)
            }
        }
        .background(Ink.paper)
        .navigationTitle("Portfolio")
        .navigationBarTitleDisplayMode(.inline)
        .appearanceToolbar()
        .navigationDestination(for: IndexRoute.self) { IndexDetailView(address: $0.address, openBuy: $0.openBuy) }
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
        .sheet(item: $trade, onDismiss: { if let a = wallet.account { Task { await load(a, refreshIndexes: false) } } }) { r in
            TradeSheet(detail: r.detail, initialSide: r.side, initialAmount: r.amount.map { String($0) })
        }
        .sensoryFeedback(.success, trigger: refreshes)
    }

    private func positions(_ address: String) -> some View {
        let valued = PnlMath.held((pnl?.positions ?? []).map { ValuedPosition(position: $0, navPerShare: store.navPerShare($0.vault)) })
        let totals = PnlMath.totals(valued)
        let trading = wallet.account == address
        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if wallet.isConnected {
                    WalletBar()
                } else {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("WATCHING").font(.grotesk(11, .bold, relativeTo: .caption2)).tracking(0.8).foregroundStyle(Ink.muted)
                            Text(Address.short(address)).font(.mono(16, .medium))
                                .accessibilityLabel("Wallet ending \(address.suffix(4))")
                        }
                        Spacer()
                        Menu {
                            Button("Connect a wallet", systemImage: "link") { self.wallet.connect() }
                            Button("Change wallet", systemImage: "arrow.left.arrow.right") { watched = ""; pnl = nil }
                            Button("View on Basescan", systemImage: "safari") { web = WebLink(url: Inphinity.explorerAddress(address)) }
                            Button("Forget this wallet", systemImage: "trash", role: .destructive) { watched = ""; pnl = nil }
                        } label: {
                            Text("•••").font(.mono(14, .bold)).frame(width: 34, height: 34).overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
                        }
                        .foregroundStyle(Ink.ink)
                        .accessibilityLabel("Wallet options")
                    }
                }

                // Total and P&L
                VStack(alignment: .leading, spacing: 8) {
                    Text("In stock indexes, at NAV").font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                    Text(Fmt.usd(totals.valueUsd)).font(.grotesk(44, .bold, relativeTo: .largeTitle)).tracking(-1.4)
                        .monospacedDigit().minimumScaleFactor(0.6).lineLimit(1)
                    HStack(spacing: 6) {
                        pnlChip("Unrealised", usd: totals.costUsd > 0 ? totals.unrealisedUsd : nil, pct: totals.unrealisedPct)
                        pnlChip("Realised", usd: pnl == nil ? nil : totals.realisedUsd, pct: nil)
                    }
                }
                .accessibilityElement(children: .combine)

                if valued.count > 1, totals.valueUsd > 0 {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Where it sits").font(.grotesk(13, .bold, relativeTo: .footnote))
                        BasketBar(parts: valued.sorted { ($0.valueUsd ?? 0) > ($1.valueUsd ?? 0) }.map {
                            .init(symbol: $0.position.symbol, bps: Int(($0.valueUsd ?? 0) / totals.valueUsd * 10_000), note: Fmt.usdCompact($0.valueUsd))
                        }, height: 40)
                    }
                }

                if trading, let usdc {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("USDC ready to invest").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                            Text("$\(Fmt.tokenUnits(usdc, decimals: Bankr.usdcDecimals))").font(.mono(18, .bold))
                        }
                        Spacer()
                        Button("Buy an index") { router.tab = .indexes }
                            .buttonStyle(LedgerButtonStyle(solid: false, height: 40)).frame(width: 140)
                    }
                    .padding(12)
                    .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
                }

                if pnl?.caughtUp == false {
                    Notice(text: "Inphinity's trade history is still catching up; P&L may be incomplete for a few minutes.")
                }
                if let error { Notice(text: "Could not load positions: \(error). Pull to try again.", kind: .alert) }

                if trading { CreatorFeesCard(account: address) }

                LedgerHeader(title: "Holdings", trailing: pnl.map { _ in "\(valued.count)" })
                if loading, pnl == nil { ProgressView().frame(maxWidth: .infinity) }
                if let pnl, valued.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(pnl.positions.isEmpty ? "No stock-index trades from this wallet yet." : "This wallet has sold all its index tokens. Realised P&L is above.")
                            .font(.grotesk(15, relativeTo: .body)).foregroundStyle(Ink.muted)
                        Button("See the indexes") { router.tab = .indexes }.buttonStyle(LedgerButtonStyle(solid: false))
                    }
                }
                ForEach(valued) { v in
                    HoldingCard(v: v, detail: store.detail(v.position.vault), trading: trading) { side in
                        if let d = store.detail(v.position.vault) { trade = TradeRoute(detail: d, side: side) }
                    }
                    .ledgerCard()
                }

                Button { web = WebLink(url: Inphinity.portfolioPage) } label: { Text("Open on inphinity.trade ↗") }
                    .buttonStyle(LedgerButtonStyle(solid: false))

                Text("\(trading ? "Your wallet app signs every transaction." : "Watch-only: connect a wallet to trade.") P&L uses average cost, read from the wallet's trades on Base: the USDC paid or received\(totals.estimated ? "; * marks moves not paid in USDC, valued at NAV at the time" : ""). A position whose history is incomplete shows no P&L. The address stays on this device and is sent only to inphinity.trade to read its public positions.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                ComplianceFooter()
            }
            .padding(16)
        }
        .scrollIndicators(.hidden)
        .background(Ink.canvas)
        .refreshable { await load(address, refreshIndexes: true) }
        .task(id: address) { await load(address, refreshIndexes: false) }
    }

    private func pnlChip(_ label: String, usd: Double?, pct: Double?) -> some View {
        HStack(spacing: 5) {
            Text(label).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
            Text(Fmt.usdSigned(usd) + (pct.map { " (\(Fmt.pct($0)))" } ?? "")).font(.mono(13, .bold)).foregroundStyle(Ink.change(usd))
        }
        .padding(.horizontal, 8).frame(minHeight: 28)
        .background(Ink.changeWash(usd))
        .overlay(Rectangle().strokeBorder(usd == nil || usd == 0 ? Ink.ink : Ink.change(usd), lineWidth: 1))
    }

    private func load(_ address: String, refreshIndexes: Bool) async {
        loading = true
        defer { loading = false }
        if refreshIndexes { await store.refresh() } else { await store.loadIfNeeded() }
        do {
            pnl = try await store.api.pnl(wallet: address)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
        if wallet.account == address {
            usdc = try? await rpc.read(Bankr.erc20BalanceOf, at: Bankr.usdc, [.address(address)]).first?.uint
        } else {
            usdc = nil
        }
        // Prices and baskets for every held index (one Bankr no longer lists, say).
        for p in pnl?.positions ?? [] where store.detail(p.vault) == nil {
            _ = try? await store.loadDetail(p.vault)
        }
        if refreshIndexes { refreshes += 1 }
    }
}

/// One holding (D9): the position row, its basket bar, then Buy more (ink), Sell and Redeem — or Open when watching.
struct HoldingCard: View {
    let v: ValuedPosition
    let detail: IndexDetail?
    let trading: Bool
    let trade: (Trade.Side) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            NavigationLink(value: IndexRoute(address: v.position.vault)) { PositionRow(v: v) }.buttonStyle(.plain)
            if let detail {
                BasketBar(parts: detail.components.filter { $0.targetBps > 0 }.sorted { $0.targetBps > $1.targetBps }.map { .init(symbol: $0.symbol, bps: $0.targetBps) },
                          height: 30)
            }
            if trading, detail != nil {
                HStack(spacing: 6) {
                    Button("Buy") { trade(.buy) }.buttonStyle(LedgerButtonStyle(solid: false, ink: true, height: 42))
                        .disabled(detail?.status?.buysBlocked != nil)
                    Button("Sell") { trade(.sell) }.buttonStyle(LedgerButtonStyle(solid: false, height: 42))
                    Button("Redeem") { trade(.redeem) }.buttonStyle(LedgerButtonStyle(solid: false, height: 42))
                }
            } else {
                NavigationLink(value: IndexRoute(address: v.position.vault)) { Text("Open \(v.position.symbol) →") }
                    .buttonStyle(LedgerButtonStyle(solid: false, height: 42))
            }
        }
    }
}

struct PositionRow: View {
    let v: ValuedPosition

    var body: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 2) {
                Text(v.position.symbol).font(.grotesk(17, .bold, relativeTo: .headline))
                Text("\(Fmt.units(v.shares)) tokens · \(Fmt.usd(v.navPerShare)) each").font(.mono(12, relativeTo: .caption))
                    .foregroundStyle(Ink.muted)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(Fmt.usd(v.valueUsd)).font(.mono(16, .medium)).monospacedDigit()
                if v.position.incomplete {
                    Text("history incomplete").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                } else {
                    HStack(spacing: 4) {
                        Text(Fmt.usdSigned(v.unrealisedUsd) + (v.position.estimated ? "*" : ""))
                        if let pct = v.unrealisedPct { Text("(\(Fmt.pct(pct)))") }
                    }
                    .font(.mono(12, relativeTo: .caption))
                    .foregroundStyle(Ink.change(v.unrealisedUsd))
                }
            }
        }
        .foregroundStyle(Ink.ink)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibility)
        .accessibilityHint("Opens the index")
    }

    private var accessibility: String {
        let pnl = v.position.incomplete ? "history incomplete" : "unrealised \(Fmt.usdSigned(v.unrealisedUsd))"
        return "\(v.position.symbol): \(Fmt.units(v.shares)) tokens worth \(Fmt.usd(v.valueUsd)), \(pnl). Cost \(Fmt.usd(v.position.costUsd))."
    }
}
