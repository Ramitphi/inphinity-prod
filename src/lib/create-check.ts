/**
 * Checks Bankr's `build-create` answer before any of it reaches the wallet (review finding H-1, DECISIONS §19).
 *
 * The app used to sign the returned transactions exactly as given, labelled with the API's own `description`. A
 * compromised or buggy API (or anything sitting between the browser and it) could then have the user approve their
 * USDC to any address, or create an index with someone else as fee recipient. Now every transaction is decoded and
 * compared with what the user asked for, and the wallet steps are labelled with text the app writes itself.
 *
 * Accepted, in this order and nothing else:
 *  1. optionally `USDC.approve(spender, amount)`, spender the factory or Permit2;
 *  2. optionally `Permit2.approve(USDC, factory, amount, expiration)`;
 *  3. exactly one `factory.createIndex(params)`, last.
 * Every transaction: `to` exactly USDC, Permit2 or `BANKR.factory`; `value` 0; `chainId` 8453; calldata that decodes
 * with the exact ABI and re-encodes to the same bytes (no trailing data). Approvals: at most the first buy plus a
 * small margin (Bankr adds a fixed "dead mint" of about 1.2 USDC, seen live on 23 Nov 2026). The factory call must match
 * the request: name, symbol, components and weights, rebalance mode/rule/drift, fee and holder share, pay token USDC,
 * creator buy equal to the first buy, a minimum-shares guard, and the fee recipient and rebalancer either the zero
 * address (the factory then uses the creator, as every live index shows) or the user's own address.
 *
 * Pure (viem only), so `bun test src/lib` covers it.
 */
import { decodeEventLog, decodeFunctionData, encodeFunctionData, erc20Abi, isAddressEqual, parseAbi, type Abi, type Address, type Hex, type Log } from 'viem'
import { BANKR, type BuildCreate, type CreateBody } from './bankr'

export const BASE_CHAIN_ID = 8453
const ZERO: Address = '0x0000000000000000000000000000000000000000'

/** Bankr's IndexFactory (docs.bankr.bot/index-tokens/abis/IndexFactory.json, checked 23 Nov 2026). */
export const factoryAbi = parseAbi([
  'function createIndex((string name, string symbol, address[] components, uint16[] weightsBps, (uint8 mode, uint8 rule, uint16 driftBps) rebalance, address rebalancer, address feeRecipient, address payToken, uint256 deadMintAmount, uint256 creatorBuyAmount, uint256 creatorBuyMinShares, bytes32 salt, uint16 feeBps, uint16 holderShareBps) p) returns (address vault)',
  'event IndexCreated(address indexed vault, address indexed creator, string name, string symbol, address[] components, uint16[] weightsBps, bytes32 stablePoolId, bytes32 wethPoolId, (uint16 feeBps, uint16 holderShareBps) fees, uint16 creatorShareBps, (uint8 mode, uint8 rule, uint16 driftBps) rebalance, bool passRequired, bool stockBearing, uint256 deadShares, uint256 creatorShares)',
])
const permit2ApproveAbi = parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)'])

/** The factory's enums, confirmed by decoding build-create for each choice (23 Nov 2026). */
export const MODE = { off: 0, manual: 1, auto: 2 } as const
export const RULE = { none: 0, monthly: 1, drift: 2 } as const

/** Extra USDC an approval may cover above the first buy: Bankr's dead mint (~1.2 USDC). 2 USDC or 1%, whichever is more. */
export const approvalMargin = (firstBuy: bigint) => {
  const pct = firstBuy / 100n
  return pct > 2_000_000n ? pct : 2_000_000n
}
/** The factory call's minimum shares must be at least this share of the quoted shares (Bankr uses 1% slippage). */
export const MIN_SHARES_BPS = 9_500n

export type CheckedStep = {
  kind: 'approve' | 'permit2' | 'create'
  /** Wallet-step title the app writes itself (never the API's description). */
  title: string
  tx: { to: Address; data: Hex; value: bigint }
}
export type CreateCheck = { ok: true; steps: CheckedStep[] } | { ok: false; reason: string }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const usdc = (raw: bigint) => `${Number(raw) / 1e6} USDC`

/**
 * Validates `built` against the request `body` from `account`. `quotedShares` (from quote-create) bounds the factory
 * call's minimum shares. Required: with no quote there is nothing to check the minimum against, so the build is refused (security review,
 * 26 Nov 2026). Returns the steps to sign, or a plain reason to refuse.
 */
export function checkBuildCreate(built: BuildCreate, body: CreateBody, account: Address, quotedShares: bigint | undefined): CreateCheck {
  const refuse = (why: string): CreateCheck => ({ ok: false, reason: `Inphinity stopped this before your wallet: ${why} Nothing was sent. Try again later.` })
  const txs = Array.isArray(built?.transactions) ? built.transactions : []
  if (txs.length < 1 || txs.length > 3) return refuse(`Bankr returned ${txs.length} transactions; an index needs one to three.`)
  if (body.firstBuy.token !== 'stable') return refuse('only a first buy in USDC is supported.')
  // Without a quote the minimum-shares guard can't be checked, so a first buy could fill at any price.
  if (quotedShares === undefined || quotedShares <= 0n) return refuse('there is no current quote to check the first buy against.')
  const firstBuy = BigInt(body.firstBuy.amountRaw)
  const cap = firstBuy + approvalMargin(firstBuy)

  const steps: CheckedStep[] = []
  for (const [i, t] of txs.entries()) {
    const last = i === txs.length - 1
    let value: bigint
    try { value = BigInt(t.value ?? 0) } catch { return refuse('a transaction has an unreadable value.') }
    if (value !== 0n) return refuse('a transaction would send ETH.')
    if (Number(t.chainId) !== BASE_CHAIN_ID) return refuse('a transaction is not for Base.')
    if (typeof t.data !== 'string' || !/^0x[0-9a-fA-F]*$/.test(t.data)) return refuse('a transaction has unreadable data.')
    if (typeof t.to !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(t.to)) return refuse('a transaction has an unreadable address.')
    const tx = { to: t.to, data: t.data, value }

    if (same(t.to, BANKR.usdc)) {
      if (last || steps.length > 0) return refuse('the USDC approval is not where it should be.')
      const d = decodeExact(erc20Abi, t.data)
      if (!d || d.functionName !== 'approve') return refuse('a USDC transaction is not an approval.')
      const [spender, amount] = d.args as readonly [Address, bigint]
      if (!same(spender, BANKR.factory) && !same(spender, BANKR.permit2)) return refuse('the USDC approval is for an unknown address.')
      if (amount > cap) return refuse(`the USDC approval (${usdc(amount)}) is more than your first buy plus a small margin.`)
      steps.push({ kind: 'approve', title: `Approve ${usdc(amount)} for Bankr's index factory`, tx })
    } else if (same(t.to, BANKR.permit2)) {
      if (last || steps.some((s) => s.kind === 'permit2')) return refuse('the Permit2 step is not where it should be.')
      const d = decodeExact(permit2ApproveAbi, t.data)
      if (!d) return refuse('a Permit2 transaction is not an allowance.')
      const [token, spender, amount] = d.args as readonly [Address, Address, bigint, number]
      if (!same(token, BANKR.usdc) || !same(spender, BANKR.factory)) return refuse('the Permit2 allowance is not USDC for the index factory.')
      if (amount > cap) return refuse(`the Permit2 allowance (${usdc(amount)}) is more than your first buy plus a small margin.`)
      steps.push({ kind: 'permit2', title: 'Allow the index factory to use that USDC (Permit2)', tx })
    } else if (same(t.to, BANKR.factory)) {
      if (!last) return refuse('the create transaction is not the last one.')
      const d = decodeExact(factoryAbi, t.data)
      if (!d || d.functionName !== 'createIndex') return refuse('the factory transaction is not "create index".')
      const why = paramsMismatch(d.args[0] as Params, body, account, firstBuy, quotedShares)
      if (why) return refuse(why)
      steps.push({ kind: 'create', title: `Create ${body.symbol}`, tx })
    } else {
      return refuse('a transaction goes to an address that is not USDC, Permit2 or Bankr\'s index factory.')
    }
  }
  if (steps.filter((s) => s.kind === 'create').length !== 1) return refuse('there is no create transaction.')
  return { ok: true, steps }
}

type Params = {
  name: string; symbol: string; components: readonly Address[]; weightsBps: readonly number[]
  rebalance: { mode: number; rule: number; driftBps: number }; rebalancer: Address; feeRecipient: Address; payToken: Address
  deadMintAmount: bigint; creatorBuyAmount: bigint; creatorBuyMinShares: bigint; salt: Hex; feeBps: number; holderShareBps: number
}

/** Why the decoded factory call differs from the request, or null when it matches. */
function paramsMismatch(p: Params, body: CreateBody, account: Address, firstBuy: bigint, quotedShares: bigint): string | null {
  if (p.name !== body.name) return 'the index name is not the one you entered.'
  if (p.symbol !== body.symbol) return 'the ticker is not the one you entered.'
  if (p.components.length !== body.components.length || p.weightsBps.length !== p.components.length) return 'the basket is not the one you picked.'
  const want = new Map(body.components.map((c) => [c.address.toLowerCase(), c.weightBps]))
  if (want.size !== body.components.length) return 'the basket is not the one you picked.'
  for (const [i, a] of p.components.entries()) {
    if (want.get(a.toLowerCase()) !== p.weightsBps[i]) return 'the basket or its weights are not the ones you picked.'
  }
  if (p.rebalance.mode !== MODE[body.rebalance.mode] || p.rebalance.rule !== RULE[body.rebalance.rule] || p.rebalance.driftBps !== body.rebalance.driftBps) {
    return 'the rebalancing setting is not the one you chose.'
  }
  if (p.feeBps !== body.fees.feeBps || p.holderShareBps !== body.fees.holderShareBps) return 'the fee settings are not the ones you chose.'
  if (!isAddressEqual(p.feeRecipient, ZERO) && !isAddressEqual(p.feeRecipient, account)) return 'the index fees would go to someone else.'
  if (!isAddressEqual(p.rebalancer, ZERO) && !isAddressEqual(p.rebalancer, account)) return 'someone else would control rebalancing.'
  if (!isAddressEqual(p.payToken, BANKR.usdc)) return 'the first buy would not be paid in USDC.'
  if (p.creatorBuyAmount !== firstBuy) return 'the first buy is not the amount you entered.'
  if (p.deadMintAmount > approvalMargin(firstBuy)) return 'the setup amount is larger than expected.'
  if (p.creatorBuyMinShares === 0n) return 'the first buy has no minimum, so it could fill at any price.'
  if (p.creatorBuyMinShares * 10_000n < quotedShares * MIN_SHARES_BPS) return 'the first buy\'s minimum is far below the quote.'
  return null
}

type Decoded = { functionName: string; args: readonly unknown[] }

/** Decodes `data` with `abi` and accepts it only if re-encoding gives the same bytes (no trailing or odd data). */
function decodeExact(abi: Abi, data: Hex): Decoded | null {
  try {
    const d = decodeFunctionData({ abi, data }) as Decoded
    const again = encodeFunctionData({ abi, functionName: d.functionName, args: d.args })
    return again.toLowerCase() === data.toLowerCase() ? d : null
  } catch { return null }
}

/** The new vault's address from the receipt's `IndexCreated` event (emitted by the factory, for `creator`). */
export function createdVault(logs: readonly Log[], creator: Address): Address | undefined {
  for (const l of logs) {
    if (!same(l.address, BANKR.factory)) continue
    try {
      const e = decodeEventLog({ abi: factoryAbi, data: l.data, topics: l.topics, eventName: 'IndexCreated' })
      if (isAddressEqual(e.args.creator, creator)) return e.args.vault
    } catch { /* another event */ }
  }
  return undefined
}
