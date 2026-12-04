import SwiftUI
import InphinityKit

/// The three steps, as on the web: Basket → Name & rules → Review & create.
enum CreateStep: Int, Hashable, CaseIterable {
    case basket = 1, rules, review
    var title: String {
        switch self {
        case .basket: "Basket"
        case .rules: "Rules"
        case .review: "Review"
        }
    }
}

/// Which `IndexCreating` the Review step uses. Nil (the default) means the web hand-off; the wallet work sets its own
/// signer here, e.g. `.environment(\.indexCreator, WalletIndexCreator(...))` on the Create tab (DECISIONS §46).
private struct IndexCreatorKey: EnvironmentKey {
    static let defaultValue: (any IndexCreating)? = nil
}

extension EnvironmentValues {
    var indexCreator: (any IndexCreating)? {
        get { self[IndexCreatorKey.self] }
        set { self[IndexCreatorKey.self] = newValue }
    }
}

/// "STEP 1 OF 3" with the three steps as a ledger strip.
struct CreateStepHeader: View {
    let step: CreateStep
    var body: some View {
        // One line of three boxes (design canvas D7): done and current in ink, the rest outlined.
        HStack(spacing: 0) {
            ForEach(CreateStep.allCases, id: \.self) { s in
                let on = s.rawValue <= step.rawValue
                Text("\(s.rawValue) · \(s.title)")
                    .font(.grotesk(13, s == step ? .bold : .medium, relativeTo: .footnote))
                    .frame(maxWidth: .infinity, minHeight: 34)
                    .foregroundStyle(on ? Ink.paper : Ink.muted)
                    .background(on ? Ink.ink : Ink.paper)
                    .overlay(alignment: .trailing) { if s != .review { Rectangle().fill(on ? Ink.paper.opacity(0.4) : Ink.ink).frame(width: 1) } }
            }
        }
        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Step \(step.rawValue) of 3, \(step.title)")
    }
}

/// A key and a value on one line, the web's KV.
struct KVRow: View {
    let key: String
    let value: String
    var mono = true
    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(key).font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
            Spacer(minLength: 12)
            Text(value).font(mono ? .mono(14, .medium, relativeTo: .subheadline) : .grotesk(14, .medium, relativeTo: .subheadline))
                .multilineTextAlignment(.trailing).monospacedDigit()
        }
        .padding(.vertical, 6)
        .overlay(alignment: .bottom) { Hairline(dashed: true).opacity(0.25) }
        .accessibilityElement(children: .combine)
    }
}

/// A stock tile on the Basket step: ticker, short name, depth at 2%. Filled ink when in the basket.
struct StockTile: View {
    let component: EligibleComponent
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 3) {
                Text(Fmt.ticker(component.symbol)).font(.mono(15, .bold, relativeTo: .headline))
                Text(CreateRules.shortName(component.name)).font(.grotesk(11, relativeTo: .caption)).lineLimit(1)
                Spacer(minLength: 0)
                Text(Fmt.usdCompact(component.depth2PctUsd)).font(.mono(10, relativeTo: .caption2)).lineLimit(1).opacity(0.75)
            }
            .minimumScaleFactor(0.8)
            .foregroundStyle(selected ? Ink.paper : Ink.ink)
            .padding(8)
            .frame(maxWidth: .infinity, minHeight: 66, alignment: .topLeading)
            .overlay(alignment: .topTrailing) {
                Image(systemName: selected ? "checkmark" : "plus").font(.system(size: 11, weight: .bold)).padding(6)
                    .foregroundStyle(selected ? Ink.paper : Ink.muted)
            }
            .background(selected ? Ink.ink : Ink.card)
            .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(Fmt.ticker(component.symbol)), \(CreateRules.shortName(component.name))")
        .accessibilityValue("Largest trade at 2% price impact \(Fmt.usdCompact(component.depth2PctUsd))")
        .accessibilityAddTraits(selected ? [.isSelected] : [])
        .accessibilityHint(selected ? "Removes it from the basket" : "Adds it to the basket")
    }
}

/// One basket row: ticker, weight bar, − / typed % / +. VoiceOver: the row is adjustable (swipe up or down = ±1%).
struct WeightRow: View {
    let symbol: String
    let bps: Int
    let onStep: (Int) -> Void
    let onSet: (Double) -> Void

    @State private var draft: String?
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(Fmt.ticker(symbol)).font(.mono(14, .bold, relativeTo: .subheadline))
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Rectangle().fill(Ink.wash)
                        Rectangle().fill(Ink.ink).frame(width: geo.size.width * CGFloat(min(10_000, max(0, bps))) / 10_000)
                    }
                }
                .frame(height: 6)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(Fmt.ticker(symbol)) weight")
            .accessibilityValue(Fmt.bps(bps))
            .accessibilityAdjustableAction { direction in
                switch direction {
                case .increment: onStep(100)
                case .decrement: onStep(-100)
                @unknown default: break
                }
            }

            Button { onStep(-100) } label: { Image(systemName: "minus").frame(width: 34, height: 34) }
                .buttonStyle(.plain).overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
                .disabled(bps <= 0)
                .accessibilityLabel("Decrease \(Fmt.ticker(symbol)) weight")

            HStack(spacing: 2) {
                TextField("0", text: Binding(
                    get: { shown },
                    set: { new in
                        let v = new.replacingOccurrences(of: ",", with: ".")
                        guard v.range(of: #"^\d{0,3}(\.\d{0,2})?$"#, options: .regularExpression) != nil else { return }
                        draft = v
                        onSet((Double(v) ?? 0) * 100)
                    }))
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.trailing)
                    .font(.mono(15, .medium, relativeTo: .body))
                    .focused($focused)
                    .frame(width: 58)
                    .accessibilityLabel("\(Fmt.ticker(symbol)) weight percent")
                Text("%").font(.mono(13, relativeTo: .footnote)).foregroundStyle(Ink.muted).accessibilityHidden(true)
            }
            .padding(.horizontal, 6)
            .frame(height: 34)
            .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))

            Button { onStep(100) } label: { Image(systemName: "plus").frame(width: 34, height: 34) }
                .buttonStyle(.plain).overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
                .disabled(bps >= 10_000)
                .accessibilityLabel("Increase \(Fmt.ticker(symbol)) weight")
        }
        .foregroundStyle(Ink.ink)
        .onChange(of: focused) { _, now in if !now { draft = nil } }
    }

    /// Keeps "33." while typing; shows the weight when a step or preset changed it (the web's WeightInput).
    private var shown: String {
        if let draft, Int(((Double(draft) ?? 0) * 100).rounded()) == bps { return draft }
        return bps % 100 == 0 ? String(bps / 100) : String(format: "%g", Double(bps) / 100)
    }
}

/// A radio row: bold title and a note; the chosen one is outlined in signal blue.
struct OptionRow: View {
    let title: String
    let note: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                    .foregroundStyle(selected ? Ink.accent : Ink.muted)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.grotesk(15, .bold, relativeTo: .body))
                    Text(note).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                }
                Spacer(minLength: 0)
            }
            .foregroundStyle(Ink.ink)
            .padding(12)
            .background(Ink.card)
            .overlay(Rectangle().strokeBorder(selected ? Ink.signal : Ink.ink.opacity(0.3), lineWidth: selected ? 2 : 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected ? [.isSelected] : [])
    }
}

/// The pinned bar at the bottom of a step: why Next is off, then the buttons.
struct StepBar<Buttons: View>: View {
    let why: String?
    @ViewBuilder let buttons: Buttons

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let why {
                Text(why).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.loss)
                    .accessibilityLabel("Can't continue yet: \(why)")
            }
            HStack(spacing: 10) { buttons }
        }
        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 8)
        .background(Ink.paper)
        .overlay(alignment: .top) { Hairline() }
    }
}

/// A small upper-case label over a control.
struct FieldLabel: View {
    let text: String
    var trailing: String? = nil
    var body: some View {
        HStack {
            Text(text.uppercased()).font(.grotesk(11, .bold, relativeTo: .caption2)).tracking(0.6)
            Spacer()
            if let trailing { Text(trailing).font(.grotesk(12, relativeTo: .caption)) }
        }
        .foregroundStyle(Ink.muted)
    }
}

extension View {
    /// The ledger text field: square, ink edge, wash fill.
    func ledgerField(bad: Bool = false) -> some View {
        self.padding(.horizontal, 12)
            .frame(minHeight: 46)
            .background(Ink.card)
            .overlay(Rectangle().strokeBorder(bad ? Ink.loss : Ink.ink, lineWidth: 1))
    }
}
