import Foundation

/// Bankr index tokens on Base: addresses, the ABI fragments the app uses and the Universal Router V4 swap encoding.
/// A line-for-line port of the web's `src/lib/bankr.ts`; `BankrEncodingTests` checks every encoder byte for byte
/// against fixtures generated from that file (`scripts/ios-fixtures.ts`).
public enum Bankr {
    /// Base mainnet (docs.bankr.bot "Index token contracts" and Uniswap v4 on Base), lowercase.
    public static let factory = "0x49a3a6d33110425099a9f070d22f576f592b46eb"
    public static let hook = "0x2fd0ba044faa96a9d1b0f010c0dac3f696aa2888"
    public static let lens = "0x0e19bdeb4ef2443413926b9daa72e484f63bb72b"
    public static let universalRouter = "0x6ff5693b99212da76ad316178a184ab56d299b43"
    public static let v4Quoter = "0x0d5e0f971ed27fbff6c2837bf31316121532048d"
    public static let permit2 = "0x000000000022d473030f116ddee9f6b43ac78ba3"
    public static let usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
    public static let feeSplitter = "0x9a926c8435074b18d14ec8c11c3912681a112d99"
    public static let weth = "0x4200000000000000000000000000000000000006"

    public static let shareDecimals = 18
    public static let usdcDecimals = 6
    /// Buys and sells allow 1% below a fresh quote (Trade.tsx `SLIPPAGE_BPS`).
    public static let slippageBps = 100
    /// Redeem minimums allow 0.5% below the preview (Trade.tsx).
    public static let redeemSlippageBps = 50
    /// Router deadline: ten minutes from when the swap is encoded (Trade.tsx `deadlineIn(600)`).
    public static let deadlineSeconds: UInt64 = 600

    // MARK: ABI fragments

    static let poolKeyType = ABIType.tuple([.address, .address, .uint(24), .int(24), .address])

    public static let erc20Approve = ABIFunction("approve", [.address, .uint(256)], returns: [.bool])
    public static let erc20Allowance = ABIFunction("allowance", [.address, .address], returns: [.uint(256)])
    public static let erc20BalanceOf = ABIFunction("balanceOf", [.address], returns: [.uint(256)])
    public static let permit2Approve = ABIFunction("approve", [.address, .address, .uint(160), .uint(48)])
    public static let permit2Allowance = ABIFunction("allowance", [.address, .address, .address], returns: [.uint(160), .uint(48), .uint(48)])
    public static let poolsOf = ABIFunction("poolsOf", [.address], returns: [poolKeyType, poolKeyType])
    public static let buysPaused = ABIFunction("buysPaused", [.address], returns: [.bool])
    public static let passRequired = ABIFunction("passRequired", [.address], returns: [.bool])
    public static let navUsdE18 = ABIFunction("navUsdE18", [.address], returns: [.uint(256), .uint(256), .uint(256), .bool])
    public static let previewRedeem = ABIFunction("previewRedeem", [.address, .uint(256)], returns: [.array(.address), .array(.uint(256))])
    public static let redeem = ABIFunction("redeem", [.uint(256), .address, .array(.address), .array(.uint(256)), .array(.address)],
                                           returns: [.array(.address), .array(.uint(256)), .array(.bool)])
    public static let quoteExactInputSingle = ABIFunction(
        "quoteExactInputSingle", [.tuple([poolKeyType, .bool, .uint(128), .bytes])], returns: [.uint(256), .uint(256)])
    public static let execute = ABIFunction("execute", [.bytes, .array(.bytes), .uint(256)])
    public static let claimable = ABIFunction("claimable", [.address, .address], returns: [.uint(256)])
    public static let claim = ABIFunction("claim", [.address], returns: [.uint(256)])
    public static let claimMany = ABIFunction("claimMany", [.address, .array(.address)], returns: [.uint(256)])

    // MARK: Pool keys

    public struct PoolKey: Equatable, Sendable {
        public var currency0: String
        public var currency1: String
        public var fee: UInt64
        public var tickSpacing: Int64
        public var hooks: String

        public init(currency0: String, currency1: String, fee: UInt64, tickSpacing: Int64, hooks: String) {
            self.currency0 = currency0.lowercased(); self.currency1 = currency1.lowercased()
            self.fee = fee; self.tickSpacing = tickSpacing; self.hooks = hooks.lowercased()
        }

        init?(_ v: ABIValue) {
            guard let t = v.tuple, t.count == 5, let c0 = t[0].address, let c1 = t[1].address,
                  let fee = t[2].uint?.uint64, let ts = t[3].int, let hooks = t[4].address else { return nil }
            self.init(currency0: c0, currency1: c1, fee: fee, tickSpacing: ts, hooks: hooks)
        }

        var abi: ABIValue { .tuple([.address(currency0), .address(currency1), .uint(fee), .int(tickSpacing), .address(hooks)]) }
    }

    /// The index's stable (USDC) pool, from `hook.poolsOf(vault)` output.
    public static func stablePool(fromPoolsOf output: Data) throws -> PoolKey {
        let v = try poolsOf.decodeOutput(output)
        guard let key = PoolKey(v[0]) else { throw ABIError.badData("poolsOf") }
        return key
    }

    /// True when paying `currencyIn` means swapping currency0 for currency1.
    public static func zeroForOne(_ key: PoolKey, _ currencyIn: String) -> Bool { key.currency0 == currencyIn.lowercased() }

    /// The vault's stable pool uses Bankr's hook and pairs the vault with USDC (bankr.ts `isBankrPool`).
    public static func isBankrPool(_ vault: String, _ key: PoolKey) -> Bool {
        let a = vault.lowercased()
        return key.hooks == hook && ((key.currency0 == a && key.currency1 == usdc) || (key.currency1 == a && key.currency0 == usdc))
    }

    // MARK: Encoders (calldata without the Builder Code; `TxRunner` appends it)

    /// `UniversalRouter.execute` for one V4_SWAP: SETTLE → SWAP_EXACT_IN_SINGLE → TAKE_ALL (bankr.ts `encodeSwap`).
    public static func encodeSwap(_ key: PoolKey, currencyIn: String, amountIn: BigUInt, minOut: BigUInt, deadline: BigUInt) throws -> Data {
        let z = zeroForOne(key, currencyIn)
        let currencyOut = z ? key.currency1 : key.currency0
        let settle = try ABI.encode([.address(currencyIn.lowercased()), .uint(amountIn), .bool(true)], as: [.address, .uint(256), .bool])
        let swap = try ABI.encode(
            [.tuple([key.abi, .bool(z), .uint(amountIn), .uint(minOut), .bytes(Data())])],
            as: [.tuple([poolKeyType, .bool, .uint(128), .uint(128), .bytes])])
        let take = try ABI.encode([.address(currencyOut), .uint(minOut)], as: [.address, .uint(256)])
        let actions = Data([0x0b, 0x06, 0x0f]) // SETTLE, SWAP_EXACT_IN_SINGLE, TAKE_ALL
        let input = try ABI.encode([.bytes(actions), .array([.bytes(settle), .bytes(swap), .bytes(take)])], as: [.bytes, .array(.bytes)])
        return try execute.encode([.bytes(Data([0x10])), .array([.bytes(input)]), .uint(deadline)])
    }

    /// `V4Quoter.quoteExactInputSingle` calldata (read with eth_call; returns amountOut, gasEstimate).
    public static func encodeQuote(_ key: PoolKey, currencyIn: String, amount: BigUInt) throws -> Data {
        try quoteExactInputSingle.encode([.tuple([key.abi, .bool(zeroForOne(key, currencyIn)), .uint(amount), .bytes(Data())])])
    }

    /// `token.approve(spender, amount)`.
    public static func encodeApprove(spender: String, amount: BigUInt) throws -> Data {
        try erc20Approve.encode([.address(spender.lowercased()), .uint(amount)])
    }

    /// `Permit2.approve(token, spender, amount, expiration)`.
    public static func encodePermit2Approve(token: String, spender: String, amount: BigUInt, expiration: UInt64) throws -> Data {
        try permit2Approve.encode([.address(token.lowercased()), .address(spender.lowercased()), .uint(amount), .uint(expiration)])
    }

    /// `vault.redeem(shares, to, listed, minAmountsOut, [])` with each minimum 0.5% below the preview (Trade.tsx).
    public static func encodeRedeem(shares: BigUInt, to: String, tokens: [String], previewAmounts: [BigUInt]) throws -> Data {
        try redeem.encode([
            .uint(shares), .address(to.lowercased()), .array(tokens.map { .address($0.lowercased()) }),
            .array(previewAmounts.map { .uint(withSlippage($0, bps: redeemSlippageBps)) }), .array([]),
        ])
    }

    /// The creator-fee claim (CreatorFees.tsx): `claim(token)` for one currency, `claimMany(account, tokens)` for both.
    public static func encodeClaim(account: String, tokens: [String]) throws -> Data {
        if tokens.count == 1 { return try claim.encode([.address(tokens[0].lowercased())]) }
        return try claimMany.encode([.address(account.lowercased()), .array(tokens.map { .address($0.lowercased()) })])
    }

    /// `minOut` after allowing `bps` below a quote.
    public static func withSlippage(_ quoted: BigUInt, bps: Int) -> BigUInt {
        (quoted * BigUInt(UInt64(10_000 - bps))) / 10_000
    }

    /// Bankr's rough minimum buy in USDC units: max($1, $0.25 × basket size) after the fee, up to a cent
    /// (bankr.ts `estimateMinBuy`). The app probes the real floor with quotes, as the web does.
    public static func estimateMinBuy(componentCount: Int, feeBps: Int) -> BigUInt {
        let usd = max(1, 0.25 * Double(componentCount)) / (1 - Double(feeBps) / 10_000)
        return BigUInt(UInt64((usd * 100).rounded(.up))).multiplied(by: 10_000)
    }

    // MARK: Reverts

    /// Bankr's own errors and Uniswap's wrappers (bankr.ts `revertAbi`).
    public static let errors: [ABIErrorType] = [
        ABIErrorType("UnexpectedRevertBytes", [.bytes]),
        ABIErrorType("WrappedError", [.address, .fixedBytes(4), .bytes, .bytes]),
        ABIErrorType("BuyTooSmall"), ABIErrorType("SellTooSmall"), ABIErrorType("SellTooLarge"),
        ABIErrorType("BuysPaused"), ABIErrorType("SellsPaused"), ABIErrorType("PassInvalid"),
        ABIErrorType("ExactOutputNotSupported"), ABIErrorType("ComponentListChanged"),
        ABIErrorType("ComponentNotBuyable", [.address]), ABIErrorType("ComponentStatus", [.address, .uint(8)]),
        ABIErrorType("LegBelowMinimum", [.address, .uint(256), .uint(256)]), ABIErrorType("LegDispersion", [.address, .uint(256)]),
        ABIErrorType("LegFeeTooHigh", [.address, .uint(24)]), ABIErrorType("LegOutOfBand", [.address, .uint(256), .uint(256)]),
        ABIErrorType("LegacyMaterial", [.uint(256), .uint(256)]), ABIErrorType("LegacyUnpriced", [.address]),
        ABIErrorType("MispricedComponent", [.address]), ABIErrorType("NoVenue", [.address, .address]),
        ABIErrorType("PartialFill", [.address]), ABIErrorType("InsufficientPoolManagerFloat", [.address]),
        ABIErrorType("UnknownIndex", [.address]), ABIErrorType("PriceStale", [.address]), ABIErrorType("ZeroShares"),
        ABIErrorType("NothingToClaim"),
    ]

    public struct Revert: Equatable, Sendable {
        public let name: String
        public let args: [ABIValue]
    }

    /// The innermost Bankr error in revert data, unwrapping `UnexpectedRevertBytes` and `WrappedError`
    /// (bankr.ts `decodeRevert`). Nil when unknown.
    public static func decodeRevert(_ data: Data?) -> Revert? {
        var data = data
        for _ in 0..<4 {
            guard let d = data, d.count >= 4 else { return nil }
            let sel = Data(d.prefix(4))
            guard let e = errors.first(where: { $0.selector == sel }),
                  let args = try? ABI.decode(Data(d.dropFirst(4)), as: e.inputs) else { return nil }
            switch e.name {
            case "UnexpectedRevertBytes": data = args[0].bytes
            case "WrappedError": data = args[2].bytes
            default: return Revert(name: e.name, args: args)
            }
        }
        return nil
    }
}
