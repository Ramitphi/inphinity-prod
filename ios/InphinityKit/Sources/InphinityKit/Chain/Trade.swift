import Foundation

/// One wallet step of a user action, as the web's `StepDef` (src/lib/tx.tsx): titled and explained in the app's own
/// words, run by `StepFlow`, one wallet prompt each.
public struct StepDef: Sendable {
    public let id: String
    public let title: String
    public let why: String
    /// Text while it confirms ("Buying").
    public let pending: String
    public let run: @Sendable (TxRunner, @escaping @Sendable (TxPhase) async -> Void) async throws -> TxDone

    public init(id: String, title: String, why: String, pending: String,
                run: @escaping @Sendable (TxRunner, @escaping @Sendable (TxPhase) async -> Void) async throws -> TxDone) {
        self.id = id; self.title = title; self.why = why; self.pending = pending; self.run = run
    }

    /// A step that sends one fixed, prepared transaction.
    public static func raw(id: String, title: String, why: String, pending: String, _ tx: RawTx) -> StepDef {
        StepDef(id: id, title: title, why: why, pending: pending) { runner, phase in try await runner.send(tx, phase: phase) }
    }
}

/// The plain text for why each kind of step is needed (tx.tsx `WHY`).
public enum Why {
    public static func approve(_ sym: String) -> String {
        "Lets Permit2, Uniswap's approval contract, move exactly this much \(sym) from your wallet. Once per amount."
    }
    public static func permit2(_ sym: String) -> String {
        "Lets the Uniswap router use that \(sym) through Permit2 for the next 30 minutes. Nothing moves yet."
    }
}

/// Buy, sell, redeem and claim planning: the same reads, checks, steps and wording as the web's Trade box
/// (src/components/Trade.tsx) and creator-fees card (src/components/CreatorFees.tsx).
public enum Trade {
    public enum Side: String, CaseIterable, Sendable, Identifiable {
        case buy, sell, redeem
        public var id: String { rawValue }
        /// Buy needs the eligibility gate; Sell and Redeem never do (DECISIONS §20).
        public var isEntry: Bool { self == .buy }
    }

    /// What the planner needs to know about the index.
    public struct IndexInfo: Sendable, Equatable {
        public let address: String
        public let symbol: String
        public let feeBps: Int
        public let navPerShareUsd: Double?
        public init(address: String, symbol: String, feeBps: Int, navPerShareUsd: Double?) {
            self.address = address.lowercased(); self.symbol = symbol; self.feeBps = feeBps; self.navPerShareUsd = navPerShareUsd
        }
    }

    /// The index's stable pool, checked to be Bankr's USDC pool for this vault.
    public static func stablePool(rpc: EthReading, vault: String) async throws -> Bankr.PoolKey {
        let out = try await rpc.call(to: Bankr.hook, data: try Bankr.poolsOf.encode([.address(vault.lowercased())]))
        let key = try Bankr.stablePool(fromPoolsOf: out)
        guard Bankr.isBankrPool(vault, key) else { throw TxError.refused("This token is not a Bankr index.") }
        return key
    }

    /// Exact-input quote through Uniswap's V4Quoter, which runs Bankr's hook (every leg, price and band).
    public static func quote(rpc: EthReading, key: Bankr.PoolKey, currencyIn: String, amount: BigUInt) async throws -> BigUInt {
        let out = try await rpc.call(to: Bankr.v4Quoter, data: try Bankr.encodeQuote(key, currencyIn: currencyIn, amount: amount))
        guard let v = try Bankr.quoteExactInputSingle.decodeOutput(out).first?.uint else { throw ABIError.badData("quote") }
        return v
    }

    /// `lens.previewRedeem(vault, shares)`: the basket tokens and amounts a redeem pays out.
    public static func previewRedeem(rpc: EthReading, vault: String, shares: BigUInt) async throws -> (tokens: [String], amounts: [BigUInt]) {
        let v = try await rpc.read(Bankr.previewRedeem, at: Bankr.lens, [.address(vault.lowercased()), .uint(shares)])
        return ((v[0].array ?? []).compactMap(\.address), (v[1].array ?? []).compactMap(\.uint))
    }

    /// The approvals a router trade of `amount` of `token` still needs: an exact ERC-20 approval to Permit2, then a
    /// 30-minute Permit2 allowance for the router (tx.tsx `permit2Calls`).
    public static func permit2Calls(rpc: EthReading, account: String, token: String, amount: BigUInt, now: UInt64)
        async throws -> (approve: RawTx?, permit2: RawTx?) {
        async let erc20 = rpc.read(Bankr.erc20Allowance, at: token, [.address(account), .address(Bankr.permit2)])
        async let p2 = rpc.read(Bankr.permit2Allowance, at: Bankr.permit2, [.address(account), .address(token.lowercased()), .address(Bankr.universalRouter)])
        let (a, p) = try await (erc20, p2)
        guard let allowance = a.first?.uint, let p2Amount = p.first?.uint, let exp = p[1].uint?.uint64 else {
            throw ABIError.badData("allowance")
        }
        let need = Funding.approvalsNeeded(erc20Allowance: allowance, permit2Amount: p2Amount, permit2Expiration: exp, amount: amount, now: now)
        return (
            need.approve ? RawTx(to: token, data: try Bankr.encodeApprove(spender: Bankr.permit2, amount: amount)) : nil,
            need.permit2 ? RawTx(to: Bankr.permit2, data: try Bankr.encodePermit2Approve(
                token: token, spender: Bankr.universalRouter, amount: amount, expiration: now + Funding.permit2Lifetime)) : nil
        )
    }

    /// The router swap for `amount`, from a fresh quote taken right before the wallet opens, refused when the price
    /// moved past the fee plus 1.5% (Trade.tsx `swap`).
    public static func freshSwap(rpc: EthReading, key: Bankr.PoolKey, index: IndexInfo, side: Side, amount: BigUInt, now: UInt64) async throws -> RawTx {
        let currencyIn = side == .buy ? Bankr.usdc : index.address
        let fresh = try await quote(rpc: rpc, key: key, currencyIn: currencyIn, amount: amount)
        if TradeCost.tooCostly(TradeCost.costVsNav(buy: side == .buy, amountIn: amount, out: fresh, navPerShare: index.navPerShareUsd), feeBps: index.feeBps) {
            throw TxError.refused("The price moved: this trade now costs more than the index fee plus \(Fmt.trim(TradeCost.maxExtraCost))%. Nothing was sent. Try a smaller amount or try again shortly.")
        }
        return RawTx(to: Bankr.universalRouter, data: try Bankr.encodeSwap(
            key, currencyIn: currencyIn, amountIn: amount, minOut: Bankr.withSlippage(fresh, bps: Bankr.slippageBps),
            deadline: BigUInt(now + Bankr.deadlineSeconds)))
    }

    /// The wallet steps a trade still needs: approvals that aren't in place yet, then the trade (Trade.tsx `plan`).
    /// `clock` gives Unix seconds (tests pass a fixed one).
    public static func plan(side: Side, index: IndexInfo, amount: BigUInt, account: String, rpc: EthReading,
                            clock: @escaping @Sendable () -> UInt64 = { UInt64(Date().timeIntervalSince1970) }) async throws -> [StepDef] {
        let account = account.lowercased()
        if side == .redeem {
            return [StepDef(
                id: "trade", title: "Redeem \(index.symbol) for the basket",
                why: "Swaps your index tokens for your slice of every token in the basket, straight from the index contract. No fee; no approval needed.",
                pending: "Redeeming"
            ) { runner, phase in
                // Fresh preview right before sending, so the minimums reflect the latest basket.
                let p = try await previewRedeem(rpc: rpc, vault: index.address, shares: amount)
                let data = try Bankr.encodeRedeem(shares: amount, to: account, tokens: p.tokens, previewAmounts: p.amounts)
                return try await runner.send(RawTx(to: index.address, data: data), phase: phase)
            }]
        }
        let key = try await stablePool(rpc: rpc, vault: index.address)
        let token = side == .buy ? Bankr.usdc : index.address
        let sym = side == .buy ? "USDC" : index.symbol
        let calls = try await permit2Calls(rpc: rpc, account: account, token: token, amount: amount, now: clock())
        let verb = side == .buy ? "Buy" : "Sell"
        let pending = side == .buy ? "Buying" : "Selling"
        let tradeWhy = side == .buy
            ? "Swaps your USDC for the index token; the index buys every stock in its basket at its weight. You get at least the minimum shown (1% slippage), or nothing happens."
            : "Sells your index tokens for USDC; the index sells its share of every basket token. You get at least the minimum shown (1% slippage), or nothing happens."
        var steps: [StepDef] = []
        if let a = calls.approve { steps.append(.raw(id: "approve", title: "Approve \(sym)", why: Why.approve(sym), pending: "Approving \(sym)", a)) }
        if let p = calls.permit2 { steps.append(.raw(id: "permit2", title: "Allow the router (Permit2)", why: Why.permit2(sym), pending: "Allowing \(sym)", p)) }
        steps.append(StepDef(id: "trade", title: "\(verb) \(index.symbol)", why: tradeWhy, pending: pending) { runner, phase in
            let swap = try await freshSwap(rpc: rpc, key: key, index: index, side: side, amount: amount, now: clock())
            return try await runner.send(swap, phase: phase)
        })
        return steps
    }

    /// The smallest whole-cent USDC buy the hook accepts now: starts at `estimateMinBuy` and moves a cent at a time,
    /// checking each amount with `quote` (bankr.ts `findMinBuy`). Nil when a quote fails for any reason other than
    /// `BuyTooSmall`, or the floor is far from the estimate.
    public static func findMinBuy(componentCount: Int, feeBps: Int, quote: (BigUInt) async throws -> Void) async -> BigUInt? {
        let cent: BigUInt = 10_000
        func fills(_ a: BigUInt) async throws -> Bool {
            do { try await quote(a); return true } catch {
                if Bankr.decodeRevert((error as? RPCError)?.revertData)?.name == "BuyTooSmall" { return false }
                throw error
            }
        }
        do {
            var amount = Bankr.estimateMinBuy(componentCount: componentCount, feeBps: feeBps)
            if try await fills(amount) {
                var i = 0
                while i < 25, amount > cent, try await fills(amount - cent) { amount = amount - cent; i += 1 }
                return amount
            }
            for _ in 0..<25 {
                amount = amount + cent
                if try await fills(amount) { return amount }
            }
            return nil
        } catch { return nil }
    }

    /// Creator fees an account can claim now, read onchain from the FeeSplitter (USDC, WETH).
    public static func claimable(rpc: EthReading, account: String) async throws -> (usdc: BigUInt, weth: BigUInt) {
        async let u = rpc.read(Bankr.claimable, at: Bankr.feeSplitter, [.address(account.lowercased()), .address(Bankr.usdc)])
        async let w = rpc.read(Bankr.claimable, at: Bankr.feeSplitter, [.address(account.lowercased()), .address(Bankr.weth)])
        let (a, b) = try await (u, w)
        return (a.first?.uint ?? BigUInt(), b.first?.uint ?? BigUInt())
    }

    /// The one claim step: `claim(token)` for one currency, `claimMany(you, tokens)` for both. Always to the fixed
    /// FeeSplitter address, never one from an API (CreatorFees.tsx).
    public static func claimStep(account: String, usdc: BigUInt, weth: BigUInt) throws -> StepDef? {
        let tokens = [usdc.isZero ? nil : Bankr.usdc, weth.isZero ? nil : Bankr.weth].compactMap { $0 }
        guard !tokens.isEmpty else { return nil }
        let ready = [usdc.isZero ? nil : "\(Fmt.tokenUnits(usdc, decimals: 6)) USDC", weth.isZero ? nil : "\(Fmt.tokenUnits(weth, decimals: 18)) WETH"]
            .compactMap { $0 }.joined(separator: " + ")
        return .raw(id: "claim", title: "Claim \(ready)",
                    why: "Sends the creator fees your indexes have earned from Bankr's fee contract to this wallet. One transaction; only network fees.",
                    pending: "Claiming", RawTx(to: Bankr.feeSplitter, data: try Bankr.encodeClaim(account: account, tokens: tokens)))
    }

    /// Sum of `token` transferred to `to` in `logs` (what a trade paid out; funding.ts `received`).
    public static func received(_ logs: [Log], token: String, to: String) -> BigUInt {
        let transfer = Keccak.hash256("Transfer(address,address,uint256)")
        let toWord = Data(repeating: 0, count: 12) + (Hex.decode(to) ?? Data())
        return logs.filter { $0.address == token.lowercased() && $0.topics.count == 3 && $0.topics[0] == transfer && $0.topics[2] == toWord }
            .reduce(BigUInt()) { $0 + BigUInt(bigEndian: $1.data) }
    }
}

// MARK: - Running steps

public enum StepStatus: Equatable, Sendable { case todo, switching, wallet, confirming, done, failed }

public struct StepState: Identifiable, Equatable, Sendable {
    public let id: String
    public let title: String
    public let why: String
    public var status: StepStatus = .todo
    public var error: String?
    public var hash: String?
}

/// Runs a user action's wallet steps in order with live status, stops at the first failure (that step shows its
/// error and can be retried on its own), as the web's `useFlow`. The app observes it through `onChange`.
@MainActor
public final class StepFlow {
    public private(set) var steps: [StepState] = []
    public private(set) var results: [TxDone] = []
    public private(set) var running = false
    public var onChange: (@MainActor () -> Void)?
    private var defs: [StepDef] = []
    private var runner: TxRunner?
    private var errorText: @Sendable (Error) -> String = { ErrorText.friendly($0) }

    public init() {}

    public var failed: Bool { steps.contains { $0.status == .failed } }
    public var finished: Bool { !steps.isEmpty && steps.allSatisfy { $0.status == .done } }

    /// Starts a new action: shows its steps and runs them. True when every step succeeded.
    public func start(_ defs: [StepDef], runner: TxRunner, errorText: (@Sendable (Error) -> String)? = nil) async -> Bool {
        guard !running else { return false }
        self.defs = defs
        self.runner = runner
        if let errorText { self.errorText = errorText }
        results = []
        steps = defs.map { StepState(id: $0.id, title: $0.title, why: $0.why) }
        onChange?()
        return await run(from: 0)
    }

    /// Retries the failed step and continues from there.
    public func retry() async -> Bool {
        guard !running, let i = steps.firstIndex(where: { $0.status == .failed }) else { return false }
        return await run(from: i)
    }

    public func reset() {
        guard !running else { return }
        steps = []; defs = []; results = []
        onChange?()
    }

    private func set(_ i: Int, _ f: (inout StepState) -> Void) {
        f(&steps[i])
        onChange?()
    }

    private func run(from start: Int) async -> Bool {
        guard let runner else { return false }
        running = true
        defer { running = false; onChange?() }
        for i in start..<defs.count {
            set(i) { $0.status = .wallet; $0.error = nil; $0.hash = nil }
            do {
                let done = try await defs[i].run(runner) { [weak self] p in
                    await self?.phase(i, p)
                }
                if results.count > i { results[i] = done } else { results.append(done) }
                set(i) { $0.status = .done; $0.hash = done.hash }
            } catch {
                let text = errorText(error)
                set(i) { $0.status = .failed; $0.error = text }
                return false
            }
        }
        return true
    }

    private func phase(_ i: Int, _ p: TxPhase) {
        switch p {
        case .switching: set(i) { $0.status = .switching }
        case .wallet: set(i) { $0.status = .wallet }
        case .confirming(let hash): set(i) { $0.status = .confirming; $0.hash = hash }
        }
    }
}

// MARK: - Errors in plain words

/// Plain-language text for a failed step or quote (src/lib/errors.ts `friendlyError` and `describeRevert`).
public enum ErrorText {
    public struct Context: Sendable {
        public var minBuyUsdc: String?
        public var marketOpen: Bool?
        public var symbolOf: (@Sendable (String) -> String?)?
        public init(minBuyUsdc: String? = nil, marketOpen: Bool? = nil, symbolOf: (@Sendable (String) -> String?)? = nil) {
            self.minBuyUsdc = minBuyUsdc; self.marketOpen = marketOpen; self.symbolOf = symbolOf
        }
    }

    public static func friendly(_ error: Error, _ ctx: Context = Context()) -> String {
        if let e = error as? TxError { return e.errorDescription ?? "Something went wrong." }
        if let e = error as? BankrAPIError { return e.message }
        if let e = error as? RPCError {
            if let r = Bankr.decodeRevert(e.revertData) { return describe(r, ctx) }
            if case .node(_, let m, let data) = e {
                if m.range(of: "insufficient funds|exceeds balance", options: [.regularExpression, .caseInsensitive]) != nil {
                    return "Not enough ETH on Base for gas."
                }
                if data != nil || m.localizedCaseInsensitiveContains("revert") {
                    return "The trade would fail onchain right now. Prices may have moved or a basket token may be paused; try a different amount or try again shortly."
                }
            }
            return e.errorDescription ?? "The Base RPC failed."
        }
        return (error as? LocalizedError)?.errorDescription ?? String(describing: error)
    }

    public static func describe(_ r: Bankr.Revert, _ ctx: Context = Context()) -> String {
        let named = r.args.first?.address.flatMap { ctx.symbolOf?($0) }
        let token = named ?? "one basket token"
        switch r.name {
        case "BuyTooSmall":
            return "This amount is too small for every stock in the basket to fill. \(ctx.minBuyUsdc.map { "Try at least $\($0)." } ?? "Try a larger amount.")"
        case "SellTooSmall": return "This amount is too small to sell: every token in the basket has to fill. Sell a larger amount."
        case "SellTooLarge": return "This sell is too large for the pools right now. Sell less, or redeem for the basket instead (no fee)."
        case "LegBelowMinimum": return "This amount is too small for \(token) to fill. Try a larger amount."
        case "BuysPaused": return "Buying this index is paused right now."
        case "SellsPaused": return "Selling is paused right now. You can still redeem for the basket."
        case "PassInvalid": return "This index requires a Bankr pass to buy."
        case "ComponentNotBuyable", "ComponentStatus":
            return "\(token) can't be traded right now (its market may be closed or paused). Try again later."
        case "LegOutOfBand", "MispricedComponent", "LegDispersion":
            return "\(token)'s pool price is too far from its reference price right now, so the trade is blocked for safety. Try a smaller amount or try again later."
        case "PartialFill", "InsufficientPoolManagerFloat", "NoVenue":
            return "There isn't enough liquidity for \(token) to fill this amount. Try a smaller amount."
        case "LegFeeTooHigh": return "\(token)'s pool fee is too high right now. Try again later."
        case "LegacyMaterial", "LegacyUnpriced":
            return "This index still holds a retired token, so this trade is blocked. You can redeem for the basket instead."
        case "PriceStale":
            return "\(named ?? "One basket stock")'s price hasn't updated yet\(ctx.marketOpen == false ? " (the US market is closed)" : ""). Buying and selling resume when prices refresh; you can redeem for the basket now."
        case "ComponentListChanged": return "The basket changed while quoting. Try again."
        case "ZeroShares": return "Enter an amount above zero."
        default: return "The trade would fail onchain right now. Try a different amount or try again shortly."
        }
    }
}
