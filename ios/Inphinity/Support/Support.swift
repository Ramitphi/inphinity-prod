import SafariServices
import SwiftUI
import InphinityKit

/// inphinity.trade (or a story's source) in an in-app Safari view: the user's own Safari cookies and wallets apply,
/// and the web app's eligibility checks run as they do in the browser.
struct SafariView: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController {
        let config = SFSafariViewController.Configuration()
        config.entersReaderIfAvailable = false
        let vc = SFSafariViewController(url: url, configuration: config)
        vc.preferredControlTintColor = UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: 0xF2F2F2) : UIColor(hex: 0x1A1AFF) }
        vc.dismissButtonStyle = .close
        return vc
    }

    func updateUIViewController(_ vc: SFSafariViewController, context: Context) {}
}

/// A URL that can drive `.sheet(item:)`.
struct WebLink: Identifiable {
    let url: URL
    var id: String { url.absoluteString }
}

/// The one-line notice under every tab (AGENTS.md compliance wording).
struct ComplianceFooter: View {
    var body: some View {
        Text(Compliance.footer)
            .font(.grotesk(11, relativeTo: .caption2))
            .foregroundStyle(Ink.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 8)
            .accessibilityLabel("Notice: " + Compliance.footer.replacingOccurrences(of: " · ", with: ". "))
    }
}

/// A section heading in the ledger style: small caps text over a full-width rule.
struct LedgerHeader: View {
    let title: String
    var trailing: String? = nil
    var body: some View {
        VStack(spacing: 6) {
            HStack {
                Text(title.uppercased()).font(.grotesk(12, .bold, relativeTo: .caption)).tracking(0.8)
                Spacer()
                if let trailing { Text(trailing).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted) }
            }
            Hairline()
        }
        .foregroundStyle(Ink.ink)
        .accessibilityAddTraits(.isHeader)
    }
}

/// A square-cornered button style: solid signal blue (spends money or commits), solid ink, or outlined in ink.
struct LedgerButtonStyle: ButtonStyle {
    var solid = true
    var ink = false
    var height: CGFloat = 48
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let fill: Color = solid ? Ink.signal : ink ? Ink.ink : .clear
        let text: Color = solid ? Ink.onSignal : ink ? Ink.paper : Ink.ink
        configuration.label
            .font(.grotesk(16, .bold, relativeTo: .headline))
            .lineLimit(1).minimumScaleFactor(0.8)
            .padding(.horizontal, 10)
            .frame(maxWidth: .infinity, minHeight: height)
            .foregroundStyle(text)
            .background(fill)
            .overlay(Rectangle().strokeBorder(solid ? .clear : Ink.ink, style: StrokeStyle(lineWidth: 1, dash: enabled ? [] : [4, 3])))
            .opacity(configuration.isPressed ? 0.75 : enabled || !solid ? 1 : 0.45)
            .contentShape(Rectangle())
    }
}

/// A banner for errors and states the user should know about (market closed, buys paused).
struct Notice: View {
    enum Kind { case info, alert }
    let text: String
    var kind: Kind = .info
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: kind == .alert ? "exclamationmark.triangle" : "info.circle")
            Text(text).frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(.grotesk(14, relativeTo: .subheadline))
        .foregroundStyle(kind == .alert ? Ink.loss : Ink.ink)
        .padding(12)
        .background(kind == .alert ? Ink.lossWash : Ink.wash)
        .accessibilityElement(children: .combine)
    }
}
