import SwiftUI
import InphinityKit

@main
struct InphinityApp: App {
    @State private var store = IndexStore()
    @State private var activities = LiveActivityController()
    @State private var wallet = WalletStore()
    @State private var eligibility = EligibilityStore()
    @AppStorage(Appearance.storageKey) private var appearance = Appearance.system.rawValue

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(activities)
                .environment(wallet)
                .environment(eligibility)
                .tint(Ink.accent)
                .onAppear { Appearance.apply(appearance) }
                .onChange(of: appearance) { _, raw in Appearance.apply(raw) }
        }
    }
}

/// The five tabs. Widget and Live Activity taps arrive as `inphinity://index/0x…` and open that index; a wallet app
/// returning after a WalletConnect request also opens `inphinity://`, which the wallet store handles first.
struct RootView: View {
    enum Tab: Hashable { case indexes, feed, create, portfolio, about }

    @Environment(IndexStore.self) private var store
    @Environment(LiveActivityController.self) private var activities
    @Environment(WalletStore.self) private var wallet
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab: Tab = .indexes
    @State private var indexPath = NavigationPath()
    @State private var createSigner = CreateSigner()

    var body: some View {
        TabView(selection: $tab) {
            NavigationStack(path: $indexPath) {
                IndexListView()
                    .navigationDestination(for: IndexRoute.self) { IndexDetailView(address: $0.address) }
            }
            .tabItem { Label("Indexes", systemImage: "square.grid.2x2") }
            .tag(Tab.indexes)

            NavigationStack { FeedView() }
                .tabItem { Label("Feed", systemImage: "newspaper") }
                .tag(Tab.feed)

            // Its own NavigationStack inside: the three steps are pushed on it.
            // With a wallet connected, "Create onchain" signs here (DECISIONS §47); otherwise the web hand-off.
            CreateView()
                .environment(\.indexCreator, wallet.isConnected ? WalletIndexCreator(signer: createSigner, wallet: wallet) as (any IndexCreating)? : nil)
                .sheet(isPresented: Binding(get: { createSigner.session != nil }, set: { if !$0 { createSigner.dismiss() } })) {
                    CreateSigningSheet(signer: createSigner)
                }
                .tabItem { Label("Create", systemImage: "plus.square.on.square") }
                .tag(Tab.create)

            NavigationStack { PortfolioView() }
                .tabItem { Label("Portfolio", systemImage: "briefcase") }
                .tag(Tab.portfolio)

            NavigationStack { AboutView() }
                .tabItem { Label("About", systemImage: "info.square") }
                .tag(Tab.about)
        }
        .task { await store.loadIfNeeded() }
        .onOpenURL { url in
            if wallet.handle(url) { return }
            guard let address = DeepLink.indexAddress(url) else { return }
            tab = .indexes
            indexPath = NavigationPath([IndexRoute(address: address)])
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
}
