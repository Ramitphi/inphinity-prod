import SwiftUI
import InphinityKit

/// The Feed tab (design canvas D5–D6): news, each with one move under your rules. The rules sit in one line on top
/// (Edit rules opens the four questions); Moves / Maybe / News split the cards as on the site (src/pages/Feed.tsx).
/// Each card is the story, then the move: buy an index that holds it, create one that would, a block that names the
/// rule with a one-tap fix, or nothing to do. The app runs the rule engine only (InphinityKit `MandateRules`, ported
/// from src/lib/mandate.ts): no AI pick, so no confidence squares.
struct FeedView: View {
    @Environment(IndexStore.self) private var store
    @Environment(AppRouter.self) private var router
    @AppStorage("feedMandate") private var mandateJSON = ""
    @AppStorage("feedSkipped") private var skippedRaw = ""
    @State private var feed: FeedResponse?
    @State private var error: String?
    @State private var loading = false
    @State private var refreshes = 0
    @State private var web: WebLink?
    @State private var picked: FeedTab?
    @State private var editing = false
    @State private var undo: RulesUndo?
    @State private var showOff = false
    @State private var trade: TradeRoute?

    struct RulesUndo: Equatable {
        let previous: Mandate
        let text: String
        let tab: FeedTab?
    }

    struct Card: Identifiable {
        let story: NewsItem
        let proposal: Proposal
        var id: String { story.id }
    }

    struct Row: Identifiable {
        let card: Card
        let cta: FeedCta
        let tab: FeedTab
        var id: String { card.id }
    }

    private var mandate: Mandate {
        (mandateJSON.data(using: .utf8)).flatMap { try? JSONDecoder().decode(Mandate.self, from: $0) } ?? .default
    }

    private func save(_ m: Mandate) {
        if let d = try? JSONEncoder().encode(m), let s = String(data: d, encoding: .utf8) { mandateJSON = s }
    }

    private var skipped: [String] { skippedRaw.split(separator: ",").map(String.init) }

    private func setSkipped(_ ids: [String]) { skippedRaw = ids.joined(separator: ",") }

    var body: some View {
        let m = mandate
        let baskets = store.baskets
        let cards = (feed?.items ?? []).map { Card(story: $0, proposal: MandateRules.propose($0.signal, m, indexes: baskets, topic: $0.topic)) }
        let live = cards.filter { $0.proposal.kind != "off-interest" && !skipped.contains($0.id) }
        let ctas = FeedPlan.cta(live.map(\.proposal), signals: live.map(\.story.signal))
        let tabbed = zip(live, ctas).map { Row(card: $0, cta: $1, tab: FeedPlan.tab($0.proposal, cta: $1)) }
        let counts = Dictionary(grouping: tabbed, by: { $0.tab }).mapValues { $0.count }
        let tab = FeedPlan.openTab(counts, picked: picked)
        let shown = tabbed.filter { $0.tab == tab }
        let off = cards.filter { $0.proposal.kind == "off-interest" }
        let lastSkipped = cards.first { $0.id == skipped.last }
        let ready = feed != nil && !store.indexes.isEmpty

        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14, pinnedViews: [.sectionHeaders]) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Feed").font(.grotesk(26, .bold, relativeTo: .largeTitle)).tracking(-0.8)
                    Text(freshness).font(.grotesk(13, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                }
                if let alert = jobAlert { Notice(text: alert, kind: .alert) }
                if let feed, feed.isSample { Notice(text: "Sample stories, not real news\(feed.note.map { " (\($0))" } ?? "").") }

                Section {
                    if let undo {
                        HStack {
                            Text("■ \(undo.text)").font(.grotesk(13, .medium, relativeTo: .footnote))
                            Spacer()
                            Button("Undo") { save(undo.previous); picked = undo.tab; self.undo = nil }
                                .buttonStyle(ChipStyle(on: false, height: 32)).frame(width: 76)
                        }
                        .padding(10).background(Ink.wash).overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
                    }
                    if let error, feed == nil {
                        Notice(text: "Could not load the feed: \(error). Pull to try again.", kind: .alert)
                    }
                    if !ready, error == nil {
                        Text("Loading stories…").font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                            .frame(maxWidth: .infinity).padding(.vertical, 40)
                    }
                    if ready, shown.isEmpty {
                        Text(Self.empty[tab] ?? "").font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                            .frame(maxWidth: .infinity).padding(.vertical, 30).multilineTextAlignment(.center)
                    }
                    ForEach(shown) { row in
                        StoryMoveCard(story: row.card.story, proposal: row.card.proposal, cta: row.cta, mandate: m,
                                      openSource: { web = WebLink(url: $0) },
                                      onBuy: { buy($0) },
                                      onCreate: { create(row.card.proposal) },
                                      onFix: { fix($0, tab: tab) },
                                      onSkip: { setSkipped(skipped + [row.card.id]) })
                            .ledgerCard()
                    }

                    if let lastSkipped {
                        HStack(spacing: 8) {
                            Text("Skipped: \(lastSkipped.story.headline)").font(.grotesk(13, relativeTo: .footnote))
                                .foregroundStyle(Ink.muted).lineLimit(1)
                            Spacer(minLength: 4)
                            if skipped.count > 1 {
                                Button("Show all \(skipped.count)") { setSkipped([]) }.font(.grotesk(13, .bold, relativeTo: .footnote)).underline()
                            }
                            Button("Undo") { setSkipped(skipped.filter { $0 != lastSkipped.id }) }
                                .buttonStyle(ChipStyle(on: false, height: 32)).frame(width: 70)
                        }
                        .foregroundStyle(Ink.ink)
                    }
                    if ready, !off.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 4) {
                                Text("\(off.count) \(off.count == 1 ? "story" : "stories") outside what you follow ·")
                                Button(showOff ? "hide" : "show") { showOff.toggle() }.underline().foregroundStyle(Ink.ink)
                            }
                            if showOff {
                                ForEach(off) { c in
                                    Text("“\(c.story.headline)”" + (c.proposal.theme.map { " · \($0.label)" } ?? ""))
                                }
                            }
                        }
                        .font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                    }

                    Text("Stories from SEC filings and company newsrooms, summarised and tagged by AI models through Bankr; summaries can be wrong, so check the source. Each move follows your rules: your never-hold list and cap are enforced by code. Indexes and matches are live from Base. Not advice; no company or issuer endorses Inphinity. Not available to US persons or in the US, the UK or sanctioned regions.")
                        .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                        .padding(10).overlay(Rectangle().strokeBorder(Ink.ink.opacity(0.3), style: StrokeStyle(lineWidth: 1, dash: [3, 3])))
                    ComplianceFooter()
                } header: {
                    VStack(spacing: 8) {
                        RulesLine(m: m) { editing = true }
                        if ready {
                            LedgerSegments(selection: Binding(get: { tab }, set: { picked = $0; undo = nil }),
                                           options: FeedTab.allCases.map { ($0, "\($0.label) \(counts[$0] ?? 0)") })
                        }
                    }
                    .padding(.vertical, 8)
                    .background(Ink.canvas)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .scrollIndicators(.hidden)
        .background(Ink.canvas)
        .navigationTitle("Feed")
        .navigationBarTitleDisplayMode(.inline)
        .appearanceToolbar()
        .navigationDestination(for: IndexRoute.self) { IndexDetailView(address: $0.address, openBuy: $0.openBuy) }
        .task { if feed == nil { await load() } }
        .refreshable {
            async let f: Void = load()
            async let s: Void = store.refresh()
            _ = await (f, s)
            refreshes += 1
        }
        .sensoryFeedback(.success, trigger: refreshes)
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
        .sheet(item: $trade) { r in TradeSheet(detail: r.detail, initialSide: r.side, initialAmount: r.amount.map { String($0) }) }
        .sheet(isPresented: $editing) {
            RulesEditor(m: m) { save($0) }
                .presentationDetents([.large])
        }
    }

    static let empty: [FeedTab: String] = [
        .move: "No moves under your rules right now. Maybe and News may have something.",
        .maybe: "Nothing here: no close calls or one-tap fixes right now.",
        .news: "No news without a move right now.",
    ]

    private func buy(_ index: IndexBasket) {
        guard let d = store.detail(index.address) else { router.openIndex(index.address); return }
        trade = TradeRoute(detail: d, side: .buy, amount: Int(mandate.amountUsd))
    }

    private func create(_ p: Proposal) {
        guard case .create(_, let weights, let name, let symbol, _) = p else { return }
        let ordered = weights.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.map { (symbol: $0.key, bps: $0.value) }
        router.startCreate(CreateHandoff(weights: ordered, name: name, symbol: symbol,
                                         firstBuyUsd: MandateRules.firstBuy(amountUsd: mandate.amountUsd, seedUsd: StoryMoveCard.seedUsd)))
    }

    /// A one-tap fix from a blocked card changes the rules, with an undo; the story then shows where it now lands.
    private func fix(_ f: MandateFix, tab: FeedTab) {
        let m = mandate
        undo = RulesUndo(previous: m, text: f.maxWeightBps.map { "Your cap is now \(MandateRules.pct($0))." } ?? "Your never-hold list changed.", tab: tab)
        save(m.applying(f))
        picked = nil
    }

    private func load() async {
        loading = true
        defer { loading = false }
        do {
            feed = try await store.api.feed()
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// "New stories 3h ago · checked 5m ago", like the web's freshness line (DECISIONS §37).
    private var freshness: String {
        guard let feed else { return "News, with one move under your rules" }
        var parts: [String] = []
        if let u = feed.updatedAt { parts.append("New stories \(Fmt.ago(u))") }
        if let r = feed.lastRunAt { parts.append("checked \(Fmt.ago(r))") }
        return parts.isEmpty ? "Freshness unknown" : parts.joined(separator: " · ")
    }

    private var jobAlert: String? {
        guard let since = feed?.failingSince else { return nil }
        return "The news job has been failing since \(Fmt.ago(since)); stories may be out of date."
    }
}

/// The rules in one line ("3 themes · max 30% · $50") and the button that opens them.
struct RulesLine: View {
    let m: Mandate
    let edit: () -> Void
    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Your rules").font(.grotesk(11, .bold, relativeTo: .caption2)).foregroundStyle(Ink.muted)
                Text("\(m.interests.count) \(m.interests.count == 1 ? "theme" : "themes") · max \(MandateRules.pct(m.maxWeightBps)) · $\(Int(m.amountUsd))"
                     + (m.exclude.isEmpty ? "" : " · never \(m.exclude.map(MandateRules.tk).joined(separator: " "))"))
                    .font(.mono(13, .bold, relativeTo: .footnote)).lineLimit(1).minimumScaleFactor(0.75)
            }
            Spacer(minLength: 4)
            Button("Edit rules", action: edit).buttonStyle(LedgerButtonStyle(solid: false, height: 36)).frame(width: 104)
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(Ink.paper)
        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
    }
}

/// The four questions behind the rules, as chips (the site's Rules editor).
struct RulesEditor: View {
    @State var m: Mandate
    let save: (Mandate) -> Void
    @Environment(\.dismiss) private var dismiss

    init(m: Mandate, save: @escaping (Mandate) -> Void) {
        _m = State(initialValue: m)
        self.save = save
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    question("What do you follow?", note: "Stories outside these are folded away.") {
                        ChipFlow(items: ThemeId.allCases.map { ($0.rawValue, $0.label) }, on: Set(m.interests.map(\.rawValue))) { id in
                            guard let t = ThemeId(rawValue: id) else { return }
                            m.interests = m.interests.contains(t) ? m.interests.filter { $0 != t } : m.interests + [t]
                        }
                    }
                    question("Never hold", note: "Never bought or proposed, whatever the story.") {
                        ChipFlow(items: MandateRules.universe.map { ($0.symbol, MandateRules.tk($0.symbol)) }, on: Set(m.exclude), mono: true, danger: true) { s in
                            m.exclude = m.exclude.contains(s) ? m.exclude.filter { $0 != s } : m.exclude + [s]
                        }
                    }
                    question("Most in one stock", note: "A new index never puts more than this in one stock.") {
                        ChipFlow(items: Mandate.caps.map { (String($0), MandateRules.pct($0)) }, on: [String(m.maxWeightBps)], mono: true) { v in
                            if let n = Int(v) { m.maxWeightBps = n }
                        }
                    }
                    question("Each bet", note: "What a Buy button spends.") {
                        ChipFlow(items: Mandate.bets.map { (String(Int($0)), "$\(Int($0))") }, on: [String(Int(m.amountUsd))], mono: true) { v in
                            if let n = Double(v) { m.amountUsd = n }
                        }
                    }
                    Text("Your rules stay on this iPhone.").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
                .padding(16)
            }
            .background(Ink.paper)
            .navigationTitle("Your rules")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) { Button("Done") { save(m); dismiss() }.bold() }
            }
        }
    }

    private func question<C: View>(_ title: String, note: String, @ViewBuilder content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.grotesk(17, .bold, relativeTo: .headline))
            Text(note).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
            content()
        }
    }
}

/// Chips that wrap onto as many lines as they need; black when on (loss-red outline for never-hold).
struct ChipFlow: View {
    let items: [(id: String, label: String)]
    let on: Set<String>
    var mono = false
    var danger = false
    let tap: (String) -> Void

    var body: some View {
        WrapLayout(spacing: 6) {
            ForEach(items.indices, id: \.self) { i in
                let item = items[i]
                let isOn = on.contains(item.id)
                Button { tap(item.id) } label: {
                    Text(item.label).font(mono ? .mono(13, .bold, relativeTo: .footnote) : .grotesk(14, .medium, relativeTo: .subheadline))
                        .padding(.horizontal, 12).frame(minHeight: 36)
                        .foregroundStyle(isOn ? (danger ? Ink.loss : Ink.paper) : Ink.ink)
                        .background(isOn ? (danger ? Ink.lossWash : Ink.ink) : Ink.paper)
                        .overlay(Rectangle().strokeBorder(isOn && danger ? Ink.loss : Ink.ink, lineWidth: 1))
                        .strikethrough(isOn && danger)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(isOn ? [.isSelected] : [])
            }
        }
        .sensoryFeedback(.selection, trigger: on)
    }
}

/// A left-to-right layout that wraps to the next line when a row is full.
struct WrapLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, widest: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > 0, x + s.width > width { y += row + spacing; x = 0; row = 0 }
            x += s.width + spacing
            row = max(row, s.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: proposal.width ?? widest, height: y + row)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > bounds.minX, x + s.width > bounds.maxX { y += row + spacing; x = bounds.minX; row = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            row = max(row, s.height)
        }
    }
}

/// One card (D5): the story on top — theme, source, age, skip; headline; the story's stocks; two lines that open in
/// full — then the move under a rule: kicker, a big word, one number, the basket bar, and one button.
struct StoryMoveCard: View {
    let story: NewsItem
    let proposal: Proposal
    let cta: FeedCta
    let mandate: Mandate
    let openSource: (URL) -> Void
    let onBuy: (IndexBasket) -> Void
    let onCreate: () -> Void
    let onFix: (MandateFix) -> Void
    let onSkip: () -> Void

    /// Bankr's minimum first buy for a new stock index when the config hasn't loaded (CreateModel reads the live one).
    static let seedUsd: Double = 100
    @State private var open = false

    private var weak: Bool {
        if case .weak = cta { return true }
        if case .repeat = cta { return true }
        return false
    }
    private var inStory: [String] { MandateRules.storyStocks(story.signal, mandate) }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            storySide
            Hairline()
            moveSide
        }
    }

    // MARK: Story

    private var storySide: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                if let t = proposal.theme {
                    Text(t.label).font(.grotesk(11, .bold, relativeTo: .caption2)).padding(.horizontal, 6).padding(.vertical, 2)
                        .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
                }
                if story.sample {
                    Text("SAMPLE").font(.mono(10, .bold)).padding(.horizontal, 4).padding(.vertical, 1).foregroundStyle(Ink.paper).background(Ink.ink)
                } else {
                    Text(story.source.name).font(.grotesk(12, .medium, relativeTo: .caption)).lineLimit(1)
                }
                Text(Fmt.ago(story.publishedAt)).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                Spacer(minLength: 4)
                Button(action: onSkip) {
                    Image(systemName: "xmark").font(.system(size: 13, weight: .semibold)).frame(width: 32, height: 32)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Skip this story")
            }
            Text(story.headline).font(.grotesk(18, .bold, relativeTo: .headline)).fixedSize(horizontal: false, vertical: true)

            let tags = story.signal.stocks.filter { $0.value >= MandateRules.stockThreshold }.sorted { $0.value > $1.value }.map(\.key)
            WrapLayout(spacing: 4) {
                if tags.isEmpty {
                    Text("No listed stock").font(.mono(11)).foregroundStyle(Ink.muted).padding(.horizontal, 5).padding(.vertical, 2)
                        .overlay(Rectangle().strokeBorder(Ink.ink.opacity(0.3), style: StrokeStyle(lineWidth: 1, dash: [3, 3])))
                }
                ForEach(tags, id: \.self) { s in
                    let no = mandate.exclude.contains(s)
                    Text(MandateRules.tk(s)).font(.mono(11, .bold)).strikethrough(no)
                        .padding(.horizontal, 5).padding(.vertical, 2)
                        .foregroundStyle(no ? Ink.loss : Ink.paper).background(no ? Ink.lossWash : Ink.ink)
                        .accessibilityLabel(no ? "\(MandateRules.tk(s)), on your never-hold list" : MandateRules.tk(s))
                }
            }

            let fact = story.facts.first.map { $0.text.isEmpty ? ($0.quote ?? story.summary) : $0.text } ?? story.summary
            VStack(alignment: .leading, spacing: 6) {
                line("Source says", fact)
                if let read = story.opinions.first { line("Our read · AI", read) }
            }
            HStack(spacing: 6) {
                Button(open ? "Show less" : "Read all") { open.toggle() }.buttonStyle(ChipStyle(on: false, height: 32)).fixedSize()
                if let s = story.source.url, let url = URL(string: s) {
                    Button("Source ↗") { openSource(url) }.buttonStyle(ChipStyle(on: false, height: 32)).fixedSize()
                }
            }
        }
    }

    private func line(_ k: String, _ v: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(k).font(.grotesk(11, .bold, relativeTo: .caption2)).foregroundStyle(Ink.muted)
            Text(v).font(.grotesk(14, relativeTo: .subheadline)).lineLimit(open ? nil : 2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Move

    @ViewBuilder private var moveSide: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(kicker.uppercased()).font(.grotesk(11, .bold, relativeTo: .caption2)).tracking(0.6)
                .foregroundStyle(proposal.kind == "blocked" ? Ink.loss : weak ? Ink.muted : Ink.accent)
            switch proposal {
            case .buy(_, let index, _, _):
                let hot = inStory.filter { index.weights[$0] != nil }
                let exposure = FeedMatch.exposureBps(index.weights, story.signal)
                big(index.symbol)
                stat(MandateRules.pct(exposure), hot.isEmpty ? "is in this story" : "is \(plus(hot))")
                bar(index.weights, hot: hot)
                if weak {
                    NavigationLink(value: IndexRoute(address: index.address)) { Text("See \(index.symbol) →") }
                        .buttonStyle(LedgerButtonStyle(solid: false))
                } else {
                    Button("Buy $\(Int(mandate.amountUsd)) of \(index.symbol)") { onBuy(index) }.buttonStyle(LedgerButtonStyle(solid: true))
                }
            case .create(_, let weights, let name, _, _):
                let first = MandateRules.firstBuy(amountUsd: mandate.amountUsd, seedUsd: Self.seedUsd)
                big(name)
                stat("\(weights.count)", "stocks · max \(MandateRules.pct(weights.values.max() ?? 0)) each")
                bar(weights, hot: inStory)
                if weak {
                    Button("Build this index →", action: onCreate).buttonStyle(LedgerButtonStyle(solid: false))
                } else {
                    Button("Create with $\(Int(first))", action: onCreate).buttonStyle(LedgerButtonStyle(solid: true))
                    if mandate.amountUsd < Self.seedUsd {
                        Text("New index: $\(Int(Self.seedUsd)) minimum first buy").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                    }
                }
            case .blocked(_, let title, let reason, let fixes, _):
                big(title)
                if let cap = fixes.first?.maxWeightBps, !inStory.isEmpty {
                    CapBar(stocks: inStory, capBps: mandate.maxWeightBps)
                    CapBar(stocks: inStory, capBps: cap)
                } else {
                    Text(reason).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted).fixedSize(horizontal: false, vertical: true)
                }
                ForEach(Array(fixes.enumerated()), id: \.offset) { i, f in
                    Button(f.label) { onFix(f) }.buttonStyle(LedgerButtonStyle(solid: i == 0))
                }
                Button("Skip", action: onSkip).buttonStyle(LedgerButtonStyle(solid: false))
            case .noExposure, .offInterest:
                big("No stock on Base")
                Button("Got it", action: onSkip).buttonStyle(LedgerButtonStyle(solid: false))
            }
        }
    }

    private var kicker: String {
        switch proposal {
        case .buy: if case .weak(lowExposure: true) = cta { "Loose fit" } else if weak { "An index holds this" } else { "An index fits" }
        case .create: "No index fits yet"
        case .blocked: "Blocked by your rules"
        default: "Nothing to do"
        }
    }

    private func big(_ s: String) -> some View {
        Text(s).font(.grotesk(24, .bold, relativeTo: .title2)).tracking(-0.6).fixedSize(horizontal: false, vertical: true)
    }

    private func stat(_ n: String, _ text: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(n).font(.mono(17, .bold, relativeTo: .headline))
            Text(text).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
        }
    }

    private func bar(_ w: [String: Int], hot: [String]) -> some View {
        BasketBar(parts: w.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.map { .init(symbol: $0.key, bps: $0.value) },
                  height: 32, hot: Set(hot))
    }

    private func plus(_ list: [String]) -> String {
        list.prefix(3).map(MandateRules.tk).joined(separator: " + ") + (list.count > 3 ? " + \(list.count - 3) more" : "")
    }
}

/// The cap as arithmetic you can see: `stocks` at `capBps` each, and how full that makes the basket.
struct CapBar: View {
    let stocks: [String]
    let capBps: Int
    var body: some View {
        let each = min(capBps, 10_000 / max(1, stocks.count))
        let filled = min(10_000, each * stocks.count)
        HStack(spacing: 8) {
            GeometryReader { geo in
                HStack(spacing: 0) {
                    ForEach(stocks, id: \.self) { s in
                        Text(each >= 1400 ? MandateRules.tk(s) : "").font(.mono(10, .bold)).foregroundStyle(Ink.paper)
                            .frame(width: geo.size.width * CGFloat(each) / 10_000, height: geo.size.height)
                            .background(Ink.ink)
                            .overlay(alignment: .trailing) { Rectangle().fill(Ink.paper).frame(width: 1) }
                    }
                    if filled < 10_000 {
                        Rectangle().fill(.clear)
                            .overlay(Rectangle().strokeBorder(Ink.loss, style: StrokeStyle(lineWidth: 1, dash: [3, 3])))
                    }
                }
            }
            .frame(height: 26)
            .overlay(Rectangle().strokeBorder(Ink.ink, lineWidth: 1))
            Text(MandateRules.pct(filled)).font(.mono(13, .bold)).foregroundStyle(filled < 10_000 ? Ink.loss : Ink.ink).frame(width: 46, alignment: .trailing)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(stocks.count) stocks at \(MandateRules.pct(each)) each make \(MandateRules.pct(filled))")
    }
}
