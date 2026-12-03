/**
 * Bankr index tokens on Base: addresses, the ABI fragments Inphinity uses, the public API client and the
 * Universal Router encoding for buys and sells. Docs: https://docs.bankr.bot/token-launching/index-tokens-for-developers
 *
 * No browser-only code here (no import.meta.env), so scripts can import it too.
 */
import { BaseError, decodeErrorResult, encodeAbiParameters, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem'

// ── Base mainnet addresses (docs.bankr.bot "Index token contracts" and Uniswap v4 on Base) ──────────────────────
export const BANKR = {
  factory: '0x49a3A6D33110425099A9f070d22f576f592b46eB',
  hook: '0x2Fd0ba044Faa96A9d1B0f010C0Dac3F696aA2888',
  lens: '0x0E19BDeB4EF2443413926b9Daa72E484f63BB72b',
  rebalancer: '0x6Eb0384bFA45dC637ec27f96Ba8898620a3Dcb66',
  universalRouter: '0x6fF5693b99212Da76ad316178A184AB56D299b43',
  v4Quoter: '0x0d5e0F971ED27FBfF6c2837bf31316121532048D',
  permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  /** Collects each index's creator fee; creators claim here (docs.bankr.bot "Index token contracts"). */
  feeSplitter: '0x9a926c8435074B18D14EC8c11C3912681a112d99',
} as const satisfies Record<string, Address>

/** WETH on Base: the other currency creator fees can be paid in (trades through an index's WETH pool). */
export const WETH: Address = '0x4200000000000000000000000000000000000006'

export const API = 'https://api.bankr.bot'
/**
 * How long Vercel's CDN keeps Bankr's index list and index details for everyone (api/indexes.ts,
 * api/index-detail.ts; DECISIONS §42): 15 s fresh, then served stale for up to 45 s while one request refreshes it.
 * The browser polls every 30 s, so a status change (e.g. buys paused) shows within about a minute; trades are
 * simulated against the chain before the wallet opens, so a stale status never sends a bad trade.
 */
export const BANKR_EDGE_CACHE = 'public, s-maxage=15, stale-while-revalidate=45'
export const CHAIN = 'base'
/** Index shares have 18 decimals; USDC has 6; Coinbase B20 stocks have 8. */
export const SHARE_DECIMALS = 18
export const USDC_DECIMALS = 6

// ── ABI fragments ───────────────────────────────────────────────────────────────────────────────────────────────
const poolKey = {
  type: 'tuple',
  components: [
    { name: 'currency0', type: 'address' },
    { name: 'currency1', type: 'address' },
    { name: 'fee', type: 'uint24' },
    { name: 'tickSpacing', type: 'int24' },
    { name: 'hooks', type: 'address' },
  ],
} as const

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address }

export const hookAbi = [
  { type: 'function', name: 'poolsOf', stateMutability: 'view', inputs: [{ name: 'vault', type: 'address' }], outputs: [{ name: 'stableKey', ...poolKey }, { name: 'wethKey', ...poolKey }] },
  { type: 'function', name: 'buysPaused', stateMutability: 'view', inputs: [{ name: 'vault', type: 'address' }], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'sellsPaused', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'passRequired', stateMutability: 'view', inputs: [{ name: 'vault', type: 'address' }], outputs: [{ name: '', type: 'bool' }] },
] as const

export const lensAbi = [
  {
    type: 'function', name: 'navUsdE18', stateMutability: 'view', inputs: [{ name: 'vault', type: 'address' }],
    outputs: [{ name: 'nav', type: 'uint256' }, { name: 'circulating', type: 'uint256' }, { name: 'navPerShareE18', type: 'uint256' }, { name: 'complete', type: 'bool' }],
  },
  {
    type: 'function', name: 'previewRedeem', stateMutability: 'view', inputs: [{ name: 'vault', type: 'address' }, { name: 'shares', type: 'uint256' }],
    outputs: [{ name: 'tokens', type: 'address[]' }, { name: 'amounts', type: 'uint256[]' }],
  },
] as const

export const vaultAbi = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  {
    type: 'function', name: 'redeem', stateMutability: 'nonpayable',
    inputs: [
      { name: 'shares', type: 'uint256' }, { name: 'to', type: 'address' }, { name: 'listed', type: 'address[]' },
      { name: 'minAmountsOut', type: 'uint256[]' }, { name: 'forfeit', type: 'address[]' },
    ],
    outputs: [{ name: 'tokens', type: 'address[]' }, { name: 'amounts', type: 'uint256[]' }, { name: 'deferred', type: 'bool[]' }],
  },
] as const

export const quoterAbi = [
  {
    type: 'function', name: 'quoteExactInputSingle', stateMutability: 'nonpayable',
    inputs: [{
      name: 'params', type: 'tuple',
      components: [
        { name: 'poolKey', ...poolKey }, { name: 'zeroForOne', type: 'bool' },
        { name: 'exactAmount', type: 'uint128' }, { name: 'hookData', type: 'bytes' },
      ],
    }],
    outputs: [{ name: 'amountOut', type: 'uint256' }, { name: 'gasEstimate', type: 'uint256' }],
  },
] as const

export const permit2Abi = [
  {
    type: 'function', name: 'approve', stateMutability: 'nonpayable',
    inputs: [{ name: 'token', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'amount', type: 'uint160' }, { name: 'expiration', type: 'uint48' }],
    outputs: [],
  },
  {
    type: 'function', name: 'allowance', stateMutability: 'view',
    inputs: [{ name: 'user', type: 'address' }, { name: 'token', type: 'address' }, { name: 'spender', type: 'address' }],
    outputs: [{ name: 'amount', type: 'uint160' }, { name: 'expiration', type: 'uint48' }, { name: 'nonce', type: 'uint48' }],
  },
] as const

/** Bankr's FeeSplitter: what an account can claim, and the claim itself (paid to the caller / to `account`). */
export const feeSplitterAbi = parseAbi([
  'function claimable(address account, address token) view returns (uint256)',
  'function claim(address token) returns (uint256)',
  'function claimMany(address account, address[] tokens) returns (uint256)',
  'error NothingToClaim()',
])

export const routerAbi = [
  {
    type: 'function', name: 'execute', stateMutability: 'payable',
    inputs: [{ name: 'commands', type: 'bytes' }, { name: 'inputs', type: 'bytes[]' }, { name: 'deadline', type: 'uint256' }],
    outputs: [],
  },
] as const

// ── Universal Router: one V4_SWAP with SETTLE → SWAP_EXACT_IN_SINGLE → TAKE_ALL ─────────────────────────────────
const V4_SWAP = '0x10'
const ACTIONS = '0x0b060f' // SETTLE (0x0b), SWAP_EXACT_IN_SINGLE (0x06), TAKE_ALL (0x0f)

/** True when paying `currencyIn` means swapping currency0 for currency1. */
export const zeroForOne = (key: PoolKey, currencyIn: Address) => key.currency0.toLowerCase() === currencyIn.toLowerCase()

/** The other currency of the pool. */
export const otherCurrency = (key: PoolKey, currency: Address): Address =>
  zeroForOne(key, currency) ? key.currency1 : key.currency0

/**
 * Calldata for `UniversalRouter.execute` that swaps exactly `amountIn` of `currencyIn` through the index's stable pool
 * and sends at least `minOut` of the other currency to the caller. ERC-20 input is pulled through Permit2.
 */
export function encodeSwap(key: PoolKey, currencyIn: Address, amountIn: bigint, minOut: bigint, deadline: bigint): Hex {
  const z = zeroForOne(key, currencyIn)
  const currencyOut = z ? key.currency1 : key.currency0
  const settle = encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }, { type: 'bool' }], [currencyIn, amountIn, true])
  const swap = encodeAbiParameters(
    [{
      type: 'tuple',
      components: [
        { name: 'poolKey', ...poolKey }, { name: 'zeroForOne', type: 'bool' }, { name: 'amountIn', type: 'uint128' },
        { name: 'amountOutMinimum', type: 'uint128' }, { name: 'hookData', type: 'bytes' },
      ],
    }],
    [{ poolKey: key, zeroForOne: z, amountIn, amountOutMinimum: minOut, hookData: '0x' }],
  )
  const take = encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [currencyOut, minOut])
  const input = encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [ACTIONS, [settle, swap, take]])
  return encodeFunctionData({ abi: routerAbi, functionName: 'execute', args: [V4_SWAP, [input], deadline] })
}

/** `minOut` after allowing `slippageBps` below a quote. */
export const withSlippage = (quoted: bigint, slippageBps: number) => (quoted * BigInt(10_000 - slippageBps)) / 10_000n

// ── Public API (read-only, CORS-enabled; rate-limited per IP) ───────────────────────────────────────────────────
export type IndexSummary = {
  address: Address; name: string; symbol: string; imageUrl: string | null
  kind: 'stocks' | 'tokens' | 'mixed'; componentCount: number
  componentsPreview: { symbol: string; imageUrl: string | null }[]
  /** `navUsd` is null when Bankr has no fresh NAV for the index (seen for most token and mixed indexes). */
  strengthUsd: number; navUsd: number | null; change24hPct: number | null; vol24hUsd: number
  creator: Address; createdAt: string; tradingPaused: boolean
}

export type IndexComponent = {
  address: Address; symbol: string; name: string; decimals: number; imageUrl: string | null; isStock: boolean
  lifecycle: string; targetBps: number; currentBps: number; balanceRaw: string; valueUsd: number | null; priceUsd: number | null
  priceSource: string; depth2PctUsd: number | null; state: string; sessionOnly: boolean
}

export type IndexDetail = Omit<IndexSummary, 'componentsPreview' | 'componentCount' | 'tradingPaused'> & {
  description: string | null; feeRecipient: Address; rebalancer: Address; stockBearing: boolean
  /** Null together with `navUsd` (then `status.navStale` is true); the lens's onchain `navUsdE18` still answers. */
  navPerShareUsd: number | null; navAsOf: string; circulatingSupplyRaw: string
  feeBps: number; holderShareBps: number; fees: { totalBps: number; bankrBps: number; creatorBps: number; holdersBps: number }
  rebalance: { mode: 'off' | 'manual' | 'auto'; rule: string; driftBps: number; pending: unknown }
  plan: unknown
  /** `buysBlocked` / `sellsBlocked` arrive as strings or objects; `getIndex` normalises them to readable text. */
  status: IndexStatus
  components: IndexComponent[]
}

export type IndexStatus = { buysBlocked: string | null; sellsBlocked: string | null; marketOpen: boolean; navStale: boolean }

export type EligibleComponent = {
  address: Address; symbol: string; name: string; imageUrl: string | null; isStock: boolean; priceSource: string
  depth2PctUsd: number | null; eligible: boolean; refusal: string | null; rebalanceable: boolean; sessionOnly: boolean
}

export type CreateConfig = {
  factory: Address
  bounds: { feeBps: { min: number; max: number; step: number }; holderShareBps: { min: number; max: number; step: number } }
  defaults: Record<'tokens' | 'stocks' | 'mixed', { feeBps: number; holderShareBps: number }>
  seedFloorUsd: Record<'tokens' | 'stocks' | 'mixed', number>
  creation: { status: string }
}

export type CreateBody = {
  name: string; symbol: string; description?: string
  components: { address: Address; weightBps: number }[]
  rebalance: { mode: 'off' | 'manual' | 'auto'; rule: 'none' | 'monthly' | 'drift'; driftBps: number }
  firstBuy: { token: 'stable' | 'weth'; amountRaw: string }
  fees: { feeBps: number; holderShareBps: number }
}

export type Blocker = { code: string; floorUsd?: number; seedUsd?: number; symbol?: string }
export type QuoteCreate = { sharesOut: string; blockers: Blocker[]; warnings: unknown[]; fees: IndexDetail['fees'] }
export type BuiltTx = { to: Address; data: Hex; value: Hex; chainId: number; description: string }
export type BuildCreate = { transactions: BuiltTx[]; indexAddress: Address; sharesOut: string }

export type CreatorFees = {
  account: string
  stable: { address: string; symbol: string; decimals: number; claimableRaw: string }
  weth: { address: string; symbol: string; decimals: number; claimableRaw: string }
  byIndex: { address: string; symbol: string; creatorBps: number; lifetimeStableRaw: string; lifetimeWethRaw: string }[]
}

export class BankrApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) { super(message) }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const j = json as { error?: string; message?: string; details?: { message?: string }[] } | null
    const detail = j?.details?.map((d) => d.message).filter(Boolean).join('; ')
    const msg = [j?.error ?? j?.message ?? res.statusText, detail].filter(Boolean).join(' ')
    throw new BankrApiError(`Bankr API ${res.status}: ${msg}`, res.status, json)
  }
  return json as T
}

export const bankrApi = {
  /** Every live index on Base, following `nextCursor` (the API returns at most 50 per page). */
  listIndexes: async (opts: { kind?: 'stocks' | 'tokens' | 'mixed'; sort?: 'strength' | 'newest'; maxPages?: number } = {}) => {
    const items: IndexSummary[] = []
    let cursor: string | null = null
    for (let page = 0; page < (opts.maxPages ?? 10); page++) {
      const q = new URLSearchParams({ chain: CHAIN, limit: '50' })
      if (opts.kind) q.set('kind', opts.kind)
      if (opts.sort) q.set('sort', opts.sort)
      if (cursor) q.set('cursor', cursor)
      const res: { items: IndexSummary[]; nextCursor: string | null } = await call(`/indexes?${q}`)
      items.push(...res.items)
      cursor = res.nextCursor
      if (!cursor) break
    }
    return items
  },
  /**
   * An account's creator fees: claimable now and earned per index (`lifetime*Raw`). Null when it has none (404).
   * Display only: the claim itself reads `claimable` onchain and calls `BANKR.feeSplitter`, never an API address.
   */
  creatorFees: async (account: string) => {
    try { return await call<CreatorFees>(`/indexes/fees?chain=${CHAIN}&account=${account}`) }
    catch (e) { if (e instanceof BankrApiError && e.status === 404) return null; throw e }
  },
  getIndex: async (address: string) => normaliseDetail(await call<IndexDetail>(`/indexes/${address}?chain=${CHAIN}`)),
  components: async (kind: 'stocks' | 'tokens') =>
    (await call<{ components: EligibleComponent[] }>(`/indexes/components?chain=${CHAIN}&kind=${kind}`)).components,
  createConfig: () => call<CreateConfig>(`/indexes/create-config?chain=${CHAIN}`),
  tickerAvailable: async (ticker: string) =>
    (await call<{ available: boolean }>(`/indexes/ticker?chain=${CHAIN}&ticker=${encodeURIComponent(ticker)}`)).available,
  /** Free check: shares the first buy mints, fees, and `blockers` that must be empty before building. */
  quoteCreate: (account: Address, body: CreateBody) => call<QuoteCreate>('/indexes/quote-create', { chain: CHAIN, account, ...body }),
  /** Unsigned transactions (approval + create) for `account` to sign and send in order. Never signs. */
  buildCreate: (account: Address, body: CreateBody) => call<BuildCreate>('/indexes/build-create', { chain: CHAIN, account, ...body }),
}

// ── Normalising API fields ──────────────────────────────────────────────────────────────────────────────────────
// One normaliser for Bankr's index detail (from PRs #20 and #22, unified in the 23 Nov release).
const words = (v: string) => v.replace(/[_-]+/g, ' ').trim()
const tick = (symbol: string) => symbol.replace(/c$/, '')
/** Shown when Bankr says something is blocked without saying what. */
const BLOCKED = 'blocked by Bankr'

/**
 * Readable text for a `status.buysBlocked` / `sellsBlocked` value, which the API sends as a string, null, or (since
 * Nov 2026) an object such as `{"kind":"component","components":[{"symbol":"SNDKc","state":"multiplier_changed"}]}`
 * ("SNDK multiplier changed"). Null when nothing is blocked. Never returns an object, so it is always safe to render.
 */
export function blockedText(v: unknown): string | null {
  if (v === null || v === undefined || v === false) return null
  if (typeof v === 'string') return v.trim() ? words(v) : null
  if (typeof v !== 'object') return BLOCKED
  const o = v as { kind?: unknown; reason?: unknown; message?: unknown; components?: unknown }
  if (Array.isArray(o.components) && o.components.length > 0) {
    return o.components.map((c: unknown) => {
      const x = (c ?? {}) as { symbol?: unknown; address?: unknown; state?: unknown }
      const who = typeof x.symbol === 'string' && x.symbol ? tick(x.symbol)
        : typeof x.address === 'string' && x.address ? `${x.address.slice(0, 8)}…` : 'a basket token'
      return `${who} ${typeof x.state === 'string' && x.state.trim() ? words(x.state) : 'not tradable'}`
    }).join(', ')
  }
  for (const k of [o.message, o.reason, o.kind]) if (typeof k === 'string' && k.trim()) return words(k)
  return BLOCKED
}

/** The index status with both block reasons turned into text, whatever shape the API used. */
export function normaliseStatus(raw: unknown): IndexStatus {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    buysBlocked: blockedText(s.buysBlocked),
    sellsBlocked: blockedText(s.sellsBlocked),
    // A missing flag must not make the app claim the market is closed.
    marketOpen: s.marketOpen !== false,
    navStale: s.navStale === true,
  }
}

/** Makes an API index detail safe to render: status fields become text, component states strings. */
export function normaliseDetail(d: IndexDetail): IndexDetail {
  return {
    ...d,
    status: normaliseStatus((d as { status?: unknown }).status),
    components: (Array.isArray(d.components) ? d.components : [])
      .map((c) => ({ ...c, state: typeof c.state === 'string' ? c.state : blockedText(c.state) ?? 'ok' })),
  }
}

/**
 * Whether Inphinity offers full trading for this API detail on the page for `routeAddress`: a stock-only index
 * (`kind === 'stocks'` and every component a tokenized stock) whose API address is the one in the route.
 */
export function isStockOnly(d: IndexDetail, routeAddress: string): boolean {
  return d.address.toLowerCase() === routeAddress.toLowerCase() && d.kind === 'stocks' && d.components.length > 0 && d.components.every((c) => c.isStock)
}

/**
 * Onchain check that `address` is a Bankr index vault: the hook's `poolsOf` reverts for any other address (verified by
 * eth_call on Base, 23 Nov 2026), and a vault's stable pool uses Bankr's hook and pairs the vault with USDC.
 */
export function isBankrPool(address: string, key: PoolKey): boolean {
  const a = address.toLowerCase()
  const c0 = key.currency0.toLowerCase()
  const c1 = key.currency1.toLowerCase()
  const usdc = BANKR.usdc.toLowerCase()
  return key.hooks.toLowerCase() === BANKR.hook.toLowerCase() && ((c0 === a && c1 === usdc) || (c1 === a && c0 === usdc))
}

/** Human text for a quote-create blocker code. */
export function describeBlocker(b: Blocker): string {
  switch (b.code) {
    case 'SEED_BELOW_FLOOR': return `The first buy must be worth at least $${b.floorUsd ?? 100} (it is $${(b.seedUsd ?? 0).toFixed(2)}).`
    default: return b.code.replace(/_/g, ' ').toLowerCase() + (b.symbol ? ` (${b.symbol})` : '')
  }
}

// ── Reverts: unwrap Uniswap v4's wrappers down to Bankr's own error ─────────────────────────────────────────────
/**
 * A revert inside Bankr's hook reaches the caller wrapped twice: the V4Quoter re-throws it as
 * `UnexpectedRevertBytes(bytes)` (0x6190b2b0), and the PoolManager wraps hook reverts in
 * `WrappedError(target, selector, reason, details)` (0x90bfb865). `reason` holds the hook's error. Bankr errors below
 * come from https://docs.bankr.bot/index-tokens/abis/IndexHook.json and IndexVault.json.
 */
export const revertAbi = parseAbi([
  'error UnexpectedRevertBytes(bytes revertData)',
  'error WrappedError(address target, bytes4 selector, bytes reason, bytes details)',
  // IndexHook
  'error BuyTooSmall()',
  'error SellTooSmall()',
  'error SellTooLarge()',
  'error BuysPaused()',
  'error SellsPaused()',
  'error PassInvalid()',
  'error ExactOutputNotSupported()',
  'error ComponentListChanged()',
  'error ComponentNotBuyable(address token)',
  'error ComponentStatus(address token, uint8 status)',
  'error LegBelowMinimum(address token, uint256 out, uint256 minOut)',
  'error LegDispersion(address token, uint256 spreadBps)',
  'error LegFeeTooHigh(address token, uint24 feePips)',
  'error LegOutOfBand(address token, uint256 valueInUsdE18, uint256 valueOutUsdE18)',
  'error LegacyMaterial(uint256 legacyUsdE18, uint256 navUsdE18)',
  'error LegacyUnpriced(address token)',
  'error MispricedComponent(address token)',
  'error NoVenue(address token, address quote)',
  'error PartialFill(address token)',
  'error InsufficientPoolManagerFloat(address currency)',
  'error UnknownIndex(address vault)',
  // Not in Bankr's published ABIs (Nov 2026). Selector 0x3b36a5b9 seen in quoter reverts on 23 Nov 2026 when every
  // index reported navStale before the US open; keccak256("PriceStale(address)") matches. The address is a component.
  'error PriceStale(address token)',
  // IndexVault (also raised through the hook and the lens during a sell)
  'error ZeroShares()',
  'error SellExceedsSupply()',
  'error SellNotOpen()',
])

export type BankrRevert = { name: string; args: readonly unknown[] }

/** The innermost error in revert data, unwrapping `UnexpectedRevertBytes` and `WrappedError`. Null if unknown. */
export function decodeRevert(data: Hex | undefined): BankrRevert | null {
  for (let depth = 0; data && data.length >= 10 && depth < 4; depth++) {
    let e
    try { e = decodeErrorResult({ abi: revertAbi, data }) } catch { return null }
    if (e.errorName === 'UnexpectedRevertBytes') data = e.args[0]
    else if (e.errorName === 'WrappedError') data = e.args[2]
    else return { name: e.errorName, args: e.args ?? [] }
  }
  return null
}

/** Raw revert data carried by a viem error (from `simulateContract`, `readContract` or `call`), if any. */
export function revertData(err: unknown): Hex | undefined {
  const isHex = (v: unknown): v is Hex => typeof v === 'string' && /^0x[0-9a-f]*$/i.test(v) && v.length >= 10
  const found = err instanceof BaseError ? err.walk((e) => {
    const x = e as { raw?: unknown; data?: unknown }
    return isHex(x.raw) || isHex(x.data) || isHex((x.data as { data?: unknown } | undefined)?.data)
  }) : null
  const x = found as { raw?: unknown; data?: unknown } | null
  if (!x) return undefined
  if (isHex(x.raw)) return x.raw
  if (isHex(x.data)) return x.data
  const nested = (x.data as { data?: unknown } | undefined)?.data
  return isHex(nested) ? nested : undefined
}

/** The decoded Bankr error behind a viem error, or null. */
export const bankrRevert = (err: unknown) => decodeRevert(revertData(err))

// ── Minimum buy ─────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Bankr's hook rejects small buys with `BuyTooSmall()`; neither the docs nor a view function state the floor. Probing
 * the V4Quoter on every live Base index (16 Nov 2026) puts it at about max($1, $0.25 × basket size) after the index
 * fee, e.g. $1.76 for a 7-stock index at 0.50%. This is that estimate in USDC units, rounded up to a cent.
 */
export function estimateMinBuy(componentCount: number, feeBps: number): bigint {
  const usd = Math.max(1, 0.25 * componentCount) / (1 - feeBps / 10_000)
  return BigInt(Math.ceil(usd * 100)) * 10_000n
}

const CENT = 10_000n // 0.01 USDC

/**
 * The smallest whole-cent USDC buy the hook accepts right now: starts at `estimateMinBuy` and moves a cent at a time,
 * checking each amount with `quote` (which must throw on a revert). Usually two quotes. Null when a quote fails for
 * any reason other than `BuyTooSmall` (buys paused, a price out of band, …) or the floor is far from the estimate.
 */
export async function findMinBuy(quote: (usdcIn: bigint) => Promise<unknown>, componentCount: number, feeBps: number): Promise<bigint | null> {
  /** true = fills, false = too small; throws for anything else. */
  const fills = async (amount: bigint) => {
    try { await quote(amount); return true } catch (e) {
      if (bankrRevert(e)?.name === 'BuyTooSmall') return false
      throw e
    }
  }
  try {
    let amount = estimateMinBuy(componentCount, feeBps)
    if (await fills(amount)) {
      for (let i = 0; i < 25 && amount > CENT && (await fills(amount - CENT)); i++) amount -= CENT
      return amount
    }
    for (let i = 0; i < 25; i++) {
      amount += CENT
      if (await fills(amount)) return amount
    }
    return null
  } catch {
    return null
  }
}
