import SwiftUI
import InphinityKit

/// Buy, sell or redeem an index from the connected wallet (design canvas D4): the web's Trade box
/// (src/components/Trade.tsx) made native — side, amount with quick picks, where the money goes, the numbers, one button.
/// InphinityKit plans the steps (exact Permit2 approvals, a fresh V4Quoter quote, 1% slippage) and sends each one
/// simulated first, with the Builder Code and gas = estimate + 35%. Buy needs the eligibility gate; Sell and Redeem
/// are open everywhere.
struct TradeSheet: View {
    let detail: IndexDetail
    var initialSide: Trade.Side = .buy
    /// Dollars to pre-fill for a buy (the index page's buy bar, or the Feed's bet).
    var initialAmount: String? = nil

    @Environment(WalletStore.self) private var wallet
    @Environment(EligibilityStore.self) private var eligibility
    @Environment(IndexStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var side: Trade.Side = .buy
    @State private var amountText = ""
    @State private var balance: BigUInt?
    @State private var quote: BigUInt?
    @State private var preview: (tokens: [String], amounts: [BigUInt])?
    @State private var quoteError: String?
    @State private var minBuy: BigUInt?
    @State private var flow = FlowModel()
    @State private var success: [String]?
    @State private var lastHash: String?

    private let rpc = RPCClient()
    private var index: Trade.IndexInfo {
        Trade.IndexInfo(address: detail.address, symbol: detail.symbol, feeBps: detail.feeBps, navPerShareUsd: detail.navPerShareUsd)
    }
    private var decimals: Int { side == .buy ? Bankr.usdcDecimals : Bankr.shareDecimals }
    private var unit: String { side == .buy ? "USDC" : detail.symbol }
    private var amount: BigUInt { TokenAmount.parse(amountText, decimals: decimals) ?? BigUInt() }
    private var gate: Geo.Gate { eligibility.gate(side) }
    private var tooMuch: Bool { balance.map { amount > $0 } ?? false }
    private var belowMin: Bool { side == .buy && !amount.isZero && minBuy.map { amount < $0 } == true }
    private var cost: Double? {
        guard side != .redeem, let q = quote else { return nil }
        return TradeCost.costVsNav(buy: side == .buy, amountIn: amount, out: q, navPerShare: detail.navPerShareUsd)
    }
    private var tooCostly: Bool { TradeCost.tooCostly(cost, feeBps: detail.feeBps) }
    private var noNav: Bool { side != .redeem && detail.navPerShareUsd == nil }
    private var blocked: String? {
        switch side {
        case .buy: detail.status?.buysBlocked
        case .sell: detail.status?.sellsBlocked
        case .redeem: nil
        }
    }
    private var symbols: [String: String] {
        Dictionary(detail.components.map { ($0.address.lowercased(), Fmt.ticker($0.symbol)) }, uniquingKeysWith: { a, _ in a })
    }
    private var errorContext: ErrorText.Context {
        let s = symbols
        return ErrorText.Context(minBuyUsdc: minBuy.map { TokenAmount.format($0, decimals: 6) }, marketOpen: detail.status?.marketOpen,
                                 symbolOf: { s[$0.lowercased()] })
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    LedgerSegments(selection: $side, options: Trade.Side.allCases.map { ($0, $0.rawValue.capitalized) })
                        .disabled(flow.busy)

                    if let success { successView(success) } else { form }
                    ComplianceFooter()
                }
                .padding(16)
            }
            .background(Ink.paper)
            .navigationTitle("\(side.rawValue.capitalized) \(detail.symbol)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close") { dismiss() }.disabled(flow.busy) } }
            .interactiveDismissDisabled(flow.busy)
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .onAppear {
            side = initialSide
            if initialSide == .buy, let initialAmount, amountText.isEmpty { amountText = initialAmount }
        }
        .onChange(of: side) { _, _ in amountText = ""; quote = nil; preview = nil; quoteError = nil; success = nil; flow.reset() }
        .task(id: "\(side)-\(wallet.account ?? "")") { await loadBalance() }
        .task(id: "\(side)-\(amountText)") { await refreshQuote() }
        .task { await eligibility.load(api: store.api) }
        .task(id: side) { if side == .buy { await probeMinBuy() } }
    }

    @ViewBuilder private var form: some View {
        HStack {
            Text(side == .buy ? "You pay" : "\(detail.symbol) to \(side.rawValue)").font(.grotesk(13, .medium, relativeTo: .footnote))
            Spacer()
            if let balance {
                Text("Balance \(Fmt.tokenUnits(balance, decimals: decimals))").font(.mono(12)).foregroundStyle(Ink.muted)
                Button("Max") { amountText = TokenAmount.format(balance, decimals: decimals) }
                    .font(.grotesk(13, .bold, relativeTo: .footnote)).underline().disabled(flow.inFlow)
            }
        }
        HStack {
            TextField("0", text: $amountText)
                .keyboardType(.decimalPad)
                .font(.mono(28, .bold, relativeTo: .title))
                .disabled(flow.inFlow)
                .accessibilityLabel("Amount in \(unit)")
            Text(unit).font(.mono(15)).foregroundStyle(Ink.muted)
        }
        .padding(12)
        .overlay(Rectangle().stroke(tooMuch || belowMin ? Ink.loss : Ink.ink, lineWidth: 1))

        if side == .buy {
            HStack(spacing: 6) {
                ForEach(BuyBar.amounts, id: \.self) { q in
                    Button("$\(q)") { amountText = String(q) }.buttonStyle(ChipStyle(on: amountText == String(q), height: 38)).disabled(flow.inFlow)
                }
            }
        }
        if tooMuch, let balance {
            hint("Not enough \(unit): you have \(Fmt.tokenUnits(balance, decimals: decimals)).", bad: true)
        } else if side == .buy {
            let shown = minBuy.map { "$\(TokenAmount.format($0, decimals: 6))" }
                ?? "about $\(TokenAmount.format(Bankr.estimateMinBuy(componentCount: detail.components.count, feeBps: detail.feeBps), decimals: 6))"
            hint("Minimum buy: \(shown). Smaller buys can't fill every stock in the basket.", bad: belowMin)
        }

        if side == .buy, let usd = Double(amountText), usd > 0 {
            VStack(alignment: .leading, spacing: 6) {
                Text("Where it goes").font(.grotesk(13, .bold, relativeTo: .footnote))
                BasketBar(parts: detail.components.filter { $0.targetBps > 0 }.sorted { $0.targetBps > $1.targetBps }.map {
                    .init(symbol: $0.symbol, bps: $0.targetBps, note: Fmt.usd(usd * Double($0.targetBps) / 10_000))
                }, height: 40)
            }
        }
        if side != .redeem, let q = quote, !amount.isZero, !belowMin {
            fact("You get (about)", side == .buy ? "\(Fmt.tokenUnits(q, decimals: 18)) \(detail.symbol)" : "\(Fmt.tokenUnits(q, decimals: 6)) USDC")
            fact("Cost vs NAV", cost.map { Fmt.pct(-$0) } ?? "—")
            let min = Bankr.withSlippage(q, bps: Bankr.slippageBps)
            fact("Minimum (1% slippage)", side == .buy ? "\(Fmt.tokenUnits(min, decimals: 18)) \(detail.symbol)" : "\(Fmt.tokenUnits(min, decimals: 6)) USDC")
        }
        if side == .redeem, let p = preview, !amount.isZero {
            let parts = zip(p.tokens, p.amounts).map { t, a in
                "\(Fmt.tokenUnits(a, decimals: detail.components.first { $0.address.lowercased() == t }?.decimals ?? 18)) \(symbols[t] ?? Address.short(t))"
            }
            Notice(text: "You receive: \(parts.joined(separator: " · ")). Free, and works even when trading is paused.")
        }
        if belowMin, let minBuy {
            Notice(text: "This amount is too small for every stock in the basket to fill. Try at least $\(TokenAmount.format(minBuy, decimals: 6)).", kind: .alert)
        } else if let quoteError, !amount.isZero {
            Notice(text: quoteError, kind: .alert)
        }
        if tooCostly { Notice(text: "This trade costs more than the index fee plus \(Fmt.trim(TradeCost.maxExtraCost))%. Try a smaller amount.", kind: .alert) }
        if noNav && blocked == nil { Notice(text: "Bankr has no current NAV for this index, so the cost of a trade can't be checked. Buying and selling wait until it's back.", kind: .alert) }
        if let blocked { Notice(text: "\(side == .buy ? "Buying" : "Selling") is paused: \(blocked).", kind: .alert) }

        StepperView(steps: flow.steps, onRetry: { Task { await flow.retry { await done($0) } } }, onCancel: { flow.reset() })
        if let e = flow.planError { Notice(text: e, kind: .alert) }
        if side != .buy { ExitNoticeView(gate: gate) }

        if !gate.ok {
            EligibilityBox(gate: gate) { eligibility.confirm() }
        } else if !wallet.isConnected {
            WalletBar()
        } else if !flow.failed {
            Button(action: submit) {
                if flow.busy { HStack { ProgressView(); Text(flow.busyLabel ?? "Working…") } } else { Text(label) }
            }
            .buttonStyle(LedgerButtonStyle(solid: true))
            .disabled(!canSubmit)
            .opacity(canSubmit || flow.busy ? 1 : 0.4)
        }
        if side == .buy && gate.ok {
            Text("■ Eligibility confirmed on this device · Disclosures in About").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
        }
        Text(note).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
    }

    private var label: String {
        switch side {
        case .buy: amount.isZero ? "Buy \(detail.symbol)" : "Buy $\(amountText) of \(detail.symbol)"
        case .sell: "Sell \(detail.symbol)"
        case .redeem: "Redeem for the basket"
        }
    }

    private var note: String {
        switch side {
        case .buy: "Your USDC buys every stock in the basket at its weight. A first buy takes up to three confirmations: approve USDC, allow the Uniswap router (Permit2), then buy."
        case .sell: "Sells your share of every basket token for USDC. Large sells may be cheaper as a redeem."
        case .redeem: "Swaps index tokens for your slice of every basket token, straight from the index contract. No fee."
        }
    }

    private var canSubmit: Bool {
        wallet.isConnected && !flow.busy && !amount.isZero && !tooMuch && !belowMin && blocked == nil && !noNav && !tooCostly
            && (side == .redeem || quote != nil) && gate.ok
    }

    private func hint(_ text: String, bad: Bool) -> some View {
        Text(text).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(bad ? Ink.loss : Ink.muted)
    }

    private func fact(_ k: String, _ v: String) -> some View { KVRow(key: k, value: v) }

    @ViewBuilder private func successView(_ rows: [String]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(rows.first ?? "Done", systemImage: "checkmark.seal").font(.grotesk(20, .bold, relativeTo: .title3)).foregroundStyle(Ink.gain)
            ForEach(rows.dropFirst(), id: \.self) { Text($0).font(.mono(14)) }
            if let h = lastHash { Link("View on Basescan ↗", destination: Base.txURL(h)).font(.grotesk(14, .medium, relativeTo: .subheadline)) }
            Button("Done") { success = nil; flow.reset() }.buttonStyle(LedgerButtonStyle(solid: false))
        }
    }

    // MARK: Reads

    private func loadBalance() async {
        guard let me = wallet.account else { balance = nil; return }
        let token = side == .buy ? Bankr.usdc : detail.address
        balance = try? await rpc.read(Bankr.erc20BalanceOf, at: token, [.address(me)]).first?.uint
    }

    private func refreshQuote() async {
        quote = nil; preview = nil; quoteError = nil
        guard !amount.isZero, !belowMin else { return }
        try? await Task.sleep(nanoseconds: 400_000_000) // debounce typing, as the web
        if Task.isCancelled { return }
        do {
            if side == .redeem {
                preview = try await Trade.previewRedeem(rpc: rpc, vault: detail.address, shares: amount)
            } else {
                let key = try await Trade.stablePool(rpc: rpc, vault: detail.address)
                quote = try await Trade.quote(rpc: rpc, key: key, currencyIn: side == .buy ? Bankr.usdc : detail.address, amount: amount)
            }
        } catch {
            if !Task.isCancelled { quoteError = ErrorText.friendly(error, errorContext) }
        }
    }

    private func probeMinBuy() async {
        guard minBuy == nil, let key = try? await Trade.stablePool(rpc: rpc, vault: detail.address) else { return }
        minBuy = await Trade.findMinBuy(componentCount: detail.components.count, feeBps: detail.feeBps) { a in
            _ = try await Trade.quote(rpc: rpc, key: key, currencyIn: Bankr.usdc, amount: a)
        }
    }

    // MARK: Sending

    private func submit() {
        guard let me = wallet.account, canSubmit else { return }
        let s = side, a = amount, info = index, ctx = errorContext
        success = nil
        Task {
            await flow.go(s == .redeem ? nil : "Checking allowances…",
                          plan: { try await Trade.plan(side: s, index: info, amount: a, account: me, rpc: rpc) },
                          runner: TxRunner(rpc: rpc, wallet: wallet.signer),
                          errorText: { ErrorText.friendly($0, ctx) },
                          onDone: { results in await done(results, side: s, account: me) })
        }
    }

    private func done(_ results: [TxDone]) async {
        guard let me = wallet.account else { return }
        await done(results, side: side, account: me)
    }

    /// The success summary from the receipt, a fresh balance, and the activity report for a redeem.
    private func done(_ results: [TxDone], side s: Trade.Side, account me: String) async {
        let logs = results.flatMap(\.logs)
        lastHash = results.last?.hash
        if s == .redeem, let h = lastHash { Activity.report(.redeem, hash: h) }
        let held = try? await rpc.read(Bankr.erc20BalanceOf, at: detail.address, [.address(me)]).first?.uint
        let position = held.map { "\(Fmt.tokenUnits($0, decimals: 18)) \(detail.symbol)" } ?? "—"
        switch s {
        case .buy:
            let got = Trade.received(logs, token: detail.address, to: me)
            success = ["You bought \(detail.symbol)", "You received \(got.isZero ? "see Basescan" : "\(Fmt.tokenUnits(got, decimals: 18)) \(detail.symbol)")", "Your position \(position)"]
        case .sell:
            let got = Trade.received(logs, token: Bankr.usdc, to: me)
            success = ["You sold \(detail.symbol)", "You received \(got.isZero ? "see Basescan" : "\(Fmt.tokenUnits(got, decimals: 6)) USDC")", "\(detail.symbol) left \(position)"]
        case .redeem:
            let got = detail.components.compactMap { c -> String? in
                let v = Trade.received(logs, token: c.address, to: me)
                return v.isZero ? nil : "\(Fmt.tokenUnits(v, decimals: c.decimals)) \(Fmt.ticker(c.symbol))"
            }
            success = ["You now hold \(got.count) tokenized stock\(got.count == 1 ? "" : "s")", "You received \(got.isEmpty ? "see Basescan" : got.joined(separator: " · "))", "\(detail.symbol) left \(position)"]
        }
        amountText = ""
        await loadBalance()
    }
}
