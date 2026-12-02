import Combine
import Foundation
import Observation
import ReownAppKit
import WalletConnectNetworking
import InphinityKit

/// The connected wallet, over WalletConnect v2 through Reown AppKit (DECISIONS §46): MetaMask, Rainbow, Trust, the
/// Base app (Coinbase Wallet) and any other WalletConnect wallet, opened by deep link. Base only (eip155:8453). The app
/// holds no keys: every transaction is signed in the wallet app. All Reown-specific code lives in this file, so an SDK
/// rename is a one-file fix.
@MainActor
@Observable
final class WalletStore {
    /// The Reown project ID from the build (Config/Secrets.xcconfig → Info.plist `ReownProjectID`), or nil.
    static let projectId: String? = {
        let id = (Bundle.main.object(forInfoDictionaryKey: "ReownProjectID") as? String)?.trimmingCharacters(in: .whitespaces) ?? ""
        return id.isEmpty || id.hasPrefix("$(") || id == "your-reown-project-id" ? nil : id
    }()

    /// False when this build has no project ID: Connect explains instead of opening the modal.
    let isConfigured: Bool
    /// The connected account (lowercase), from the WalletConnect session.
    private(set) var account: String?
    /// The chain the wallet is on, when known: Base when the session includes it, or the last `chainChanged`.
    private(set) var chainId: Int?
    /// The wallet's name, for "Open MetaMask to confirm".
    private(set) var walletName: String?
    private(set) var lastError: String?

    private var bag = Set<AnyCancellable>()

    init() {
        guard let projectId = Self.projectId else {
            isConfigured = false
            return
        }
        isConfigured = true
        Networking.configure(groupIdentifier: "group.trade.inphinity.app", projectId: projectId, socketFactory: SocketFactory())
        let metadata = AppMetadata(
            name: "Inphinity",
            description: "Stock indexes on Base",
            url: "https://inphinity.trade",
            icons: ["https://inphinity.trade/logo.png"],
            redirect: try! AppMetadata.Redirect(native: "inphinity://", universal: nil, linkMode: false)
        )
        let methods: Set<String> = ["eth_sendTransaction", "wallet_switchEthereumChain", "wallet_addEthereumChain", "personal_sign"]
        AppKit.configure(
            projectId: projectId,
            metadata: metadata,
            crypto: KeccakCrypto(),
            // Base only. Optional namespaces (Reown treats all as optional) so every wallet can approve.
            sessionParams: SessionParams(namespaces: [
                "eip155": ProposalNamespace(chains: [Blockchain(Base.caip2)!], methods: methods, events: ["chainChanged", "accountsChanged"]),
            ]),
            authRequestParams: nil,
            // One protocol path: the Base app / Coinbase Wallet connects over WalletConnect like the others.
            coinbaseEnabled: false,
            onError: { error in Task { @MainActor in WalletStore.shared?.lastError = error.localizedDescription } }
        )
        Self.shared = self
        AppKit.instance.sessionsPublisher
            .receive(on: DispatchQueue.main)
            .sink { [weak self] sessions in self?.update(sessions.first) }
            .store(in: &bag)
        AppKit.instance.sessionEventPublisher
            .receive(on: DispatchQueue.main)
            .sink { [weak self] e in
                if e.event.name == "chainChanged", let id = Self.chainNumber(e.event.data) { self?.chainId = id }
            }
            .store(in: &bag)
        update(AppKit.instance.getSessions().first)
    }

    /// For the SDK's error callback, which can't capture `self` before init finishes.
    private static weak var shared: WalletStore?

    var isConnected: Bool { account != nil }
    var isOnBase: Bool { chainId == Base.chainId }

    private func update(_ session: Session?) {
        guard let session else {
            account = nil; chainId = nil; walletName = nil
            return
        }
        let accounts = session.accounts
        let onBase = accounts.first { $0.blockchain.absoluteString == Base.caip2 }
        let any = onBase ?? accounts.first
        account = any?.address.lowercased()
        chainId = onBase != nil ? Base.chainId : any.flatMap { Int($0.reference) }
        walletName = session.peer.name
    }

    /// Opens Reown's wallet picker (installed wallets first, a QR code for a wallet on another device).
    func connect() {
        lastError = nil
        guard isConfigured else {
            lastError = "Wallet connection isn't set up in this build (no Reown project ID)."
            return
        }
        AppKit.present()
    }

    func disconnect() async {
        guard let topic = AppKit.instance.getSessions().first?.topic else { update(nil); return }
        try? await AppKit.instance.disconnect(topic: topic)
        update(nil)
    }

    /// A wallet-app redirect (`inphinity://…?wc_ev=…`). True when it was WalletConnect's.
    func handle(_ url: URL) -> Bool {
        isConfigured && AppKit.instance.handleDeeplink(url)
    }

    /// The signer the transaction layer uses (InphinityKit `WalletSigner`).
    var signer: WalletSigner { ReownSigner(store: self) }

    // MARK: Requests

    /// Sends one JSON-RPC request to the wallet and waits for its answer. Opens the wallet app.
    fileprivate func ask(_ method: String, _ params: AnyCodable, chain: String) async throws -> AnyCodable {
        guard let session = AppKit.instance.getSessions().first, let blockchain = Blockchain(chain) else { throw TxError.notConnected }
        let request = try Request(topic: session.topic, method: method, params: params, chainId: blockchain)
        let answer: AnyCodable = try await withCheckedThrowingContinuation { continuation in
            var sub: AnyCancellable?
            sub = AppKit.instance.sessionResponsePublisher
                .filter { $0.id == request.id }
                .first()
                .sink { response in
                    switch response.result {
                    case .response(let value): continuation.resume(returning: value)
                    case .error(let e): continuation.resume(throwing: Self.walletError(e))
                    }
                    sub?.cancel()
                }
            Task { @MainActor in
                do {
                    try await AppKit.instance.request(params: request)
                    AppKit.instance.launchCurrentWallet()
                } catch {
                    sub?.cancel()
                    continuation.resume(throwing: error)
                }
            }
        }
        return answer
    }

    /// A user rejection (EIP-1193 4001, WalletConnect 5000) reads "Cancelled in your wallet." like the web.
    static func walletError(_ e: JSONRPCError) -> Error {
        if e.code == 4001 || e.code == 5000 || e.message.localizedCaseInsensitiveContains("reject") || e.message.localizedCaseInsensitiveContains("denied") {
            return TxError.rejected
        }
        return TxError.refused("Your wallet said: \(e.message)")
    }

    fileprivate func switchToBase() async throws {
        let from = chainId.map { "eip155:\($0)" } ?? Base.caip2
        _ = try await ask("wallet_switchEthereumChain", AnyCodable([["chainId": "0x2105"]]), chain: from)
        // Wallets confirm with a chainChanged event; Base in the session also counts.
        if let s = AppKit.instance.getSessions().first, s.accounts.contains(where: { $0.blockchain.absoluteString == Base.caip2 }) {
            chainId = Base.chainId
        }
    }

    fileprivate func send(_ tx: WalletTransaction) async throws -> String {
        let answer = try await ask("eth_sendTransaction", AnyCodable([tx]), chain: Base.caip2)
        guard let hash = try? answer.get(String.self), hash.count == 66, hash.hasPrefix("0x") else {
            throw TxError.refused("Your wallet did not return a transaction hash.")
        }
        return hash.lowercased()
    }

    static func chainNumber(_ data: AnyCodable) -> Int? {
        if let n = try? data.get(Int.self) { return n }
        if let s = try? data.get(String.self) {
            if s.hasPrefix("0x") { return BigUInt(hex: s)?.uint64.map { Int($0) } }
            return Int(s.replacingOccurrences(of: "eip155:", with: ""))
        }
        return nil
    }
}

/// `WalletSigner` over the store: hops to the main actor for every call.
private struct ReownSigner: WalletSigner {
    let store: WalletStore
    var account: String? { get async { await store.account } }
    var chainId: Int? { get async { await store.chainId } }
    func switchToBase() async throws { try await store.switchToBase() }
    func send(_ tx: WalletTransaction) async throws -> String { try await store.send(tx) }
}

/// WalletConnect's crypto provider. Keccak only: signature recovery is used by sign-in-with-Ethereum, which the app
/// doesn't request (`authRequestParams: nil`), so it refuses rather than pull in a secp256k1 library.
private struct KeccakCrypto: CryptoProvider {
    func recoverPubKey(signature: EthereumSignature, message: Data) throws -> Data {
        throw TxError.refused("Signature recovery is not used by Inphinity.")
    }
    func keccak256(_ data: Data) -> Data { Keccak.hash256(data) }
}

/// The relay socket on Apple's `URLSessionWebSocketTask` (Reown's examples use Starscream; this avoids the dependency).
private struct SocketFactory: WebSocketFactory {
    func create(with url: URL) -> WebSocketConnecting { RelaySocket(url: url) }
}

/// `WebSocketConnecting` over `URLSessionWebSocketTask`. The relay calls `connect()` again after a drop (and when the
/// app returns from the wallet), so a closed task is simply replaced.
private final class RelaySocket: NSObject, WebSocketConnecting, URLSessionWebSocketDelegate, @unchecked Sendable {
    var request: URLRequest
    var onConnect: (() -> Void)?
    var onDisconnect: ((Error?) -> Void)?
    var onText: ((String) -> Void)?
    private(set) var isConnected = false
    private var task: URLSessionWebSocketTask?
    private lazy var session = URLSession(configuration: .default, delegate: self, delegateQueue: OperationQueue())
    private let lock = NSLock()

    init(url: URL) { request = URLRequest(url: url) }

    func connect() {
        lock.lock(); defer { lock.unlock() }
        task?.cancel(with: .goingAway, reason: nil)
        let t = session.webSocketTask(with: request)
        task = t
        t.resume()
        receive(on: t)
    }

    func disconnect() {
        lock.lock(); defer { lock.unlock() }
        task?.cancel(with: .normalClosure, reason: nil)
        task = nil
        isConnected = false
    }

    func write(string: String, completion: (() -> Void)?) {
        lock.lock(); let t = task; lock.unlock()
        guard let t else { completion?(); return }
        Task {
            try? await t.send(.string(string))
            completion?()
        }
    }

    /// Reads messages until the task closes or is replaced.
    private func receive(on t: URLSessionWebSocketTask) {
        Task { [weak self] in
            while true {
                do {
                    let message = try await t.receive()
                    guard let self, self.isCurrent(t) else { return }
                    switch message {
                    case .string(let text): self.onText?(text)
                    case .data(let data): if let text = String(data: data, encoding: .utf8) { self.onText?(text) }
                    @unknown default: break
                    }
                } catch {
                    self?.closed(t, error)
                    return
                }
            }
        }
    }

    private func isCurrent(_ t: URLSessionWebSocketTask) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return task === t
    }

    private func closed(_ t: URLSessionWebSocketTask, _ error: Error?) {
        lock.lock()
        let current = task === t
        if current { isConnected = false; task = nil }
        lock.unlock()
        if current { onDisconnect?(error) }
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        lock.lock(); let current = task === webSocketTask; if current { isConnected = true }; lock.unlock()
        if current { onConnect?() }
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        closed(webSocketTask, nil)
    }
}
