import SwiftUI
import InphinityKit

/// The Portfolio tab: the connected wallet's index positions (DECISIONS §46), or, with no wallet connected, a
/// watch-only address the user pastes or scans, kept on this device (UserDefaults; DECISIONS §45). Positions and
/// average-cost P&L come from `/api/pnl`; the connected wallet also gets its creator fees and a claim.
struct PortfolioView: View {
    @Environment(IndexStore.self) private var store
    @Environment(WalletStore.self) private var wallet
    @AppStorage("portfolio.wallet") private var watched = ""
    @State private var pnl: PnlResponse?
    @State private var error: String?
    @State private var loading = false
    @State private var refreshes = 0
    @State private var web: WebLink?

    var body: some View {
        Group {
            if let address = wallet.account ?? Address.normalized(watched) {
                positions(address)
            } else {
                VStack(spacing: 0) {
                    VStack(alignment: .leading, spacing: 12) {
                        WalletBar()
                        Text("Or watch any wallet without connecting:").font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                    }
                    .padding(16)
                    WalletEntryView { watched = $0 }
                }
            }
        }
        .background(Ink.paper)
        .navigationTitle("Portfolio")
        .navigationBarTitleDisplayMode(.inline)
        .appearanceToolbar()
        .navigationDestination(for: IndexRoute.self) { IndexDetailView(address: $0.address) }
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
        .sensoryFeedback(.success, trigger: refreshes)
    }

    private func positions(_ address: String) -> some View {
        let valued = PnlMath.held((pnl?.positions ?? []).map { ValuedPosition(position: $0, navPerShare: store.navPerShare($0.vault)) })
        let totals = PnlMath.totals(valued)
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
                        Image(systemName: "ellipsis.circle").font(.title3)
                    }
                    .accessibilityLabel("Wallet options")
                }
                }

                // Totals
                VStack(alignment: .leading, spacing: 4) {
                    Text(Fmt.usd(totals.valueUsd)).font(.mono(34, .bold, relativeTo: .largeTitle)).monospacedDigit()
                    Text("in stock indexes, at NAV").font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                }
                .accessibilityElement(children: .combine)
                Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 10) {
                    GridRow {
                        pnlFact("Unrealised", usd: totals.costUsd > 0 ? totals.unrealisedUsd : nil, pct: totals.unrealisedPct)
                        pnlFact("Realised", usd: pnl == nil ? nil : totals.realisedUsd, pct: nil)
                    }
                }

                if pnl?.caughtUp == false {
                    Notice(text: "Inphinity's trade history is still catching up; P&L may be incomplete for a few minutes.")
                }
                if let error { Notice(text: "Could not load positions: \(error). Pull to try again.", kind: .alert) }

                if wallet.account == address { CreatorFeesCard(account: address) }

                LedgerHeader(title: "Holdings", trailing: pnl.map { _ in "\(valued.count)" })
                if loading, pnl == nil { ProgressView().frame(maxWidth: .infinity) }
                if let pnl, valued.isEmpty {
                    Text(pnl.positions.isEmpty ? "No stock-index trades from this wallet yet." : "This wallet has sold all its index tokens. Realised P&L is above.")
                        .font(.grotesk(15, relativeTo: .body)).foregroundStyle(Ink.muted)
                }
                ForEach(valued) { v in
                    NavigationLink(value: IndexRoute(address: v.position.vault)) { PositionRow(v: v) }
                        .buttonStyle(LedgerCardButtonStyle())
                }

                Button { web = WebLink(url: Inphinity.portfolioPage) } label: {
                    Label("Open on inphinity.trade", systemImage: "arrow.up.right.square")
                }
                .buttonStyle(LedgerButtonStyle(solid: false))

                Text("\(wallet.isConnected ? "Open an index to sell or redeem; your wallet app signs every transaction." : "Watch-only: connect a wallet to trade.") P&L uses average cost, read from the wallet's trades on Base: the USDC paid or received\(totals.estimated ? "; * marks moves not paid in USDC, valued at NAV at the time" : ""). A position whose history is incomplete shows no P&L. The address stays on this device and is sent only to inphinity.trade to read its public positions.")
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

    private func pnlFact(_ label: String, usd: Double?, pct: Double?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label.uppercased()).font(.grotesk(11, .medium, relativeTo: .caption2)).tracking(0.6).foregroundStyle(Ink.muted)
            HStack(spacing: 6) {
                Text(Fmt.usdSigned(usd)).font(.mono(16, .medium)).foregroundStyle(Ink.change(usd)).monospacedDigit()
                if let pct { Text("(\(Fmt.pct(pct)))").font(.mono(13)).foregroundStyle(Ink.change(pct)) }
            }
        }
        .accessibilityElement(children: .combine)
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
        // Prices for any index the list doesn't have (an index Bankr no longer lists, say).
        for p in pnl?.positions ?? [] where store.navPerShare(p.vault) == nil {
            _ = try? await store.loadDetail(p.vault)
        }
        if refreshIndexes { refreshes += 1 }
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
