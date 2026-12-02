import SwiftUI
import InphinityKit

/// The wallet steps with live status, as the web's `<Stepper>`: what each step does and why, its Basescan link, and a
/// retry for a failed one.
struct StepperView: View {
    let steps: [StepState]
    var onRetry: () -> Void
    var onCancel: () -> Void
    @Environment(\.openURL) private var openURL

    var body: some View {
        if !steps.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(Array(steps.enumerated()), id: \.element.id) { i, s in
                    HStack(alignment: .top, spacing: 10) {
                        icon(s.status).frame(width: 20)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("\(i + 1). \(s.title)").font(.grotesk(15, .bold, relativeTo: .subheadline))
                            Text(s.why).font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                            if let e = s.error { Text(e).font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.loss) }
                            if let h = s.hash {
                                Button("View on Basescan ↗") { openURL(Base.txURL(h)) }.font(.grotesk(12, .medium, relativeTo: .caption))
                            }
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityLabel("Step \(i + 1) of \(steps.count): \(s.title), \(spoken(s.status))\(s.error.map { ". \($0)" } ?? "")")
                }
                if steps.contains(where: { $0.status == .failed }) {
                    HStack {
                        Button("Try that step again", action: onRetry).buttonStyle(LedgerButtonStyle(solid: true))
                        Button("Cancel", action: onCancel).buttonStyle(LedgerButtonStyle(solid: false))
                    }
                }
            }
            .padding(12)
            .background(Ink.wash)
        }
    }

    @ViewBuilder private func icon(_ s: StepStatus) -> some View {
        switch s {
        case .todo: Image(systemName: "circle").foregroundStyle(Ink.muted)
        case .switching, .wallet, .confirming: ProgressView().controlSize(.small)
        case .done: Image(systemName: "checkmark.square.fill").foregroundStyle(Ink.gain)
        case .failed: Image(systemName: "xmark.square.fill").foregroundStyle(Ink.loss)
        }
    }

    private func spoken(_ s: StepStatus) -> String {
        switch s {
        case .todo: "to do"
        case .switching: "switch to Base in your wallet"
        case .wallet: "confirm in your wallet"
        case .confirming: "waiting for Base"
        case .done: "done"
        case .failed: "failed"
        }
    }
}

/// What stands between the user and a Buy or Create: the location notice, or the attestation (the web's
/// `EligibilityBox`). Nothing when the gate is open.
struct EligibilityBox: View {
    let gate: Geo.Gate
    var onConfirm: () -> Void
    @State private var checked = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let place = gate.blocked {
            VStack(alignment: .leading, spacing: 6) {
                Text(Eligibility.blockedTitle).font(.grotesk(15, .bold, relativeTo: .subheadline))
                Text(Eligibility.blocked(place)).font(.grotesk(14, relativeTo: .subheadline))
                Button("Why") { openURL(Inphinity.disclosures) }.font(.grotesk(13, .medium, relativeTo: .footnote))
            }
            .foregroundStyle(Ink.loss)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Ink.lossWash)
            .accessibilityElement(children: .contain)
        } else if !gate.ok {
            VStack(alignment: .leading, spacing: 8) {
                Text(Eligibility.title).font(.grotesk(15, .bold, relativeTo: .subheadline))
                if gate.unknown { Text(Eligibility.unknownNote).font(.grotesk(13, relativeTo: .footnote)) }
                Text(Eligibility.notice).font(.grotesk(13, relativeTo: .footnote))
                Button("Disclosures") { openURL(Inphinity.disclosures) }.font(.grotesk(13, .medium, relativeTo: .footnote))
                Toggle(isOn: $checked) { Text(Eligibility.attestation).font(.grotesk(13, relativeTo: .footnote)) }
                    .toggleStyle(CheckboxStyle())
                Button("Confirm", action: onConfirm)
                    .buttonStyle(LedgerButtonStyle(solid: true))
                    .disabled(!checked)
                    .opacity(checked ? 1 : 0.4)
            }
            .padding(12)
            .background(Ink.wash)
        }
    }
}

/// A square checkbox, so the attestation reads like the web's.
struct CheckboxStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button { configuration.isOn.toggle() } label: {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: configuration.isOn ? "checkmark.square.fill" : "square").font(.title3)
                configuration.label.multilineTextAlignment(.leading)
            }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(configuration.isOn ? [.isSelected] : [])
    }
}

/// On Sell and Redeem in a restricted place: exits stay open, and this says so.
struct ExitNoticeView: View {
    let gate: Geo.Gate
    var body: some View {
        if let place = gate.blocked { Notice(text: Eligibility.exitAllowed(place)) }
    }
}

/// Before Create opens the wallet: why MetaMask may call the factory approval "high-risk", in the web's words
/// (`ApprovalNotice.tsx`, DECISIONS §43). Continue starts the flow; Cancel starts nothing.
struct ApprovalNoticeView: View {
    let firstBuy: String
    var onContinue: () -> Void
    var onCancel: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(ApprovalNoticeText.title).font(.grotesk(20, .bold, relativeTo: .title3))
            Text(ApprovalNoticeText.first(factoryShort: Address.short(Bankr.factory))).font(.grotesk(15, relativeTo: .body))
            Text(ApprovalNoticeText.second(firstBuy: firstBuy)).font(.grotesk(15, relativeTo: .body))
            Button(ApprovalNoticeText.continueLabel, action: onContinue).buttonStyle(LedgerButtonStyle(solid: true))
            Button(ApprovalNoticeText.cancelLabel, action: onCancel).buttonStyle(LedgerButtonStyle(solid: false))
        }
        .padding(20)
        .presentationDetents([.medium, .large])
        .accessibilityElement(children: .contain)
    }
}

/// The connected wallet in one line, or a Connect button; a wrong-network notice with what to do.
struct WalletBar: View {
    @Environment(WalletStore.self) private var wallet

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let account = wallet.account {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("CONNECTED\(wallet.walletName.map { " · \($0.uppercased())" } ?? "")")
                            .font(.grotesk(11, .bold, relativeTo: .caption2)).tracking(0.8).foregroundStyle(Ink.muted)
                        Text(Address.short(account)).font(.mono(16, .medium))
                            .accessibilityLabel("Wallet ending \(account.suffix(4))")
                    }
                    Spacer()
                    Button("Disconnect") { Task { await wallet.disconnect() } }
                        .font(.grotesk(14, .medium, relativeTo: .subheadline))
                }
                if !wallet.isOnBase {
                    Notice(text: "Your wallet is not on Base. The app asks it to switch before each transaction; if it can't, disconnect and connect again choosing Base.", kind: .alert)
                }
            } else {
                Button { wallet.connect() } label: { Label("Connect wallet", systemImage: "link") }
                    .buttonStyle(LedgerButtonStyle(solid: true))
            }
            if let e = wallet.lastError { Notice(text: e, kind: .alert) }
        }
    }
}
