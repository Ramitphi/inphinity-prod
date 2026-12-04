import SwiftUI
import UIKit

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

/// The theme switch, top right on every tab: a square button showing the current look (sun or moon); tap it to pick
/// Match iPhone, Light or Dark. The same choice is in About → Appearance.
struct AppearanceButton: View {
    @AppStorage(Appearance.storageKey) private var raw = Appearance.system.rawValue
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Menu {
            Picker("Appearance", selection: $raw) {
                ForEach(Appearance.allCases) { Label($0.label, systemImage: $0.symbol).tag($0.rawValue) }
            }
        } label: {
            Image(systemName: scheme == .dark ? "moon.fill" : "sun.max.fill")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Ink.ink)
                .frame(width: 34, height: 34)
                .overlay(Rectangle().stroke(Ink.ink, lineWidth: 1))
                .contentShape(Rectangle())
        }
        .accessibilityLabel("Appearance")
        .accessibilityValue((Appearance(rawValue: raw) ?? .system).label)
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

extension View {
    /// Puts the theme switch at the top right of a tab's first screen.
    func appearanceToolbar() -> some View {
        toolbar { ToolbarItem(placement: .topBarTrailing) { AppearanceButton() } }
    }
}
