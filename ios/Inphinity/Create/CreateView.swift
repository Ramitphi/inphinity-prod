import SwiftUI
import InphinityKit

/// The Create tab: build your own index in three steps, as on the web (src/pages/Create.tsx). Step 1 is the root of
/// the tab's NavigationStack; Rules and Review are pushed, so Back and the swipe work as everywhere in iOS.
/// The rules live in InphinityKit (`CreateDraft`, `CreateRules`), checked against the web's own answers.
struct CreateView: View {
    @State private var model = CreateModel()
    @State private var path: [CreateStep] = []
    @Environment(AppRouter.self) private var router

    var body: some View {
        NavigationStack(path: $path) {
            CreateBasketStep(model: model, path: $path)
                .navigationDestination(for: CreateStep.self) { step in
                    switch step {
                    case .basket: CreateBasketStep(model: model, path: $path)
                    case .rules: CreateRulesStep(model: model, path: $path)
                    case .review: CreateReviewStep(model: model, path: $path)
                    }
                }
        }
        .task { await model.loadIfNeeded() }
        .task(id: model.draft.cleanSymbol) { await model.checkTicker() }
        // A basket handed over from the Feed, Stocks or an index card lands on step 1 once the stocks have loaded.
        .onChange(of: router.createHandoff) { _, _ in applyHandoff() }
        .onChange(of: model.eligible.count) { _, _ in applyHandoff() }
        .onAppear { applyHandoff() }
    }

    private func applyHandoff() {
        guard let h = router.createHandoff, !model.eligible.isEmpty else { return }
        router.createHandoff = nil
        let bySymbol = Dictionary(model.eligible.map { ($0.symbol.lowercased(), $0.address) }, uniquingKeysWith: { a, _ in a })
        let picks = h.weights.compactMap { w in bySymbol[w.symbol.lowercased()].map { Pick(address: $0, bps: w.bps) } }
        guard !picks.isEmpty else { return }
        var d = model.draft
        d.picks = picks
        d.preset = nil
        // One stock from the Stocks tab is a start, not a basket: weights stay for the user to set.
        if picks.count == 1 { d.picks = [Pick(address: picks[0].address, bps: 10_000)] }
        if let n = h.name { d.name = String(n.prefix(CreateRules.nameMax)) }
        if let s = h.symbol { d.symbol = CreateRules.cleanTicker(s) }
        if let f = h.firstBuyUsd { d.firstBuy = String(Int(f.rounded(.up))) }
        model.draft = d
        path = []
    }
}

/// Step 1: tap stocks, set weights, or start from a Mag 7 preset.
struct CreateBasketStep: View {
    @Bindable var model: CreateModel
    @Binding var path: [CreateStep]
    @State private var presetFailed = false

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 6), count: 4)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                CreateStepHeader(step: .basket)
                Text("Pick tokenized stocks and weights. One transaction deploys your index token on Base, opens its pools and makes your first buy.")
                    .font(.grotesk(15, relativeTo: .body)).foregroundStyle(Ink.muted)

                if model.creationPaused { Notice(text: "Bankr has paused index creation for now.", kind: .alert) }
                if let e = model.loadError { Notice(text: e + " Pull to try again.", kind: .alert) }

                presets

                LedgerHeader(title: "Tap stocks to add them", trailing: model.eligible.isEmpty ? nil : "\(model.eligible.count) eligible")
                if model.isLoading, model.eligible.isEmpty {
                    ProgressView("Loading the stocks Bankr allows in indexes…").font(.grotesk(14)).frame(maxWidth: .infinity)
                }
                LazyVGrid(columns: columns, spacing: 6) {
                    ForEach(model.eligible) { c in
                        StockTile(component: c, selected: model.draft.contains(c.address)) {
                            withAnimation(.snappy(duration: 0.2)) { model.draft.toggle(c.address, board: model.board) }
                        }
                    }
                }

                weights

                if model.draft.preset == .mag7Cap, let rows = model.mag7 {
                    Notice(text: "Live market-cap weights: each stock's Chainlink price on Base × \(Mag7.sourceNote). Total \(Fmt.usdCompact(rows.reduce(0) { $0 + $1.cap })). Rebalancing is set to Manual: Bankr's Auto mode would restore these starting weights, while market caps keep moving. To stay cap-weighted, propose fresh weights (48-hour notice) every month or so.")
                }

                Text("Bankr allows \(model.eligible.isEmpty ? "a few" : String(model.eligible.count)) tokenized stocks in indexes today, based on their pool liquidity and price sources. The basket needs a Strength of $5,000: Bankr's measure of how much its pools can trade. Depth 2% on each tile is the largest trade a stock's pool takes at 2% price impact.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                ComplianceFooter()
            }
            .padding(16)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(Ink.paper)
        .navigationTitle("Build an index")
        .navigationBarTitleDisplayMode(.inline)
        .appearanceToolbar()
        .refreshable { await model.load() }
        .safeAreaInset(edge: .bottom) {
            StepBar(why: model.draft.picks.isEmpty ? nil : model.basketProblem) {
                Button("Split equally") { model.draft.splitEqually(board: model.board) }
                    .buttonStyle(LedgerButtonStyle(solid: false))
                    .disabled(model.draft.picks.isEmpty)
                Button("Next: rules →") { path.append(.rules) }
                    .buttonStyle(LedgerButtonStyle(solid: true))
                    .disabled(model.basketProblem != nil)
                    .opacity(model.basketProblem != nil ? 0.45 : 1)
            }
        }
        .sensoryFeedback(.selection, trigger: model.draft.picks.count)
        .sensoryFeedback(.success, trigger: model.basketProblem == nil) { _, ok in ok }
        .alert("Not all Mag 7 stocks are eligible on Bankr right now.", isPresented: $presetFailed) { Button("OK", role: .cancel) {} }
    }

    private var presets: some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(text: "Start from a preset")
            HStack(spacing: 8) {
                Button {
                    guard let rows = model.mag7 else { return }
                    withAnimation(.snappy(duration: 0.2)) { presetFailed = !model.draft.applyMag7Cap(rows, eligible: model.eligible) }
                } label: {
                    Text("Mag 7 · market cap")
                }
                .disabled(model.mag7 == nil || model.eligible.isEmpty)
                .accessibilityHint("Weights the seven largest US tech companies by their live market cap")

                Button {
                    withAnimation(.snappy(duration: 0.2)) { model.draft.applyMag7Equal(eligible: model.eligible) }
                } label: {
                    Text("Mag 7 · equal")
                }
                .disabled(model.eligible.isEmpty)
            }
            .buttonStyle(ChipStyle(on: false, height: 38))
            if model.mag7Error != nil, model.mag7 == nil {
                Text("Live Mag 7 prices didn't load; the market-cap preset is off for now.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
            }
        }
    }

    @ViewBuilder
    private var weights: some View {
        if model.draft.picks.isEmpty {
            Text("Tap stocks above to add them to your basket.").font(.grotesk(14)).foregroundStyle(Ink.muted)
        } else {
            VStack(alignment: .leading, spacing: 10) {
                LedgerHeader(title: "Your basket", trailing: "\(model.draft.picks.count) stocks")
                BasketBar(parts: model.picked.map { .init(symbol: $0.symbol, bps: model.draft.bps(of: $0.address)) })
                ForEach(model.picked) { c in
                    WeightRow(symbol: c.symbol, bps: model.draft.bps(of: c.address),
                              onStep: { model.draft.step(c.address, by: $0) },
                              onSet: { model.draft.setWeight(c.address, bps: $0) })
                }
                HStack {
                    Text("TOTAL").font(.grotesk(12, .bold, relativeTo: .caption))
                    Spacer()
                    Text(CreateRules.totalText(model.draft.total)).font(.mono(13, .medium, relativeTo: .footnote))
                        .foregroundStyle(model.draft.total == 10_000 ? Ink.gain : Ink.loss)
                }
                .padding(.top, 4)
                .accessibilityElement(children: .combine)
                if model.draft.picks.count == 1 { Notice(text: "Pick at least 2 stocks.", kind: .alert) }
                if model.draft.picks.contains(where: { $0.bps < CreateRules.minWeightBps }) {
                    Notice(text: "Every stock needs a weight of at least 1%.", kind: .alert)
                }
            }
        }
    }
}
