import SwiftUI
import Observation
import InphinityKit

/// The Create tab's native signer (its `IndexCreating`, DECISIONS §46 and §47): with a wallet connected, "Create
/// onchain" comes here instead of the web hand-off. A fresh quote-create for the connected account, then the
/// approval-warning sheet (`ApprovalNotice.tsx`'s words), then build-create, `CreateCheck` on every transaction, and
/// one wallet step per checked transaction through `TxRunner` (simulated, Builder Code, gas + 35%).
struct WalletIndexCreator: IndexCreating {
    let signer: CreateSigner
    let wallet: WalletStore

    func create(_ request: CreateRequest) async throws -> CreateResult {
        try await signer.run(request, wallet: wallet)
    }
}

/// Holds one create while its sheet is up, and hands the result back to the Create tab's review step.
@MainActor
@Observable
final class CreateSigner {
    struct Session: Identifiable {
        let id = UUID()
        let request: CreateRequest
        let account: String
        let quotedShares: BigUInt
        /// "105" for the notice's "It can take only $105 …".
        let firstBuy: String
        var started = false
    }

    private(set) var session: Session?
    /// Why the create stopped before the wallet (a refused build-create).
    private(set) var refusal: String?
    let flow = FlowModel()
    @ObservationIgnored private var continuation: CheckedContinuation<CreateResult, Error>?
    @ObservationIgnored private var wallet: WalletStore?
    /// Bankr's address for the new index, used only if the receipt's `IndexCreated` event can't be read.
    @ObservationIgnored private var apiIndex: String?
    @ObservationIgnored private let bankr = BankrAPI()
    @ObservationIgnored private let rpc = RPCClient()

    func run(_ request: CreateRequest, wallet: WalletStore) async throws -> CreateResult {
        guard continuation == nil else { throw TxError.refused("A create is already in progress.") }
        guard let me = wallet.account else { throw TxError.notConnected }
        // Quote for the wallet that will sign: its balance and the shares the minimum is checked against.
        let quote = try await bankr.quoteCreate(account: me, body: request.body)
        if let b = quote.blockers.first { throw TxError.refused(b.plainText) }
        guard let shares = BigUInt(quote.sharesOut), !shares.isZero else {
            throw TxError.refused("Bankr returned no quote for this index. Nothing was sent. Try again later.")
        }
        self.wallet = wallet
        refusal = nil
        flow.reset()
        let firstBuy = TokenAmount.format(BigUInt(request.body.firstBuy.amountRaw) ?? BigUInt(), decimals: 6)
        return try await withCheckedThrowingContinuation { c in
            continuation = c
            session = Session(request: request, account: me, quotedShares: shares, firstBuy: firstBuy)
        }
    }

    /// "Continue to wallet" on the notice.
    func proceed() {
        guard var s = session, !s.started, let wallet else { return }
        s.started = true
        session = s
        let body = s.request.body, me = s.account, quoted = s.quotedShares, firstBuy = s.firstBuy
        apiIndex = nil
        Task {
            await flow.go("Checking Bankr's transactions…", plan: {
                let built = try await bankr.buildCreate(account: me, body: body)
                switch CreateCheck.check(built, body: body, account: me, quotedShares: quoted) {
                case .refused(let why):
                    refusal = why
                    return nil
                case .ok(let steps):
                    self.apiIndex = built.indexAddress?.lowercased()
                    return Self.steps(steps, symbol: body.symbol, firstBuy: firstBuy)
                }
            }, runner: TxRunner(rpc: rpc, wallet: wallet.signer), onDone: { results in
                await self.finished(results, account: me)
            })
        }
    }

    func retry() {
        guard let me = session?.account else { return }
        Task { await flow.retry { results in await self.finished(results, account: me) } }
    }

    /// The sheet closed (Cancel, swipe, or Close after a failure).
    func dismiss() {
        guard !flow.busy, session != nil else { return }
        let why = refusal ?? flow.planError ?? flow.steps.first(where: { $0.status == .failed })?.error
        finish(.failure(TxError.refused(why ?? "Cancelled. Nothing was sent.")))
    }

    private func finished(_ results: [TxDone], account: String) async {
        guard let hash = results.last?.hash else { return }
        Activity.report(.create, hash: hash)
        // The new vault from the factory's own event; Bankr's answer only if the event can't be read.
        let vault = CreateCheck.createdVault(results.flatMap(\.logs), creator: account) ?? apiIndex ?? ""
        finish(.success(.created(index: vault, transaction: hash)))
    }

    private func finish(_ result: Result<CreateResult, Error>) {
        continuation?.resume(with: result)
        continuation = nil
        session = nil
        refusal = nil
        flow.reset()
    }

    /// The wallet steps for a checked build-create (Create.tsx `plan`): titles from `CreateCheck`, the app's own words.
    nonisolated static func steps(_ checked: [CreateCheck.Step], symbol: String, firstBuy: String) -> [StepDef] {
        checked.enumerated().map { i, s in
            s.kind == .create
                ? .raw(id: "create-\(i)", title: s.title,
                       why: "Deploys your index token on Base, opens its pools and makes your first buy, minted to you and locked for 24 hours.",
                       pending: "Creating \(symbol)", s.tx)
                : .raw(id: "\(s.kind.rawValue)-\(i)", title: s.title,
                       why: "Lets Bankr's index factory take your first buy (\(firstBuy) USDC) plus Bankr's small setup amount from your wallet. Only this amount.",
                       pending: "Approving USDC", s.tx)
        }
    }
}

/// The sheet over the Create tab while a native create runs: the approval notice first, then the steps.
struct CreateSigningSheet: View {
    @Bindable var signer: CreateSigner

    var body: some View {
        if let s = signer.session {
            if !s.started {
                ApprovalNoticeView(firstBuy: s.firstBuy, onContinue: { signer.proceed() }, onCancel: { signer.dismiss() })
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        Text("Create \(s.request.body.symbol)").font(.grotesk(20, .bold, relativeTo: .title3))
                        if let status = signer.flow.busyLabel { HStack { ProgressView(); Text(status) }.font(.grotesk(14, relativeTo: .subheadline)) }
                        if let r = signer.refusal { Notice(text: r, kind: .alert) }
                        if let e = signer.flow.planError { Notice(text: e, kind: .alert) }
                        StepperView(steps: signer.flow.steps, onRetry: { signer.retry() }, onCancel: { signer.dismiss() })
                        if !signer.flow.busy && (signer.refusal != nil || signer.flow.planError != nil) {
                            Button("Close") { signer.dismiss() }.buttonStyle(LedgerButtonStyle(solid: false))
                        }
                        Text("Your wallet app opens for each step. Inphinity checked every transaction Bankr prepared before showing it to your wallet.")
                            .font(.grotesk(12, relativeTo: .caption)).foregroundStyle(Ink.muted)
                    }
                    .padding(20)
                }
                .interactiveDismissDisabled(signer.flow.busy)
            }
        }
    }
}
