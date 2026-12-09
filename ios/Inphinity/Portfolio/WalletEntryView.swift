import SwiftUI
import UIKit
import VisionKit
import InphinityKit

/// Adding a wallet to watch: paste, type or scan a QR code. Only a public address is asked for; the app never asks
/// for a seed phrase or a key, and says so.
struct WalletEntryView: View {
    let onAdd: (String) -> Void

    @State private var text = ""
    @State private var scanning = false
    @State private var invalid = false
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Watch a wallet").font(.grotesk(28, .bold, relativeTo: .largeTitle))
                Text("Add a wallet address to see its index positions and P&L. Watch-only: watching can't move funds. The app never asks for a seed phrase or a private key; to trade, connect a wallet and approve each transaction in your wallet app.")
                    .font(.grotesk(15, relativeTo: .body)).foregroundStyle(Ink.muted)

                TextField("0x…", text: $text, axis: .vertical)
                    .font(.mono(15))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.asciiCapable)
                    .focused($focused)
                    .padding(12)
                    .overlay(Rectangle().stroke(invalid ? Ink.loss : Ink.ink, lineWidth: 1))
                    .accessibilityLabel("Wallet address")
                    .onSubmit(add)
                if invalid {
                    Text("That isn't a 0x address (0x and 40 hex characters).").font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.loss)
                }

                HStack(spacing: 10) {
                    PasteButton(payloadType: String.self) { strings in
                        if let found = strings.lazy.compactMap(Address.extract(from:)).first {
                            text = found
                            invalid = false
                        } else {
                            invalid = true
                        }
                    }
                    .buttonBorderShape(.roundedRectangle(radius: 0))
                    .tint(Ink.ink)
                    if DataScannerViewController.isSupported {
                        Button { scanning = true } label: { Label("Scan QR", systemImage: "qrcode.viewfinder") }
                            .buttonStyle(.bordered)
                            .buttonBorderShape(.roundedRectangle(radius: 0))
                            .tint(Ink.ink)
                    }
                }

                Button("Watch this wallet", action: add)
                    .buttonStyle(LedgerButtonStyle(solid: true))
                    .disabled(text.isEmpty)

                Text("The address is kept on this device only, and sent only to inphinity.trade to read its public positions on Base. ENS names aren't supported yet.")
                    .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                ComplianceFooter()
            }
            .padding(16)
        }
        .sheet(isPresented: $scanning) {
            QRScannerView { payload in
                scanning = false
                if let found = Address.extract(from: payload) { text = found; invalid = false } else { invalid = true }
            }
            .ignoresSafeArea()
        }
    }

    private func add() {
        guard let a = Address.extract(from: text) else { invalid = true; return }
        invalid = false
        focused = false
        onAdd(a)
    }
}

/// A camera view that returns the first QR code it reads (VisionKit's DataScanner; needs NSCameraUsageDescription).
struct QRScannerView: UIViewControllerRepresentable {
    let onFound: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let vc = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced,
                                           isHighlightingEnabled: true)
        vc.delegate = context.coordinator
        return vc
    }

    /// Started here rather than in make: the scanner needs to be in a window first.
    func updateUIViewController(_ vc: DataScannerViewController, context: Context) {
        if !vc.isScanning { try? vc.startScanning() }
    }

    func makeCoordinator() -> Coordinator { Coordinator(onFound: onFound) }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onFound: (String) -> Void
        private var done = false
        init(onFound: @escaping (String) -> Void) { self.onFound = onFound }

        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            guard !done else { return }
            for case .barcode(let code) in items {
                if let s = code.payloadStringValue {
                    done = true
                    scanner.stopScanning()
                    onFound(s)
                    return
                }
            }
        }
    }
}
