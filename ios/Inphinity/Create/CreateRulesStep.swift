import SwiftUI
import InphinityKit

/// Step 2: name, ticker (checked on Bankr as you type), rebalancing, the index fee and the holders' share.
struct CreateRulesStep: View {
    @Bindable var model: CreateModel
    @Binding var path: [CreateStep]
    @FocusState private var field: Field?

    enum Field { case name, ticker }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                CreateStepHeader(step: .rules)
                nameAndTicker
                rebalancing
                fees
                ComplianceFooter()
            }
            .padding(16)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(Ink.paper)
        .navigationTitle("Name & rules")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            StepBar(why: model.nameProblem) {
                Button("Next: review →") { field = nil; path.append(.review) }
                    .buttonStyle(LedgerButtonStyle(solid: true))
                    .disabled(model.nameProblem != nil)
                    .opacity(model.nameProblem != nil ? 0.45 : 1)
            }
        }
        .sensoryFeedback(.selection, trigger: model.draft.rebalance)
        .sensoryFeedback(.selection, trigger: model.draft.feeBps)
        .sensoryFeedback(.warning, trigger: model.tickerFreeNow == false) { _, taken in taken }
    }

    private var tickerStatus: String {
        if model.isCheckingTicker { return "checking…" }
        switch model.tickerFreeNow {
        case .some(true): return "available ✓"
        case .some(false): return "taken"
        case .none: return "2–10 letters or digits"
        }
    }

    private var nameAndTicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(text: "Name", trailing: "\(model.draft.name.count)/\(CreateRules.nameMax)")
            TextField("Magnificent 7", text: Binding(
                get: { model.draft.name },
                set: { model.draft.name = String($0.prefix(CreateRules.nameMax)) }))
                .font(.grotesk(17, relativeTo: .body))
                .textInputAutocapitalization(.words)
                .submitLabel(.next)
                .focused($field, equals: .name)
                .onSubmit { field = .ticker }
                .ledgerField()
                .accessibilityLabel("Index name")

            FieldLabel(text: "Ticker", trailing: tickerStatus).padding(.top, 8)
            TextField("MAG7", text: Binding(
                get: { model.draft.symbol },
                set: { model.draft.symbol = CreateRules.cleanTicker($0) }))
                .font(.mono(17, .medium, relativeTo: .body))
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .focused($field, equals: .ticker)
                .ledgerField(bad: model.tickerFreeNow == false)
                .accessibilityLabel("Ticker")
                .accessibilityValue("\(model.draft.symbol), \(tickerStatus)")
            if model.tickerFreeNow == false {
                Notice(text: "\(model.draft.cleanSymbol) is taken on Bankr. Pick another ticker.", kind: .alert)
            }
            Text("You can add an icon and a description afterwards on bankr.bot.")
                .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
        }
    }

    private var rebalancing: some View {
        VStack(alignment: .leading, spacing: 8) {
            LedgerHeader(title: "Rebalancing")
            ForEach(RebalanceChoice.allCases) { choice in
                OptionRow(title: choice.title, note: choice.note, selected: model.draft.rebalance == choice) {
                    model.draft.rebalance = choice
                }
            }
            if model.draft.rebalance == .autoDrift {
                HStack {
                    Slider(value: Binding(get: { Double(model.draft.drift) }, set: { model.draft.drift = Int($0.rounded()) }),
                           in: Double(CreateRules.driftRange.lowerBound)...Double(CreateRules.driftRange.upperBound),
                           step: Double(CreateRules.driftStep))
                        .accessibilityLabel("Drift threshold")
                        .accessibilityValue("\(model.draft.drift) percent of target")
                    Text("\(model.draft.drift)% of target").font(.mono(14, .medium)).frame(minWidth: 110, alignment: .trailing)
                        .accessibilityHidden(true)
                }
                .sensoryFeedback(.selection, trigger: model.draft.drift)
            }
            if model.draft.preset == .mag7Cap, model.draft.rebalance != .manual {
                Text("The market-cap preset works best with Manual: Auto restores the starting weights.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
            }
        }
    }

    private var fees: some View {
        let bounds = model.feeBounds
        let split = model.draft.feeSplit
        return VStack(alignment: .leading, spacing: 10) {
            LedgerHeader(title: "Index fee on every buy and sell")
            HStack(spacing: 8) {
                ForEach(CreateRules.feeChoices, id: \.self) { f in
                    let on = model.draft.feeBps == f
                    Button { model.draft.feeBps = f } label: {
                        Text(String(format: "%.2f%%", Double(f) / 100))
                            .font(.mono(15, .medium))
                            .frame(maxWidth: .infinity, minHeight: 40)
                            .foregroundStyle(on ? Ink.paper : Ink.ink)
                            .background(on ? Ink.ink : Ink.card)
                            .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .disabled(f < bounds.min || f > bounds.max)
                    .accessibilityLabel("Fee \(Fmt.bps(f))")
                    .accessibilityAddTraits(on ? [.isSelected] : [])
                }
            }

            FieldLabel(text: "Share of your fee to holders", trailing: "\(model.draft.holderPct)%").padding(.top, 6)
            Slider(value: Binding(get: { Double(model.draft.holderPct) }, set: { model.draft.holderPct = Int($0.rounded()) }),
                   in: 0...100, step: 1)
                .accessibilityLabel("Share of your fee to holders")
                .accessibilityValue("\(model.draft.holderPct) percent")

            VStack(spacing: 0) {
                KVRow(key: "Bankr (\(CreateRules.bankrFeeSharePct)% of the fee)", value: CreateRules.feePart(split.bankr))
                KVRow(key: "You, the creator", value: CreateRules.feePart(split.creator))
                KVRow(key: "Holders", value: CreateRules.feePart(split.holders))
            }
            Text("Bankr keeps 40% of the fee; you split the rest with holders.")
                .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
            Label("The fee can never be changed later.", systemImage: "lock")
                .font(.grotesk(13, .bold, relativeTo: .footnote))
        }
    }
}
