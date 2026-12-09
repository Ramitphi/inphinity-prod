import SwiftUI
import UIKit
import InphinityKit

/// The app's look (asked by Ramit, 4 Dec 2026): follow the iPhone's setting, or always light, or always dark. Saved on
/// the device. Applied to every window through UIKit's `overrideUserInterfaceStyle`, so sheets, Safari View and the
/// wallet picker follow it too, and the dynamic colours in `Ink` resolve for the chosen mode.
enum Appearance: String, CaseIterable, Identifiable {
    case system, light, dark

    static let storageKey = "appearance"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .system: "Match iPhone"
        case .light: "Light"
        case .dark: "Dark"
        }
    }

    var symbol: String {
        switch self {
        case .system: "circle.lefthalf.filled"
        case .light: "sun.max"
        case .dark: "moon"
        }
    }

    var style: UIUserInterfaceStyle {
        switch self {
        case .system: .unspecified
        case .light: .light
        case .dark: .dark
        }
    }

    /// Sets the style on every window the app has open.
    @MainActor static func apply(_ raw: String) {
        let style = (Appearance(rawValue: raw) ?? .system).style
        for scene in UIApplication.shared.connectedScenes {
            guard let windows = (scene as? UIWindowScene)?.windows else { continue }
            for window in windows { window.overrideUserInterfaceStyle = style }
        }
    }
}

/// The theme switch, top right on every tab, next to •••: one tap flips light ↔ dark from whatever is showing now;
/// "Match iPhone" (the default, so the app starts in the phone's own theme) is in the ••• menu and on a long press.
struct AppearanceButton: View {
    @AppStorage(Appearance.storageKey) private var raw = Appearance.system.rawValue
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Button {
            raw = (scheme == .dark ? Appearance.light : Appearance.dark).rawValue
        } label: {
            Image(systemName: scheme == .dark ? "sun.max" : "moon")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(Ink.ink)
                .frame(width: 34, height: 34)
                .overlay(Rectangle().stroke(Ink.ink, lineWidth: 1))
                .contentShape(Rectangle())
        }
        .contextMenu {
            Picker("Appearance", selection: $raw) {
                ForEach(Appearance.allCases) { Label($0.label, systemImage: $0.symbol).tag($0.rawValue) }
            }
        }
        .sensoryFeedback(.selection, trigger: raw)
        .accessibilityLabel(scheme == .dark ? "Switch to light" : "Switch to dark")
        .accessibilityValue((Appearance(rawValue: raw) ?? .system).label)
    }
}

/// The ••• menu at the top right of every tab: About & disclosures, the appearance choice, the widgets help, the
/// wallet, and the version. About lives here now that Stocks has its tab.
struct MoreMenu: View {
    @AppStorage(Appearance.storageKey) private var raw = Appearance.system.rawValue
    @Environment(AppRouter.self) private var router
    @Environment(WalletStore.self) private var wallet

    var body: some View {
        Menu {
            Button("About & disclosures", systemImage: "info.circle") { router.showAbout = true }
            Picker(selection: $raw) {
                ForEach(Appearance.allCases) { Label($0.label, systemImage: $0.symbol).tag($0.rawValue) }
            } label: {
                Label("Appearance", systemImage: "circle.lefthalf.filled")
            }
            .pickerStyle(.menu)
            Button("Widgets & Live Activity", systemImage: "square.text.square") { router.showAbout = true }
            Section {
                if let a = wallet.account {
                    Button("Disconnect \(Address.short(a))", systemImage: "link") { Task { await wallet.disconnect() } }
                } else {
                    Button("Connect a wallet", systemImage: "link") { wallet.connect() }
                }
            }
            Button("Version \(AboutView.version)") {}.disabled(true)
        } label: {
            Text("•••")
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(Ink.ink)
                .frame(width: 34, height: 34)
                .overlay(Rectangle().stroke(Ink.ink, lineWidth: 1))
                .contentShape(Rectangle())
        }
        .accessibilityLabel("More")
    }
}

/// The name in the nav bar: "Inphinity" ending in the logo's blue square (the site's header wordmark).
struct Wordmark: View {
    var body: some View {
        HStack(alignment: .lastTextBaseline, spacing: 2) {
            Text("Inphinity").font(.grotesk(21, .bold, relativeTo: .headline)).tracking(-0.7).lineLimit(1)
            Rectangle().fill(Ink.signal).frame(width: 6, height: 6).padding(.bottom, 3)
        }
        // Its full width: inside iOS 26+'s glass toolbar button it was squeezed to "I…" (UI tests, 8 Dec 2026).
        .fixedSize()
        .padding(.horizontal, 4)
        .foregroundStyle(Ink.ink)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Inphinity")
        .accessibilityAddTraits(.isHeader)
    }
}

/// The appearance choice as a segmented control, for About.
struct AppearancePicker: View {
    @AppStorage(Appearance.storageKey) private var raw = Appearance.system.rawValue

    var body: some View {
        Picker("Appearance", selection: $raw) {
            ForEach(Appearance.allCases) { Text($0.label).tag($0.rawValue) }
        }
        .pickerStyle(.segmented)
    }
}

/// The wordmark as a plain title, not a glass button: on iOS 26+ a leading toolbar item gets a round glass background
/// sized for an icon, which cut the name off.
struct WordmarkItem: ToolbarContent {
    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            ToolbarItem(placement: .topBarLeading) { Wordmark() }.sharedBackgroundVisibility(.hidden)
        } else {
            ToolbarItem(placement: .topBarLeading) { Wordmark() }
        }
    }
}

extension View {
    /// A tab's first screen: the wordmark on the left, the theme switch and ••• on the right (design canvas D1–D11).
    func appearanceToolbar() -> some View {
        toolbar {
            WordmarkItem()
            ToolbarItem(placement: .principal) { Text("") }
            ToolbarItemGroup(placement: .topBarTrailing) {
                AppearanceButton()
                MoreMenu()
            }
        }
        .navigationBarTitleDisplayMode(.inline)
    }
}
