import SwiftUI
import InphinityKit

/// Step 3: everything at a glance, the first buy, Bankr's quote for the watched wallet, the eligibility gate (location
/// and attestation, the web's rules), the notices, then "Create onchain" through `IndexCreating`: by default the web
/// hand-off, where the user's wallet signs on inphinity.trade (DECISIONS §46).
struct CreateReviewStep: View {
    @Bindable var model: CreateModel
    @Binding var path: [CreateStep]

    @Environment(\.indexCreator) private var nativeCreator
    /// The Portfolio tab's watched address: a read-only account for quote-create. Never a key.
    @AppStorage("portfolio.wallet") private var wallet = ""
    /// When the user confirmed the attestation (ISO date); empty until then. Kept on this device.
    @AppStorage("create.attestedAt") private var attestedAt = ""
    @State private var attestChecked = false
    @State private var web: WebLink?
    @State private var result: CreateResult?
    @State private var createError: String?
    @State private var creating = false
    @FocusState private var amountFocused: Bool

    private var account: String? { Address.normalized(wallet) }
    private var gate: Geo.Gate { Geo.entryGate(model.location ?? .unknown, attested: !attestedAt.isEmpty) }
    private var quote: QuoteCreate? { model.currentQuote(account: account) }
    /// Blockers that stop a create whoever signs (a low balance in the watched wallet doesn't stop the hand-off).
    private var hardBlockers: [CreateBlocker] { quote?.blockers.filter { !$0.isAboutWallet } ?? [] }
    private var sym: String { model.draft.cleanSymbol }
    private var createHint: String {
        nativeCreator == nil
            ? "Opens inphinity.trade with this index filled in. Your own wallet signs there."
            : "Asks your wallet to sign the create transaction."
    }

    private var whyNot: String? {
        if model.creationPaused { return "Bankr has paused index creation for now." }
        if let p = model.basketProblem { return p }
        if let p = model.nameProblem { return p }
        if let p = model.firstBuyProblem { return p }
        if let b = hardBlockers.first { return b.plainText }
        if model.location == nil { return "Checking where you are…" }
        if let place = gate.blocked { return "Creating indexes is not available in \(place)." }
        if !gate.ok { return "Confirm the eligibility statement above to continue." }
        return nil
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                CreateStepHeader(step: .review)
                summary
                firstBuy
                preview
                eligibility
                notices
                if let result { outcome(result) }
                if let createError { Notice(text: createError, kind: .alert) }
            }
            .padding(16)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(Ink.paper)
        .navigationTitle("Review & create")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            StepBar(why: whyNot) {
                Button { create() } label: {
                    if creating { ProgressView().tint(Ink.onSignal) } else { Text("Create \(sym.isEmpty ? "index" : sym) onchain") }
                }
                .buttonStyle(LedgerButtonStyle(solid: true))
                .disabled(whyNot != nil || creating)
                .opacity(whyNot != nil ? 0.45 : 1)
                .accessibilityHint(Text(createHint))
            }
        }
        .task { await model.loadLocation() }
        .task(id: model.quoteKey(account: account)) { await model.refreshQuote(model.quoteKey(account: account)) }
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
        .sensoryFeedback(.success, trigger: result)
        .sensoryFeedback(.error, trigger: createError) { _, e in e != nil }
    }

    // MARK: Sections

    private var summary: some View {
        let split = model.draft.feeSplit
        return VStack(alignment: .leading, spacing: 8) {
            LedgerHeader(title: "Your index")
            VStack(spacing: 0) {
                KVRow(key: "Name", value: model.draft.name.trimmingCharacters(in: .whitespaces).isEmpty ? "—" : model.draft.name, mono: false)
                KVRow(key: "Ticker", value: sym.isEmpty ? "—" : sym)
                KVRow(key: "Rebalancing", value: model.draft.rebalanceText, mono: false)
                KVRow(key: "Index fee", value: "\(Fmt.bps(model.draft.feeBps)) · \(model.draft.holderPct)% of yours to holders")
                KVRow(key: "Fee split", value: "Bankr \(CreateRules.feePart(split.bankr)) · you \(CreateRules.feePart(split.creator)) · holders \(CreateRules.feePart(split.holders))")
            }
            BasketBar(parts: model.picked.map { .init(symbol: $0.symbol, bps: model.draft.bps(of: $0.address)) })
                .padding(.top, 6)
            VStack(spacing: 0) {
                ForEach(model.picked) { c in
                    KVRow(key: "\(Fmt.ticker(c.symbol)) · \(CreateRules.shortName(c.name))", value: Fmt.bps(model.draft.bps(of: c.address)))
                }
            }
            HStack(spacing: 10) {
                Button("Edit basket") { path = [] }
                Button("Edit name & rules") { path = [.rules] }
            }
            .font(.grotesk(14, .medium, relativeTo: .subheadline))
            .buttonStyle(.bordered)
            .buttonBorderShape(.roundedRectangle(radius: 0))
            .tint(Ink.ink)
            .disabled(creating)
        }
    }

    private var firstBuy: some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(text: "First buy (at least \(Fmt.usd(model.seedFloorUsd)))")
            HStack {
                TextField(CreateRules.firstBuyDefault, text: Binding(
                    get: { model.draft.firstBuy },
                    set: { new in
                        let v = new.replacingOccurrences(of: ",", with: ".")
                        if v.range(of: #"^\d{0,7}(\.\d{0,2})?$"#, options: .regularExpression) != nil { model.draft.firstBuy = v }
                    }))
                    .keyboardType(.decimalPad)
                    .font(.mono(20, .medium, relativeTo: .title3))
                    .focused($amountFocused)
                    .accessibilityLabel("First buy in USDC")
                Text("USDC").font(.mono(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
            }
            .ledgerField(bad: model.firstBuyProblem != nil)
            .disabled(creating)
            if let p = model.firstBuyProblem { Text(p).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.loss) }
            Text("Paid in USDC on Base and minted to you as \(sym.isEmpty ? "index" : sym) tokens, locked for 24 hours. Bankr also takes a small setup amount with it.")
                .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
        }
    }

    @ViewBuilder
    private var preview: some View {
        VStack(alignment: .leading, spacing: 8) {
            LedgerHeader(title: "Bankr's quote", trailing: account.map { "for \(Address.short($0))" })
            if account == nil {
                Text("Add a wallet in Portfolio (watch-only) to preview the tokens you get and anything that would stop the create. inphinity.trade quotes again for the wallet that signs.")
                    .font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
            } else if model.quoteKey(account: account) == nil {
                Text("The quote appears once the basket, name and first buy check out.")
                    .font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
            } else if let q = quote {
                VStack(spacing: 0) {
                    KVRow(key: "You get (\(sym))", value: q.shares > 0 ? Fmt.units(q.shares) : "—")
                    KVRow(key: "Fee split", value: "Bankr \(Fmt.bps(q.fees.bankrBps)) · you \(Fmt.bps(q.fees.creatorBps)) · holders \(Fmt.bps(q.fees.holdersBps))")
                }
                ForEach(q.blockers, id: \.self) { b in
                    Notice(text: b.plainText, kind: b.isAboutWallet ? .info : .alert)
                }
                if q.shares == 0, q.blockers.allSatisfy(\.isAboutWallet), !q.blockers.isEmpty {
                    Text("Bankr shows the tokens you get once the wallet holds enough USDC. Another wallet can still sign on inphinity.trade.")
                        .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
                if q.blockers.isEmpty {
                    Label("No blockers: Bankr would accept this create.", systemImage: "checkmark.seal")
                        .font(.grotesk(13, .medium, relativeTo: .footnote)).foregroundStyle(Ink.gain)
                }
            } else if model.isQuoting {
                ProgressView("Asking Bankr…").font(.grotesk(13))
            } else if let e = model.quoteError {
                Notice(text: "Bankr's quote failed: \(e)", kind: .alert)
            }
        }
    }

    @ViewBuilder
    private var eligibility: some View {
        VStack(alignment: .leading, spacing: 10) {
            LedgerHeader(title: "Before you create")
            if model.location == nil {
                ProgressView("Checking where you are…").font(.grotesk(13))
            } else if let place = gate.blocked {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Not available where you are").font(.grotesk(15, .bold, relativeTo: .headline))
                    Text(Geo.blockedText(place)).font(.grotesk(14, relativeTo: .subheadline))
                }
                .foregroundStyle(Ink.loss)
                .padding(12)
                .background(Ink.lossWash)
                .accessibilityElement(children: .combine)
            } else if gate.ok {
                Label("You confirmed you are eligible.", systemImage: "checkmark.circle")
                    .font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.gain)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    if gate.unknown { Text(Geo.unknownNote).font(.grotesk(14, relativeTo: .subheadline)) }
                    Text(Geo.attestationIntro).font(.grotesk(14, relativeTo: .subheadline))
                    Toggle(isOn: $attestChecked) {
                        Text(Geo.attestation).font(.grotesk(14, .medium, relativeTo: .subheadline))
                    }
                    .toggleStyle(CheckboxStyle())
                    Button("Confirm") { attestedAt = ISO8601DateFormatter().string(from: Date()) }
                        .buttonStyle(LedgerButtonStyle(solid: false))
                        .disabled(!attestChecked)
                        .opacity(attestChecked ? 1 : 0.45)
                }
                .padding(12)
                .background(Ink.wash)
            }
        }
    }

    private var notices: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("The first buy is minted to you and locked for 24 hours. Rebalances are announced 48 hours ahead. Built on Bankr's index contracts.")
            if nativeCreator == nil {
                Text("Create onchain opens inphinity.trade with this index filled in. Your own wallet signs there; the site checks your location, your eligibility and Bankr's transaction again before your wallet opens. This app holds no keys.")
            }
            ComplianceFooter()
        }
        .font(.grotesk(12, relativeTo: .caption))
        .foregroundStyle(Ink.muted)
    }

    @ViewBuilder
    private func outcome(_ r: CreateResult) -> some View {
        switch r {
        case .handedOff(let url):
            VStack(alignment: .leading, spacing: 8) {
                Label("Opened on inphinity.trade", systemImage: "arrow.up.right.square").font(.grotesk(15, .bold, relativeTo: .headline))
                Text("Finish there with your wallet. When \(sym) is live it appears in Indexes.").font(.grotesk(13, relativeTo: .footnote))
                Button("Open it again") { web = WebLink(url: url) }.font(.grotesk(14, .medium))
            }
            .padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Ink.wash)
        case .created(let index, _):
            VStack(alignment: .leading, spacing: 8) {
                Label("\(sym) is live on Base", systemImage: "checkmark.seal.fill").font(.grotesk(16, .bold, relativeTo: .headline))
                    .foregroundStyle(Ink.gain)
                Button("See it on inphinity.trade") { web = WebLink(url: Inphinity.indexPage(index)) }.font(.grotesk(14, .medium))
            }
            .padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Ink.gainWash)
        }
    }

    // MARK: Create

    @MainActor
    private func create() {
        guard whyNot == nil else { return }
        amountFocused = false
        createError = nil
        let link = $web
        let creator: any IndexCreating = nativeCreator ?? WebHandoffCreator { link.wrappedValue = WebLink(url: $0) }
        let request = model.request
        creating = true
        Task {
            defer { creating = false }
            do {
                result = try await creator.create(request)
            } catch {
                createError = error.localizedDescription
            }
        }
    }
}

/// A square checkbox for the attestation (iOS has no checkbox toggle style).
struct CheckboxStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button { configuration.isOn.toggle() } label: {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: configuration.isOn ? "checkmark.square.fill" : "square")
                    .font(.system(size: 20)).foregroundStyle(configuration.isOn ? Ink.signal : Ink.ink)
                configuration.label.frame(maxWidth: .infinity, alignment: .leading)
            }
            .foregroundStyle(Ink.ink)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(configuration.isOn ? [.isSelected] : [])
        .accessibilityHint("Double-tap to \(configuration.isOn ? "uncheck" : "check")")
    }
}
