import SwiftUI
import InphinityKit

@main
struct InphinityApp: App {
    @State private var store = IndexStore()
    @State private var activities = LiveActivityController()
    @State private var wallet = WalletStore()
    @State private var eligibility = EligibilityStore()
    @State private var router = AppRouter()
    @AppStorage(Appearance.storageKey) private var appearance = Appearance.system.rawValue

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(activities)
                .environment(wallet)
                .environment(eligibility)
                .environment(router)
                .tint(Ink.accent)
                .onAppear { Appearance.apply(appearance) }
                .onChange(of: appearance) { _, raw in Appearance.apply(raw) }
        }
    }
}

/// What any screen can ask of the app: switch tab, start Create with a basket, open About. One per app.
@MainActor
@Observable
final class AppRouter {
    var tab: RootView.Tab = .indexes
    var indexPath = NavigationPath()
    /// A basket for Create to load (from a Feed card or the Stocks tab); Create takes it and clears it.
    var createHandoff: CreateHandoff?
    var showAbout = false

    func openIndex(_ address: String) {
        tab = .indexes
        indexPath = NavigationPath([IndexRoute(address: address)])
    }

    func startCreate(_ handoff: CreateHandoff) {
        createHandoff = handoff
        tab = .create
    }
}

/// A basket handed to Create: weights by Bankr symbol (AAPLc), and optionally a name, ticker and first buy.
struct CreateHandoff: Equatable {
    var weights: [(symbol: String, bps: Int)]
    var name: String? = nil
    var symbol: String? = nil
    var firstBuyUsd: Double? = nil

    static func == (a: CreateHandoff, b: CreateHandoff) -> Bool {
        a.weights.map(\.symbol) == b.weights.map(\.symbol) && a.weights.map(\.bps) == b.weights.map(\.bps)
            && a.name == b.name && a.symbol == b.symbol && a.firstBuyUsd == b.firstBuyUsd
    }
}

/// The five tabs, as on the site: Indexes, Feed, Create, Portfolio, Stocks (About moved to the ••• menu). Widget and Live Activity taps arrive as `inphinity://index/0x…` and open that index; a wallet app
/// returning after a WalletConnect request also opens `inphinity://`, which the wallet store handles first.
struct RootView: View {
    enum Tab: Hashable { case indexes, feed, create, portfolio, stocks }

    @Environment(IndexStore.self) private var store
    @Environment(LiveActivityController.self) private var activities
    @Environment(WalletStore.self) private var wallet
    @Environment(AppRouter.self) private var router
    @Environment(\.scenePhase) private var scenePhase
    @State private var createSigner = CreateSigner()

    var body: some View {
        @Bindable var router = router
        TabView(selection: $router.tab) {
            NavigationStack(path: $router.indexPath) {
                IndexListView()
                    .navigationDestination(for: IndexRoute.self) { IndexDetailView(address: $0.address, openBuy: $0.openBuy) }
            }
            .tabItem { Label("Indexes", systemImage: "square.grid.2x2") }
            .tag(Tab.indexes)

            NavigationStack { FeedView() }
                .tabItem { Label("Feed", systemImage: "newspaper") }
                .tag(Tab.feed)

            // Its own NavigationStack inside: the three steps are pushed on it.
            // With a wallet connected, "Create onchain" signs here (DECISIONS §47); otherwise the web hand-off.
            CreateView()
                .environment(\.indexCreator, wallet.isConnected && Features.inAppCreate ? WalletIndexCreator(signer: createSigner, wallet: wallet) as (any IndexCreating)? : nil)
                .sheet(isPresented: Binding(get: { createSigner.session != nil }, set: { if !$0 { createSigner.dismiss() } })) {
                    CreateSigningSheet(signer: createSigner)
                }
                .tabItem { Label("Create", systemImage: "plus.square.on.square") }
                .tag(Tab.create)

            NavigationStack { PortfolioView() }
                .tabItem { Label("Portfolio", systemImage: "briefcase") }
                .tag(Tab.portfolio)

            NavigationStack { StocksView() }
                .tabItem { Label("Stocks", systemImage: "chart.bar") }
                .tag(Tab.stocks)
        }
        .sheet(isPresented: $router.showAbout) {
            NavigationStack {
                AboutView()
                    .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { router.showAbout = false } } }
            }
        }
        .task { await store.loadIfNeeded() }
        .onOpenURL { url in
            if wallet.handle(url) { return }
            guard let address = DeepLink.indexAddress(url) else { return }
            router.openIndex(address)
        }
        .onChange(of: scenePhase) { _, phase in
            // A followed index's Live Activity is refreshed while the app is in front (v1 has no push updates).
            if phase == .active { activities.resume(api: store.api) } else { activities.pause() }
        }
    }
}

/// A pushed index page. Its own type so any tab can push one by address.
struct IndexRoute: Hashable {
    let address: String
    /// Open the buy sheet on arrival (the Buy button on an index card).
    var openBuy = false
}

/// Build-time switches, read from Info.plist (set in project.yml).
enum Features {
    /// Create signs a new index in the app when YES; otherwise Create hands the index to inphinity.trade to finish.
    /// NO in builds for Apple's review (guideline 3.1.5(iv), DECISIONS §51); YES for internal TestFlight builds.
    static let inAppCreate: Bool = (Bundle.main.object(forInfoDictionaryKey: "InphinityInAppCreate") as? String)?.uppercased() == "YES"
}
