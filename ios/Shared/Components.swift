import SwiftUI
import InphinityKit

/// A 1-point rule in ink, the ledger look's divider.
struct Hairline: View {
    var dashed = false
    var body: some View {
        if dashed {
            Line().stroke(Ink.ink, style: StrokeStyle(lineWidth: 1, dash: [3, 3])).frame(height: 1)
        } else {
            Rectangle().fill(Ink.ink).frame(height: 1)
        }
    }
    private struct Line: Shape {
        func path(in rect: CGRect) -> Path {
            var p = Path()
            p.move(to: CGPoint(x: 0, y: rect.midY))
            p.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
            return p
        }
    }
}

/// A 24h change: ▲ +1.17% in green, ▼ −0.42% in red, with a spoken label (the web's chip, DECISIONS §33).
struct ChangeText: View {
    let pct: Double?
    var size: CGFloat = 15
    var showArrow = true

    var body: some View {
        HStack(spacing: 3) {
            if showArrow, pct != nil, NavMath.direction(pct) != .flat {
                Text(NavMath.direction(pct) == .up ? "▲" : "▼").font(.system(size: size * 0.72, weight: .bold))
            }
            Text(Fmt.pct(pct)).font(.mono(size, .bold)).monospacedDigit()
        }
        .foregroundStyle(Ink.change(pct))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Self.spoken(pct))
    }

    static func spoken(_ pct: Double?) -> String {
        guard let pct else { return "24 hour change unknown" }
        let v = String(format: "%.2f", abs(pct))
        switch NavMath.direction(pct) {
        case .up: return "up \(v) percent in 24 hours"
        case .down: return "down \(v) percent in 24 hours"
        case .flat: return "unchanged in 24 hours"
        }
    }
}

/// A change in a tinted square chip with a 1-point edge in the same colour (list cards, widgets).
struct ChangeChip: View {
    let pct: Double?
    var size: CGFloat = 13
    var body: some View {
        ChangeText(pct: pct, size: size)
            .padding(.horizontal, 7).frame(minHeight: size + 11)
            .background(Ink.changeWash(pct))
            .overlay(Rectangle().strokeBorder(NavMath.direction(pct) == .flat ? Ink.ink : Ink.change(pct), lineWidth: 1))
    }
}

/// A light line of NAV points, coloured by the direction over the series. Drawn with a Path so widgets stay cheap.
struct Sparkline: View {
    let values: [Double]
    var color: Color? = nil
    var lineWidth: CGFloat = 1.5

    var body: some View {
        GeometryReader { geo in
            let ys = NavMath.normalized(values)
            if ys.count > 1 {
                Path { p in
                    for (i, y) in ys.enumerated() {
                        let pt = CGPoint(x: geo.size.width * CGFloat(i) / CGFloat(ys.count - 1),
                                         y: geo.size.height * (1 - CGFloat(y)))
                        if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
                    }
                }
                .stroke(color ?? Ink.change(trend), style: StrokeStyle(lineWidth: lineWidth, lineCap: .square, lineJoin: .miter))
            } else {
                Rectangle().fill(Ink.muted.opacity(0.4)).frame(height: 1).frame(maxHeight: .infinity)
            }
        }
        .accessibilityHidden(true)
    }

    private var trend: Double? {
        guard let f = values.first, let l = values.last, f > 0 else { return nil }
        return (l - f) / f * 100
    }
}

/// The basket as one bar: a segment per stock, as wide as its weight, largest first, in greys that lighten to white
/// (`Ink.tone`), each with its ticker and its weight where it fits (the web's BasketBar, DECISIONS §32). `hot` stocks
/// (a story's companies) are drawn in ink. `Part.note` replaces the weight line (dollars in "where it goes").
struct BasketBar: View {
    struct Part: Identifiable {
        let symbol: String
        let bps: Int
        var note: String? = nil
        var id: String { symbol }
        init(symbol: String, bps: Int, note: String? = nil) { self.symbol = symbol; self.bps = bps; self.note = note }
    }
    let parts: [Part]
    var height: CGFloat = 40
    var hot: Set<String> = []
    /// False draws equal grey segments with tickers only (weights not loaded yet).
    var showWeights = true

    var body: some View {
        GeometryReader { geo in
            let total = CGFloat(max(1, parts.reduce(0) { $0 + $1.bps }))
            HStack(spacing: 0) {
                ForEach(Array(parts.enumerated()), id: \.element.id) { i, part in
                    let share = CGFloat(part.bps) / total
                    let w = geo.size.width * share
                    let isHot = hot.contains(part.symbol)
                    ZStack {
                        Rectangle().fill(isHot ? Ink.ink : Ink.tone(i, of: parts.count))
                        VStack(spacing: 1) {
                            if share >= 0.1 || w > 44 { Text(Fmt.ticker(part.symbol)).font(.mono(10, .bold)) }
                            if showWeights, share >= 0.12 || w > 52 {
                                Text(part.note ?? Self.weight(share)).font(.mono(9.5))
                            }
                        }
                        .lineLimit(1).minimumScaleFactor(0.7)
                        .foregroundStyle(isHot ? Ink.paper : Ink.barText)
                        .padding(.horizontal, 2)
                    }
                    .frame(width: max(2, w))
                    .overlay(alignment: .trailing) {
                        if i < parts.count - 1 { Rectangle().fill(isHot ? Ink.paper : Ink.ink).frame(width: 1) }
                    }
                }
            }
        }
        .frame(height: height)
        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
        .accessibilityElement(children: .ignore)
        // Weights only once they're known: the placeholder parts are equal and would read as "0.01%" each.
        .accessibilityLabel("Basket: " + parts.map { showWeights ? "\(Fmt.ticker($0.symbol)) \($0.note ?? Fmt.bps($0.bps))" : Fmt.ticker($0.symbol) }.joined(separator: ", "))
    }

    /// "30%" or "21.9%", as the web prints a segment's weight.
    static func weight(_ share: CGFloat) -> String {
        let v = Double(share) * 100
        return abs(v - v.rounded()) < 0.05 ? String(format: "%.0f%%", v) : String(format: "%.1f%%", v)
    }
}

/// A label over a figure, for fact rows.
struct Fact: View {
    let label: String
    let value: String
    var mono = true
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label.uppercased()).font(.grotesk(11, .medium, relativeTo: .caption2)).tracking(0.6).foregroundStyle(Ink.muted)
            Text(value).font(mono ? .mono(15, .medium) : .grotesk(15, .medium)).foregroundStyle(Ink.ink).monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Cards

/// A raised ledger card: paper face, a 1-point edge, and a hard offset block behind it (no blur), so it reads as an
/// object on the page in the web's square-cornered style. Pressing pushes it down into its shadow.
struct LedgerCard: ViewModifier {
    var pressed = false
    static let lift: CGFloat = 5

    func body(content: Content) -> some View {
        let shift = pressed ? Self.lift - 1 : 0
        content
            .padding(.horizontal, 18)
            .padding(.top, 16)
            .padding(.bottom, 18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Ink.card)
            .overlay(Rectangle().strokeBorder(Ink.cardEdge, lineWidth: 1))
            .offset(x: shift, y: shift)
            .background(
                Rectangle().fill(Ink.cardShadow).offset(x: Self.lift, y: Self.lift)
            )
            .padding(.trailing, Self.lift)
            .padding(.bottom, Self.lift)
            .contentShape(Rectangle())
    }
}

extension View {
    func ledgerCard(pressed: Bool = false) -> some View { modifier(LedgerCard(pressed: pressed)) }
}

/// For a NavigationLink or Button whose label is a card: the card sinks while pressed, with a light tap.
struct LedgerCardButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .ledgerCard(pressed: configuration.isPressed)
            .animation(.spring(response: 0.18, dampingFraction: 0.8), value: configuration.isPressed)
            .sensoryFeedback(.impact(weight: .light), trigger: configuration.isPressed) { _, new in new }
    }
}
