import SwiftUI
import InphinityKit

/// The Feed tab, read-only: the stories from inphinity.trade's ingest job, each ending with the index that holds
/// the story's companies (by holdings only, not a recommendation) and a link to it.
struct FeedView: View {
    @Environment(IndexStore.self) private var store
    @State private var feed: FeedResponse?
    @State private var error: String?
    @State private var loading = false
    @State private var refreshes = 0
    @State private var web: WebLink?

    var body: some View {
        // A ScrollView, not a List: each card holds its own links (index, source), which a List row would swallow.
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("News, and the index that holds it.").font(.grotesk(26, .bold, relativeTo: .largeTitle))
                    Text(freshness).font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                }
                if let alert = jobAlert { Notice(text: alert, kind: .alert) }
                if let feed, feed.isSample {
                    Notice(text: "Sample stories, not real news\(feed.note.map { " (\($0))" } ?? "").")
                }
                if let error, feed == nil {
                    Notice(text: "Could not load the feed: \(error). Pull to try again.", kind: .alert)
                }
                if feed == nil, loading { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }

                ForEach(feed?.items ?? []) { story in
                    StoryCard(story: story, match: FeedMatch.best(for: story.signal, among: store.baskets),
                              change: { store.change($0) }, openSource: { web = WebLink(url: $0) })
                        .ledgerCard()
                }

                Text("Stories come from company newsrooms and SEC filings, summarised and tagged by a model. \"Opinion\" lines are Inphinity's, never the company's. An index is linked when it holds the story's companies; that is not advice or a recommendation.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                ComplianceFooter()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .scrollIndicators(.hidden)
        .background(Ink.canvas)
        .navigationTitle("Feed")
        .navigationBarTitleDisplayMode(.inline)
        .appearanceToolbar()
        .navigationDestination(for: IndexRoute.self) { IndexDetailView(address: $0.address) }
        .task { if feed == nil { await load() } }
        .refreshable {
            async let f: Void = load()
            async let s: Void = store.refresh()
            _ = await (f, s)
            refreshes += 1
        }
        .sensoryFeedback(.success, trigger: refreshes)
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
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

    /// "Updated 3h ago · checked 5m ago", like the web's freshness line (DECISIONS §37).
    private var freshness: String {
        guard let feed else { return "Stories from company newsrooms and SEC filings" }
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

/// One story: source and time, headline, summary, a quoted fact, an opinion line, and the linked index.
struct StoryCard: View {
    let story: NewsItem
    let match: StoryMatch?
    let change: (String) -> Double?
    let openSource: (URL) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                if story.sample {
                    Text("SAMPLE").font(.mono(10, .bold)).padding(.horizontal, 4).padding(.vertical, 1)
                        .foregroundStyle(Ink.paper).background(Ink.ink)
                }
                Text(story.source.name).font(.grotesk(12, .medium, relativeTo: .caption)).lineLimit(1)
                Text("· \(Fmt.ago(story.publishedAt))").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                Spacer()
                if let s = story.symbol { Text(Fmt.ticker(s)).font(.mono(11, .bold)).foregroundStyle(Ink.muted) }
            }

            Text(story.headline).font(.grotesk(18, .bold, relativeTo: .headline)).fixedSize(horizontal: false, vertical: true)
            Text(story.summary).font(.grotesk(15, relativeTo: .body)).foregroundStyle(Ink.ink.opacity(0.85))
                .fixedSize(horizontal: false, vertical: true)

            if let fact = story.facts.first, let quote = fact.quote {
                HStack(alignment: .top, spacing: 8) {
                    Rectangle().fill(Ink.ink).frame(width: 2)
                    Text("“\(quote)”").font(.grotesk(13, relativeTo: .footnote)).italic().foregroundStyle(Ink.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
                .accessibilityLabel("Quote from the source: \(quote)")
            }

            if let opinion = story.opinions.first {
                Text("Opinion (Inphinity's): \(opinion)").font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }

            let themes = FeedMatch.themes(story.signal)
            if !themes.isEmpty {
                HStack(spacing: 6) {
                    ForEach(themes.prefix(3), id: \.self) {
                        Text($0).font(.grotesk(11, .medium, relativeTo: .caption2)).padding(.horizontal, 6).padding(.vertical, 2)
                            .overlay(Rectangle().stroke(Ink.ink.opacity(0.3), lineWidth: 1))
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityLabel("Themes: " + themes.joined(separator: ", "))
            }

            matchRow

            if let s = story.source.url, let url = URL(string: s) {
                Button { openSource(url) } label: {
                    Label("Read the source", systemImage: "doc.text").font(.grotesk(13, .medium, relativeTo: .footnote))
                }
                .buttonStyle(.borderless)
            }
        }
    }

    @ViewBuilder
    private var matchRow: some View {
        if let match {
            NavigationLink(value: IndexRoute(address: match.index.address)) {
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(match.isStrong ? "HOLDS THIS STORY" : "HOLDS A LITTLE OF IT")
                            .font(.grotesk(10, .bold, relativeTo: .caption2)).tracking(0.6)
                            .foregroundStyle(match.isStrong ? Ink.accent : Ink.muted)
                        Text(match.index.symbol).font(.grotesk(17, .bold, relativeTo: .headline))
                        Text("\(Fmt.bps(match.exposureBps)) in \(match.companies.map(Fmt.ticker).joined(separator: ", "))")
                            .font(.mono(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                    }
                    Spacer()
                    ChangeChip(pct: change(match.index.address), size: 12)
                }
                .padding(10)
                .background(match.isStrong ? Ink.wash : Color.clear)
                .overlay(Rectangle().stroke(match.isStrong ? Ink.ink : Ink.ink.opacity(0.3), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(match.index.symbol) holds \(Fmt.bps(match.exposureBps)) in this story's companies. Opens the index.")
        } else if !FeedMatch.companies(story.signal).isEmpty {
            Text("No index on Base holds \(FeedMatch.companies(story.signal).prefix(3).map(Fmt.ticker).joined(separator: ", ")) yet. You can build one on inphinity.trade.")
                .font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
        }
    }
}
