import SwiftUI
import InphinityKit

/// About: the disclosures (mirroring inphinity.trade/disclosures), how to add the widgets, and the app's version.
struct AboutView: View {
    @State private var web: WebLink?

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Inphinity").font(.grotesk(28, .bold, relativeTo: .largeTitle))
                    Text("Indexes of tokenized stocks on Base. Prices, baskets, news and positions; buy, sell, redeem and create from your own wallet, which signs every transaction. The app holds no keys.")
                        .font(.grotesk(15, relativeTo: .body)).foregroundStyle(Ink.muted)
                }
                Notice(text: Compliance.footer)
            }
            .listRowSeparator(.hidden)

            Section {
                AppearancePicker()
            } header: { Text("Appearance") } footer: {
                Text("Match iPhone (the default) follows Settings → Display & Brightness. The sun / moon button at the top of every tab flips between light and dark; touch and hold it to go back to Match iPhone.")
            }

            Section {
                NavigationLink("Disclosures") { DisclosuresView() }
                Button("Disclosures on inphinity.trade") { web = WebLink(url: Inphinity.disclosures) }
                Button("Open inphinity.trade") { web = WebLink(url: Inphinity.site) }
            } header: { Text("Read first") }

            Section {
                Label("Home Screen: touch and hold an empty spot, tap Edit → Add Widget, search Inphinity. Small follows one index (touch and hold it, then Edit Widget to pick which); medium shows the top three.", systemImage: "square.grid.2x2")
                Label("Lock Screen: touch and hold the Lock Screen, tap Customize → Lock Screen, then add an Inphinity widget above or below the clock.", systemImage: "lock")
                Label("Live Activity: on an index page, tap the bell at the top. It updates while the app is open.", systemImage: "bell.badge")
            } header: { Text("Widgets") }
            .font(.grotesk(14, relativeTo: .subheadline))

            Section {
                LabeledContent("Version", value: Self.version)
                LabeledContent("Data", value: "inphinity.trade API")
                LabeledContent("Analytics", value: "None")
            } header: { Text("App") }
            .font(.grotesk(14, relativeTo: .subheadline))
        }
        .navigationTitle("About")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $web) { SafariView(url: $0.url).ignoresSafeArea() }
    }

    static var version: String {
        let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
        let b = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "?"
        return "\(v) (\(b))"
    }
}

struct DisclosuresView: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("Read this before you trade or create an index. Last updated \(Compliance.lastUpdated).")
                    .font(.grotesk(14, relativeTo: .subheadline)).foregroundStyle(Ink.muted)
                ForEach(Compliance.sections) { section in
                    VStack(alignment: .leading, spacing: 10) {
                        LedgerHeader(title: section.title)
                        ForEach(section.paragraphs, id: \.self) {
                            Text($0).font(.grotesk(15, relativeTo: .body)).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
            .padding(16)
        }
        .background(Ink.paper)
        .navigationTitle("Disclosures")
        .navigationBarTitleDisplayMode(.inline)
    }
}
