import SwiftUI
import InphinityKit

/// Build an index from the connected wallet (the web's src/pages/Create.tsx): pick stocks Bankr allows, weights, name
/// and ticker, rules and first buy; Bankr's quote-create shows the shares and any blocker. Create shows the wallet
/// warning notice (DECISIONS §43), then asks Bankr's build-create for the transactions and runs `CreateCheck` on every
/// one before anything reaches the wallet (review finding H-1). Needs the eligibility gate.
struct CreateView: View {
    @Environment(WalletStore.self) private var wallet
    @Environment(EligibilityStore.self) private var eligibility
    @Environment(IndexStore.self) private var store
    @State private var form = CreateForm()
    @State private var components: [EligibleComponent] = []
    @State private var config: CreateConfig?
    @State private var loadError: String?
    @State private var tickerTaken = false
    @State private var quote: QuoteCreate?
    @State private var quoteError: String?
    @State private var askApproval = false
    @State private var refusal: String?
    @State private var flow = FlowModel()
    @State private var created: (vault: String, hash: String)?
    @State private var apiIndex: String?

    private let bankr = BankrAPI()
    private let rpc = RPCClient()
    private var gate: Geo.Gate { eligibility.gates.entry }
    private var picked: [EligibleComponent] { form.picks.compactMap { p in components.first { $0.address.lowercased() == p.address } } }
    private var ready: Bool {
        wallet.isConnected && form.basketWhy == nil && form.nameWhy(tickerTaken: tickerTaken) == nil && !form.firstBuyRaw.isZero
            && quote?.blockers.isEmpty == true && config?.creation.status ?? "open" == "open" && gate.ok && !flow.busy
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let created { createdView(created) } else { content }
                ComplianceFooter()
            }
            .padding(16)
        }
        .background(Ink.paper)
        .navigationTitle("Build an index")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .task { await eligibility.load(api: store.api) }
        .task(id: form.symbol) { await checkTicker() }
        .task(id: quoteKey) { await refreshQuote() }
        .sheet(isPresented: $askApproval) {
            ApprovalNoticeView(firstBuy: form.firstBuy, onContinue: { askApproval = false; create() }, onCancel: { askApproval = false })
        }
    }

    @ViewBuilder private var content: some View {
        if config?.creation.status != nil && config?.creation.status != "open" { Notice(text: "Bankr has paused index creation for now.", kind: .alert) }
        if let loadError { Notice(text: loadError, kind: .alert) }
        Text("Pick tokenized stocks and weights. One transaction deploys your index token on Base, opens its pools and makes your first buy.")
            .font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)

        LedgerHeader(title: "1 · Basket", trailing: "\(form.picks.count) picked")
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 6)], spacing: 6) {
            ForEach(components.filter(\.eligible)) { c in
                let on = form.picks.contains { $0.address == c.id }
                Button { form.toggle(c.id) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Fmt.ticker(c.symbol)).font(.mono(14, .bold))
                        Text(c.name).font(.grotesk(11, relativeTo: .caption2)).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(8)
                    .foregroundStyle(on ? Ink.onSignal : Ink.ink)
                    .background(on ? Ink.signal : Ink.wash)
                }
                .buttonStyle(.plain)
                .disabled(flow.inFlow)
                .accessibilityAddTraits(on ? [.isSelected] : [])
                .accessibilityLabel("\(c.name), \(Fmt.ticker(c.symbol))")
            }
        }
        ForEach(picked) { c in
            let bps = form.picks.first { $0.address == c.id }?.bps ?? 0
            HStack {
                Text(Fmt.ticker(c.symbol)).font(.mono(14, .bold)).frame(width: 64, alignment: .leading)
                Stepper(Fmt.bps(bps), value: Binding(get: { bps }, set: { form.setWeight(c.id, $0) }), in: 0...10_000, step: 100)
                    .font(.mono(14))
                    .accessibilityLabel("\(Fmt.ticker(c.symbol)) weight")
            }
        }
        if !form.picks.isEmpty {
            Text("TOTAL \(String(format: "%.2f", Double(form.total) / 100))%\(form.total == 10_000 ? " ■ fully allocated" : "")").font(.mono(13))
        }
        if let why = form.basketWhy { hint(why) }

        LedgerHeader(title: "2 · Name and rules")
        TextField("Index name", text: $form.name).textFieldStyle(.roundedBorder).disabled(flow.inFlow)
        TextField("Ticker (2–10 letters or digits)", text: $form.symbolText)
            .textInputAutocapitalization(.characters).autocorrectionDisabled().textFieldStyle(.roundedBorder).disabled(flow.inFlow)
        if let why = form.nameWhy(tickerTaken: tickerTaken), form.basketWhy == nil { hint(why) }
        Picker("Rebalancing", selection: $form.rebalance) {
            ForEach(CreateForm.Rebalance.allCases) { Text($0.title).tag($0) }
        }
        Text(form.rebalance.note).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
        if form.rebalance == .autoDrift {
            Stepper("Drift threshold \(form.driftPct)%", value: $form.driftPct, in: 5...90, step: 5)
        }
        Picker("Fee per trade", selection: $form.feeBps) {
            ForEach(CreateForm.feeChoices, id: \.self) { Text(Fmt.bps($0)).tag($0) }
        }
        .pickerStyle(.segmented)

        LedgerHeader(title: "3 · First buy")
        HStack {
            TextField("105", text: $form.firstBuy).keyboardType(.decimalPad).font(.mono(22, .bold)).disabled(flow.inFlow)
            Text("USDC").font(.mono(14)).foregroundStyle(Ink.muted)
        }
        .padding(10).overlay(Rectangle().stroke(Ink.ink, lineWidth: 1))
        Text("The first buy needs to be worth at least $\(Fmt.trim(config?.seedFloorUsd["stocks"] ?? 100)). It's minted to you and locked for 24 hours.")
            .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
        if let q = quote {
            HStack { Text("You get (about)").foregroundStyle(Ink.muted); Spacer(); Text("\(Fmt.tokenUnits(BigUInt(q.sharesOut) ?? BigUInt(), decimals: 18)) \(form.symbol)").font(.mono(14)) }
                .font(.grotesk(14, relativeTo: .subheadline))
            ForEach(q.blockers, id: \.code) { Notice(text: QuoteCreate.describe($0), kind: .alert) }
        }
        if let quoteError { Notice(text: quoteError, kind: .alert) }

        StepperView(steps: flow.steps, onRetry: { Task { await flow.retry { await done($0) } } }, onCancel: { flow.reset() })
        if let refusal { Notice(text: refusal, kind: .alert) }
        if let e = flow.planError { Notice(text: e, kind: .alert) }

        if !gate.ok {
            EligibilityBox(gate: gate) { eligibility.confirm() }
        } else if !wallet.isConnected {
            WalletBar()
        } else if !flow.failed {
            Button { refusal = nil; askApproval = true } label: {
                if flow.busy { HStack { ProgressView(); Text(flow.busyLabel ?? "Working…") } } else { Text("Create \(form.symbol.isEmpty ? "index" : form.symbol)") }
            }
            .buttonStyle(LedgerButtonStyle(solid: true))
            .disabled(!ready)
            .opacity(ready || flow.busy ? 1 : 0.4)
        }
        Text("Creating takes up to two confirmations: approve USDC for Bankr's index factory, then create. Inphinity checks every transaction Bankr prepares before your wallet opens.")
            .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
    }

    private func hint(_ t: String) -> some View { Text(t).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.loss) }

    @ViewBuilder private func createdView(_ c: (vault: String, hash: String)) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("\(form.symbol) is live on Base", systemImage: "checkmark.seal").font(.grotesk(20, .bold, relativeTo: .title3)).foregroundStyle(Ink.gain)
            Text("Your own \(form.symbol) is locked for 24 hours. Rebalances are announced 48 hours ahead.").font(.grotesk(14, relativeTo: .subheadline))
            NavigationLink("Open \(form.symbol)", value: IndexRoute(address: c.vault))
            Link("View on Basescan ↗", destination: Base.txURL(c.hash))
        }
    }

    // MARK: Reads

    private var quoteKey: String {
        guard let me = wallet.account, form.basketWhy == nil, form.nameWhy(tickerTaken: tickerTaken) == nil, !form.firstBuyRaw.isZero,
              let json = try? JSONEncoder().encode(form.body) else { return "" }
        return me + String(decoding: json, as: UTF8.self)
    }

    private func load() async {
        do {
            async let c = bankr.components(kind: "stocks")
            async let k = bankr.createConfig()
            let (list, cfg) = try await (c, k)
            components = list
            config = cfg
            if let d = config?.defaults["stocks"] { form.feeBps = d.feeBps; form.holderPct = d.holderShareBps / 100 }
        } catch { loadError = "Could not load the stocks Bankr allows: \(ErrorText.friendly(error))" }
    }

    private func checkTicker() async {
        tickerTaken = false
        guard (2...10).contains(form.symbol.count) else { return }
        try? await Task.sleep(nanoseconds: 400_000_000)
        if Task.isCancelled { return }
        tickerTaken = (try? await bankr.tickerAvailable(form.symbol)) == false
    }

    private func refreshQuote() async {
        quote = nil; quoteError = nil
        guard !quoteKey.isEmpty, let me = wallet.account else { return }
        try? await Task.sleep(nanoseconds: 600_000_000) // the web quotes the settled form, 600 ms after the last change
        if Task.isCancelled { return }
        do { quote = try await bankr.quoteCreate(account: me, body: form.body) } catch {
            if !Task.isCancelled { quoteError = ErrorText.friendly(error) }
        }
    }

    // MARK: Create

    /// One tap = one flow: build-create, the checks, then one wallet step per checked transaction.
    private func create() {
        guard let me = wallet.account, ready else { return }
        let body = form.body, quoted = quote.flatMap { BigUInt($0.sharesOut) }, sym = form.symbol, firstBuy = form.firstBuy
        Task {
            await flow.go("Checking Bankr's transactions…", plan: {
                let built = try await bankr.buildCreate(account: me, body: body)
                switch CreateCheck.check(built, body: body, account: me, quotedShares: quoted) {
                case .refused(let why):
                    refusal = why
                    return nil
                case .ok(let steps):
                    apiIndex = built.indexAddress?.lowercased()
                    return CreateForm.steps(steps, symbol: sym, firstBuy: firstBuy)
                }
            }, runner: TxRunner(rpc: rpc, wallet: wallet.signer), onDone: { await done($0) })
        }
    }

    private func done(_ results: [TxDone]) async {
        guard let me = wallet.account, let hash = results.last?.hash else { return }
        Activity.report(.create, hash: hash)
        // The new vault from the factory's own event in the receipt; Bankr's answer only if the event can't be read.
        let vault = CreateCheck.createdVault(results.flatMap(\.logs), creator: me) ?? apiIndex ?? ""
        created = (vault, hash)
        await store.refresh()
    }
}
