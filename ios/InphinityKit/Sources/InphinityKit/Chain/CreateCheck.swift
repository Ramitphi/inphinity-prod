import Foundation

// MARK: - Bankr's build-create (the Create tab owns the other Bankr calls: BankrAPI.swift, CreateModels.swift)

/// One unsigned transaction from build-create, kept loosely typed: `checkBuildCreate` validates every field.
public struct BuiltTx: Codable, Equatable, Sendable {
    public var to: JSON?
    public var data: JSON?
    public var value: JSON?
    public var chainId: JSON?
    public var description: JSON?
    public init(to: JSON?, data: JSON?, value: JSON?, chainId: JSON?, description: JSON? = nil) {
        self.to = to; self.data = data; self.value = value; self.chainId = chainId; self.description = description
    }
}

public struct BuildCreate: Codable, Equatable, Sendable {
    public var transactions: [BuiltTx]?
    public var indexAddress: String?
    public var sharesOut: String?
}

extension BankrAPI {
    /// Unsigned transactions (approval + create) for `account`. Never signs. Check them with `CreateCheck.check`
    /// before anything reaches the wallet.
    public func buildCreate(account: String, body: CreateBody) async throws -> BuildCreate {
        let json = try JSONEncoder().encode(AccountCreateBody(chain: Self.chain, account: account, body: body))
        let (data, code) = try await transport.post(base.appendingPathComponent("indexes/build-create"), json: json)
        return try decode(data, code: code, as: BuildCreate.self)
    }
}

// MARK: - Checking build-create before the wallet (src/lib/create-check.ts, review finding H-1, DECISIONS §19)

/// Every transaction Bankr's build-create returns is decoded and compared with what the user asked for; the wallet
/// steps are labelled with text the app writes itself. Same rules and the same refusal text as the web, checked
/// against fixtures generated from `checkBuildCreate` (`CreateCheckTests`).
public enum CreateCheck {
    public static let baseChainId = 8453
    static let zero = "0x0000000000000000000000000000000000000000"

    /// Bankr's IndexFactory `createIndex(params)` (docs.bankr.bot/index-tokens/abis/IndexFactory.json).
    public static let createIndex = ABIFunction("createIndex", [.tuple([
        .string, .string, .array(.address), .array(.uint(16)), .tuple([.uint(8), .uint(8), .uint(16)]),
        .address, .address, .address, .uint(256), .uint(256), .uint(256), .fixedBytes(32), .uint(16), .uint(16),
    ])], returns: [.address])
    static let indexCreatedTopic = Keccak.hash256(
        "IndexCreated(address,address,string,string,address[],uint16[],bytes32,bytes32,(uint16,uint16),uint16,(uint8,uint8,uint16),bool,bool,uint256,uint256)")

    public static let mode = ["off": 0, "manual": 1, "auto": 2]
    public static let rule = ["none": 0, "monthly": 1, "drift": 2]
    /// The factory call's minimum shares must be at least 95% of the quoted shares.
    public static let minSharesBps: UInt32 = 9_500

    /// Extra USDC an approval may cover above the first buy: 2 USDC or 1%, whichever is more.
    public static func approvalMargin(_ firstBuy: BigUInt) -> BigUInt {
        let pct = firstBuy / 100
        return pct > BigUInt(2_000_000) ? pct : BigUInt(2_000_000)
    }

    public enum Kind: String, Sendable { case approve, permit2, create }

    public struct Step: Equatable, Sendable {
        public let kind: Kind
        /// Wallet-step title the app writes itself (never the API's description).
        public let title: String
        public let tx: RawTx
    }

    public enum Result: Equatable, Sendable {
        case ok([Step])
        case refused(String)
    }

    static func usdc(_ raw: BigUInt) -> String { "\(Fmt.trim(TokenAmount.double(raw, decimals: 6))) USDC" }

    /// Validates `built` against the request `body` from `account`; `quotedShares` from quote-create bounds the
    /// factory call's minimum shares (required).
    public static func check(_ built: BuildCreate, body: CreateBody, account: String, quotedShares: BigUInt?) -> Result {
        func refuse(_ why: String) -> Result {
            .refused("Inphinity stopped this before your wallet: \(why) Nothing was sent. Try again later.")
        }
        let txs = built.transactions ?? []
        guard (1...3).contains(txs.count) else { return refuse("Bankr returned \(txs.count) transactions; an index needs one to three.") }
        guard body.firstBuy.token == "stable" else { return refuse("only a first buy in USDC is supported.") }
        guard let quoted = quotedShares, !quoted.isZero else { return refuse("there is no current quote to check the first buy against.") }
        guard let firstBuy = BigUInt(body.firstBuy.amountRaw) else { return refuse("the first buy is not the amount you entered.") }
        let cap = firstBuy + approvalMargin(firstBuy)

        var steps: [Step] = []
        for (i, t) in txs.enumerated() {
            let last = i == txs.count - 1
            guard let value = quantity(t.value ?? .number(0)) else { return refuse("a transaction has an unreadable value.") }
            guard value.isZero else { return refuse("a transaction would send ETH.") }
            guard chainId(t.chainId) == baseChainId else { return refuse("a transaction is not for Base.") }
            guard let dataHex = t.data?.string, isHex(dataHex, length: nil) else { return refuse("a transaction has unreadable data.") }
            guard let toRaw = t.to?.string, isHex(toRaw, length: 40) else { return refuse("a transaction has an unreadable address.") }
            let to = toRaw.lowercased()
            let data = Hex.decode(dataHex)
            let tx = RawTx(to: to, data: data ?? Data(), value: value)

            if to == Bankr.usdc {
                guard !last, steps.isEmpty else { return refuse("the USDC approval is not where it should be.") }
                guard let d = data, let args = Bankr.erc20Approve.decodeExact(d) else { return refuse("a USDC transaction is not an approval.") }
                let spender = args[0].address ?? "", amount = args[1].uint ?? BigUInt()
                guard spender == Bankr.factory || spender == Bankr.permit2 else { return refuse("the USDC approval is for an unknown address.") }
                guard amount <= cap else { return refuse("the USDC approval (\(usdc(amount))) is more than your first buy plus a small margin.") }
                steps.append(Step(kind: .approve, title: "Approve \(usdc(amount)) for Bankr's index factory", tx: tx))
            } else if to == Bankr.permit2 {
                guard !last, !steps.contains(where: { $0.kind == .permit2 }) else { return refuse("the Permit2 step is not where it should be.") }
                guard let d = data, let args = Bankr.permit2Approve.decodeExact(d) else { return refuse("a Permit2 transaction is not an allowance.") }
                guard args[0].address == Bankr.usdc, args[1].address == Bankr.factory else {
                    return refuse("the Permit2 allowance is not USDC for the index factory.")
                }
                let amount = args[2].uint ?? BigUInt()
                guard amount <= cap else { return refuse("the Permit2 allowance (\(usdc(amount))) is more than your first buy plus a small margin.") }
                steps.append(Step(kind: .permit2, title: "Allow the index factory to use that USDC (Permit2)", tx: tx))
            } else if to == Bankr.factory {
                guard last else { return refuse("the create transaction is not the last one.") }
                guard let d = data, let args = createIndex.decodeExact(d), let p = args.first?.tuple else {
                    return refuse("the factory transaction is not \"create index\".")
                }
                if let why = mismatch(p, body: body, account: account.lowercased(), firstBuy: firstBuy, quoted: quoted) { return refuse(why) }
                steps.append(Step(kind: .create, title: "Create \(body.symbol)", tx: tx))
            } else {
                return refuse("a transaction goes to an address that is not USDC, Permit2 or Bankr's index factory.")
            }
        }
        guard steps.filter({ $0.kind == .create }).count == 1 else { return refuse("there is no create transaction.") }
        return .ok(steps)
    }

    /// Why the decoded factory call differs from the request, or nil when it matches.
    static func mismatch(_ p: [ABIValue], body: CreateBody, account: String, firstBuy: BigUInt, quoted: BigUInt) -> String? {
        let comps = (p[2].array ?? []).compactMap(\.address)
        let weights = (p[3].array ?? []).compactMap { $0.uint?.uint64 }.map(Int.init)
        let reb = p[4].tuple ?? []
        let num = { (v: ABIValue?) in v?.uint?.uint64.map(Int.init) ?? -1 }
        guard p[0].string == body.name else { return "the index name is not the one you entered." }
        guard p[1].string == body.symbol else { return "the ticker is not the one you entered." }
        guard comps.count == body.components.count, weights.count == comps.count else { return "the basket is not the one you picked." }
        var want: [String: Int] = [:]
        for c in body.components { want[c.address.lowercased()] = c.weightBps }
        guard want.count == body.components.count else { return "the basket is not the one you picked." }
        for (i, a) in comps.enumerated() where want[a] != weights[i] { return "the basket or its weights are not the ones you picked." }
        guard reb.count == 3, num(reb[0]) == mode[body.rebalance.mode], num(reb[1]) == rule[body.rebalance.rule],
              num(reb[2]) == body.rebalance.driftBps else { return "the rebalancing setting is not the one you chose." }
        guard num(p[12]) == body.fees.feeBps, num(p[13]) == body.fees.holderShareBps else { return "the fee settings are not the ones you chose." }
        let feeRecipient = p[6].address ?? "", rebalancer = p[5].address ?? ""
        guard feeRecipient == zero || feeRecipient == account else { return "the index fees would go to someone else." }
        guard rebalancer == zero || rebalancer == account else { return "someone else would control rebalancing." }
        guard p[7].address == Bankr.usdc else { return "the first buy would not be paid in USDC." }
        guard p[9].uint == firstBuy else { return "the first buy is not the amount you entered." }
        guard let dead = p[8].uint, dead <= approvalMargin(firstBuy) else { return "the setup amount is larger than expected." }
        guard let minShares = p[10].uint, !minShares.isZero else { return "the first buy has no minimum, so it could fill at any price." }
        guard !(minShares.multiplied(by: 10_000) < quoted.multiplied(by: minSharesBps)) else { return "the first buy's minimum is far below the quote." }
        return nil
    }

    /// The new vault from the receipt's `IndexCreated` event emitted by the factory for `creator`.
    public static func createdVault(_ logs: [Log], creator: String) -> String? {
        let creatorWord = Data(repeating: 0, count: 12) + (Hex.decode(creator) ?? Data())
        for l in logs where l.address == Bankr.factory && l.topics.count >= 3 && l.topics[0] == indexCreatedTopic && l.topics[2] == creatorWord {
            return Hex.encode(l.topics[1].suffix(20))
        }
        return nil
    }

    // `BigInt(t.value ?? 0)`: a number, a decimal string or a 0x string.
    static func quantity(_ v: JSON) -> BigUInt? {
        switch v {
        case .number(let n): return n >= 0 && n == n.rounded() && n < 1.8e19 ? BigUInt(UInt64(n)) : nil
        case .string(let s):
            let t = s.trimmingCharacters(in: .whitespaces)
            if t.isEmpty { return BigUInt() }
            if t.hasPrefix("0x") || t.hasPrefix("0X") { return t.count > 2 ? BigUInt(hex: t) : nil }
            return BigUInt(t)
        case .bool(let b): return BigUInt(b ? 1 : 0)
        default: return nil
        }
    }

    // `Number(t.chainId)`.
    static func chainId(_ v: JSON?) -> Int? {
        switch v {
        case .number(let n)?: return n == n.rounded() ? Int(exactly: n) : nil
        case .string(let s)?:
            let t = s.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("0x") { return BigUInt(hex: t)?.uint64.flatMap { Int(exactly: $0) } }
            return Int(t)
        default: return nil
        }
    }

    static func isHex(_ s: String, length: Int?) -> Bool {
        guard s.hasPrefix("0x") else { return false }
        let body = s.dropFirst(2)
        if let length, body.count != length { return false }
        return body.utf8.allSatisfy { Hex.nibble($0) != nil }
    }
}
