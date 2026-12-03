import SwiftUI
import InphinityKit

/// "Earned as a creator" for the connected wallet (the web's CreatorFeesCard): what the FeeSplitter holds for it,
/// read onchain, and a one-step claim to the fixed FeeSplitter address. Hidden when there is nothing to claim.
struct CreatorFeesCard: View {
    let account: String
    @Environment(WalletStore.self) private var wallet
    @State private var usdc = BigUInt()
    @State private var weth = BigUInt()
    @State private var flow = FlowModel()
    @State private var claimedHash: String?
    private let rpc = RPCClient()

    var body: some View {
        Group {
            if !usdc.isZero || !weth.isZero || !flow.steps.isEmpty || claimedHash != nil {
                VStack(alignment: .leading, spacing: 8) {
                    LedgerHeader(title: "Earned as a creator")
                    Text(amountText).font(.mono(24, .bold, relativeTo: .title2))
                    Text(claimedHash == nil ? "ready to claim" : "claimed").font(.grotesk(13, relativeTo: .footnote)).foregroundStyle(Ink.muted)
                    StepperView(steps: flow.steps, onRetry: { Task { await flow.retry { await done($0) } } }, onCancel: { flow.reset() })
                    if let e = flow.planError { Notice(text: e, kind: .alert) }
                    if !flow.failed && claimedHash == nil {
                        Button(action: claim) {
                            if flow.busy { HStack { ProgressView(); Text(flow.busyLabel ?? "Working…") } } else { Text("Claim \(amountText)") }
                        }
                        .buttonStyle(LedgerButtonStyle(solid: true))
                        .disabled(flow.busy)
                    }
                    Text("A claim costs a few cents of network fee; fees can build up first.").font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                }
            }
        }
        .task(id: account) { await load() }
    }

    private var amountText: String {
        [usdc.isZero ? nil : "\(Fmt.tokenUnits(usdc, decimals: 6)) USDC", weth.isZero ? nil : "\(Fmt.tokenUnits(weth, decimals: 18)) WETH"]
            .compactMap { $0 }.joined(separator: " + ")
    }

    private func load() async {
        guard let c = try? await Trade.claimable(rpc: rpc, account: account) else { return }
        usdc = c.usdc
        weth = c.weth
    }

    private func claim() {
        let u = usdc, w = weth, me = account
        Task {
            await flow.go(plan: { try Trade.claimStep(account: me, usdc: u, weth: w).map { [$0] } },
                          runner: TxRunner(rpc: rpc, wallet: wallet.signer), onDone: { await done($0) })
        }
    }

    private func done(_ results: [TxDone]) async {
        guard let h = results.last?.hash else { return }
        claimedHash = h
        Activity.report(.claim, hash: h)
        await load()
    }
}
