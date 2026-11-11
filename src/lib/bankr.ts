/**
 * Bankr index tokens on Base: addresses, the ABI fragments Inphinity uses, the public API client and the
 * Universal Router encoding for buys and sells. Docs: https://docs.bankr.bot/token-launching/index-tokens-for-developers
 *
 * No browser-only code here (no import.meta.env), so scripts can import it too.
 */
import { encodeAbiParameters, encodeFunctionData, type Address, type Hex } from 'viem'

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
} as const satisfies Record<string, Address>

export const API = 'https://api.bankr.bot'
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
  strengthUsd: number; navUsd: number; change24hPct: number | null; vol24hUsd: number
  creator: Address; createdAt: string; tradingPaused: boolean
}

export type IndexComponent = {
  address: Address; symbol: string; name: string; decimals: number; imageUrl: string | null; isStock: boolean
  lifecycle: string; targetBps: number; currentBps: number; balanceRaw: string; valueUsd: number; priceUsd: number
  priceSource: string; depth2PctUsd: number; state: string; sessionOnly: boolean
}

export type IndexDetail = Omit<IndexSummary, 'componentsPreview' | 'componentCount' | 'tradingPaused'> & {
  description: string | null; feeRecipient: Address; rebalancer: Address; stockBearing: boolean
  navPerShareUsd: number; navAsOf: string; circulatingSupplyRaw: string
  feeBps: number; holderShareBps: number; fees: { totalBps: number; bankrBps: number; creatorBps: number; holdersBps: number }
  rebalance: { mode: 'off' | 'manual' | 'auto'; rule: string; driftBps: number; pending: unknown }
  plan: unknown
  status: { buysBlocked: string | null; sellsBlocked: string | null; marketOpen: boolean; navStale: boolean }
  components: IndexComponent[]
}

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
  getIndex: (address: string) => call<IndexDetail>(`/indexes/${address}?chain=${CHAIN}`),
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

/** Human text for a quote-create blocker code. */
export function describeBlocker(b: Blocker): string {
  switch (b.code) {
    case 'SEED_BELOW_FLOOR': return `The first buy must be worth at least $${b.floorUsd ?? 100} (it is $${(b.seedUsd ?? 0).toFixed(2)}).`
    default: return b.code.replace(/_/g, ' ').toLowerCase() + (b.symbol ? ` (${b.symbol})` : '')
  }
}
