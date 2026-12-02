import Foundation

/// Base mainnet, the only chain the app signs on.
public enum Base {
    public static let chainId = 8453
    public static let caip2 = "eip155:8453"
    public static let explorer = URL(string: "https://basescan.org")!
    public static func txURL(_ hash: String) -> URL { explorer.appendingPathComponent("tx").appendingPathComponent(hash) }
}

/// Inphinity's ERC-8021 Builder Code, appended to the end of every transaction's calldata so Base attributes it to
/// Inphinity (the web's `BUILDER_SUFFIX` from `VITE_BUILDER_CODE`, DECISIONS §40). Byte-identical to
/// `Attribution.toDataSuffix({ codes: ['bc_c8vbycik'] })` from `ox/erc8021` (checked in `TxTests`).
public enum BuilderCode {
    public static let code = "bc_c8vbycik"
    /// The code's ASCII, its length (0x0b), schema 0, then the ERC-8021 marker 0x8021 repeated eight times.
    public static let suffix = Hex.decode("0x62635f633876627963696b0b0080218021802180218021802180218021")!

    /// `data` with the suffix appended (contracts ignore trailing calldata).
    public static func append(to data: Data) -> Data { data + suffix }
}

/// Gas and approvals, as `src/lib/funding.ts`.
public enum Funding {
    /// Every transaction's gas limit is the app's own `eth_estimateGas` plus this much (DECISIONS §40).
    public static let gasBufferPct: UInt32 = 35

    /// `estimate` plus 35%, rounded up (`withGasBuffer`).
    public static func withGasBuffer(_ estimate: BigUInt) -> BigUInt {
        (estimate.multiplied(by: 100 + gasBufferPct) + BigUInt(99)) / 100
    }

    /// Permit2 allowances for the router shorter than this are renewed before a trade.
    public static let permit2MinLifetime: UInt64 = 120
    /// How long a new Permit2 allowance for the router lasts.
    public static let permit2Lifetime: UInt64 = 1800

    public struct Approvals: Equatable, Sendable {
        public let approve: Bool
        public let permit2: Bool
    }

    /// Which approvals a Universal Router trade of `amount` still needs (`approvalsNeeded`).
    public static func approvalsNeeded(erc20Allowance: BigUInt, permit2Amount: BigUInt, permit2Expiration: UInt64,
                                       amount: BigUInt, now: UInt64) -> Approvals {
        Approvals(approve: erc20Allowance < amount,
                  permit2: permit2Amount < amount || permit2Expiration < now + permit2MinLifetime)
    }
}

/// What a buy or sell costs against NAV, in percent (`src/lib/tradecost.ts`).
public enum TradeCost {
    /// Bankr's own app refuses trades costing more than the index fee plus 1.5%; Inphinity does the same.
    public static let maxExtraCost = 1.5

    public static func costVsNav(buy: Bool, amountIn: BigUInt, out: BigUInt, navPerShare: Double?) -> Double? {
        guard !amountIn.isZero, let nav = navPerShare, nav > 0 else { return nil }
        return buy
            ? 100 * (1 - TokenAmount.double(out, decimals: 18) * nav / TokenAmount.double(amountIn, decimals: 6))
            : 100 * (1 - TokenAmount.double(out, decimals: 6) / (TokenAmount.double(amountIn, decimals: 18) * nav))
    }

    public static func tooCostly(_ cost: Double?, feeBps: Int) -> Bool {
        guard let cost else { return false }
        return cost > Double(feeBps) / 100 + maxExtraCost
    }
}

// MARK: - Sending

/// A prepared transaction: calldata without the Builder Code (the runner appends it).
public struct RawTx: Equatable, Sendable {
    public let to: String
    public let data: Data
    public let value: BigUInt
    public init(to: String, data: Data, value: BigUInt = BigUInt()) {
        self.to = to.lowercased(); self.data = data; self.value = value
    }
}

/// What the wallet is asked to send: `eth_sendTransaction`'s one parameter, all fields hex strings.
public struct WalletTransaction: Codable, Equatable, Sendable {
    public let from: String
    public let to: String
    public let data: String
    public let value: String
    public let gas: String
    public let chainId: String
}

/// The connected wallet as the transaction layer sees it. The app implements it over WalletConnect (Reown AppKit);
/// tests use a fake. It never holds keys: the wallet app signs.
public protocol WalletSigner: Sendable {
    /// The connected account, lowercase.
    var account: String? { get async }
    /// The chain the wallet's session is on now (nil when unknown).
    var chainId: Int? { get async }
    /// Asks the wallet to switch to Base (`wallet_switchEthereumChain`).
    func switchToBase() async throws
    /// Sends `eth_sendTransaction` and returns the transaction hash once the user approves in their wallet.
    func send(_ tx: WalletTransaction) async throws -> String
}

public enum TxError: Error, Equatable, LocalizedError, Sendable {
    case notConnected
    case wrongNetwork(Int?)
    case rejected
    case reverted(String)
    case receiptTimeout(String)
    case refused(String)

    public var errorDescription: String? {
        switch self {
        case .notConnected: "Connect your wallet first."
        case .wrongNetwork: "Your wallet is not on Base. Switch to Base in your wallet and try again."
        case .rejected: "Cancelled in your wallet."
        case .reverted: "The transaction reverted onchain."
        case .receiptTimeout(let h): "Still waiting for Base to confirm \(Address.short(h)). Check it on Basescan."
        case .refused(let why): why
        }
    }
}

/// Step progress: the wallet must switch to Base, the wallet is open, or the transaction is sent and waiting.
public enum TxPhase: Equatable, Sendable {
    case switching
    case wallet
    case confirming(hash: String)
}

/// A finished step: its transaction hash and the logs it emitted.
public struct TxDone: Equatable, Sendable {
    public let hash: String
    public let logs: [Log]
}

/// The web's `useTx().writeRaw` for iOS: switch to Base if needed, simulate with eth_call (Builder Code included),
/// estimate gas, send with the estimate plus 35% as the limit, and wait for a successful receipt. One wallet prompt
/// per call; no batching (DECISIONS §40).
public struct TxRunner: Sendable {
    public let rpc: EthReading
    public let wallet: WalletSigner
    /// How long to wait between receipt checks, and for how many checks (≈ 3 minutes by default).
    let pollNanos: UInt64
    let maxPolls: Int

    public init(rpc: EthReading, wallet: WalletSigner, pollNanos: UInt64 = 2_000_000_000, maxPolls: Int = 90) {
        self.rpc = rpc; self.wallet = wallet; self.pollNanos = pollNanos; self.maxPolls = maxPolls
    }

    /// The exact request the wallet gets for `tx` from `from`: simulated first (a revert throws before any prompt).
    public func prepare(_ tx: RawTx, from: String) async throws -> WalletTransaction {
        let data = BuilderCode.append(to: tx.data)
        _ = try await rpc.call(from: from, to: tx.to, data: data, value: tx.value, stateOverride: nil)
        let estimate = try await rpc.estimateGas(from: from, to: tx.to, data: data, value: tx.value)
        return WalletTransaction(from: from, to: tx.to, data: Hex.encode(data), value: tx.value.hexQuantity,
                                 gas: Funding.withGasBuffer(estimate).hexQuantity, chainId: BigUInt(UInt64(Base.chainId)).hexQuantity)
    }

    public func send(_ tx: RawTx, phase: @Sendable (TxPhase) async -> Void) async throws -> TxDone {
        guard let from = await wallet.account else { throw TxError.notConnected }
        if await wallet.chainId != Base.chainId {
            await phase(.switching)
            try await wallet.switchToBase()
            let now = await wallet.chainId
            guard now == Base.chainId else { throw TxError.wrongNetwork(now) }
        }
        await phase(.wallet)
        let request = try await prepare(tx, from: from)
        let hash = try await wallet.send(request)
        await phase(.confirming(hash: hash))
        let receipt = try await waitForReceipt(hash)
        guard receipt.status else { throw TxError.reverted(hash) }
        return TxDone(hash: hash, logs: receipt.logs)
    }

    func waitForReceipt(_ hash: String) async throws -> Receipt {
        for _ in 0..<maxPolls {
            if let r = try? await rpc.receipt(hash) { return r }
            try await Task.sleep(nanoseconds: pollNanos)
        }
        throw TxError.receiptTimeout(hash)
    }
}

// MARK: - Activity

/// Tells inphinity.trade about a create, redeem or fee claim the app just completed (`src/lib/activity.ts`,
/// DECISIONS §44): only the kind and the hash; the server checks the transaction onchain. Fire and forget.
public enum Activity {
    public enum Kind: String, Sendable { case create, redeem, claim }
    public static let url = Inphinity.apiBase.appendingPathComponent("api/activity")

    public static func body(_ kind: Kind, hash: String) -> Data? {
        guard hash.count == 66, hash.hasPrefix("0x"), Hex.decode(hash) != nil else { return nil }
        return try? JSONEncoder().encode(["kind": kind.rawValue, "hash": hash])
    }

    public static func report(_ kind: Kind, hash: String, transport: HTTPTransport = URLSessionTransport()) {
        guard let body = body(kind, hash: hash) else { return }
        Task.detached { _ = try? await transport.post(url, json: body) }
    }
}
