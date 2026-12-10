/**
 * Recurring buys of index tokens (contracts/RecurringBuy.sol). No browser-only code here, so scripts and `api/` can
 * import it too.
 *
 * Two ways to fund a plan, picked by wallet:
 * - Coinbase Smart Wallet / Base Account: a **spend permission** (EIP-712, signed once, no transaction). The wallet's
 *   Spend Permission Manager enforces "this much per period, until I revoke". The index and the cost cap travel inside
 *   the signed permission (`extraData`).
 * - Any other wallet: a USDC **approval** to RecurringBuy plus `createPlan`; the contract enforces one buy per period.
 */
import { hashTypedData, encodeAbiParameters, decodeAbiParameters, parseAbi, type Address, type Hex } from 'viem'
import { BANKR } from './bankr.js'

export const SPEND_PERMISSION_MANAGER: Address = '0xf85210B21cC50302F477BA56686d2019dC9b67Ad'

export const FREQUENCIES = {
  daily: { label: 'Daily', seconds: 86_400, perYear: 365 },
  weekly: { label: 'Weekly', seconds: 7 * 86_400, perYear: 52 },
  monthly: { label: 'Monthly', seconds: 30 * 86_400, perYear: 12 },
} as const
export type Frequency = keyof typeof FREQUENCIES

/** Default cost cap: the index fee plus 1.5%, the same rule the Trade panel uses, rounded up to 50 bps. */
export const defaultMaxCostBps = (feeBps: number) => Math.min(1_000, Math.ceil((feeBps + 150) / 50) * 50)
/** The app's limits on one buy. The contract requires at least 5 USDC (`MIN_AMOUNT`, DECISIONS §50). */
export const MIN_PLAN_USDC = 5_000_000n
/** Most open approval plans per wallet; the contract enforces it (`MAX_PLANS_PER_OWNER`). */
export const MAX_PLANS_PER_WALLET = 5
export const MAX_PLAN_USDC = 10_000_000_000n // 10,000 USDC
/** How many buys an approval covers by default before the user tops it up. */
export const APPROVAL_PERIODS: Record<Frequency, number> = { daily: 30, weekly: 12, monthly: 6 }

export type SpendPermission = {
  account: Address; spender: Address; token: Address; allowance: bigint; period: number; start: number; end: number
  salt: bigint; extraData: Hex
}

const PLAN_EXTRA = [{ type: 'address' }, { type: 'uint16' }, { type: 'address' }] as const
const NO_EXECUTOR = '0x0000000000000000000000000000000000000000' as Address

/**
 * A spend permission's `extraData`: the index, the cost cap and the executor (the keeper that gets the first
 * `EXECUTOR_WINDOW` of each period, or zero for anyone), all signed by the wallet. DECISIONS §50.
 */
export const encodePlanExtra = (index: Address, maxCostBps: number, executor: Address | null = null): Hex =>
  encodeAbiParameters(PLAN_EXTRA, [index, maxCostBps, executor ?? NO_EXECUTOR])

export function decodePlanExtra(extra: Hex): { index: Address; maxCostBps: number; executor: Address } {
  const [index, maxCostBps, executor] = decodeAbiParameters(PLAN_EXTRA, extra)
  return { index, maxCostBps, executor }
}

/** EIP-712 typed data the wallet signs for a spend permission (Coinbase's Spend Permission Manager, version 1). */
export const spendPermissionTypedData = (p: SpendPermission, chainId: number) => ({
  domain: { name: 'Spend Permission Manager', version: '1', chainId, verifyingContract: SPEND_PERMISSION_MANAGER },
  types: {
    SpendPermission: [
      { name: 'account', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'token', type: 'address' },
      { name: 'allowance', type: 'uint160' }, { name: 'period', type: 'uint48' }, { name: 'start', type: 'uint48' },
      { name: 'end', type: 'uint48' }, { name: 'salt', type: 'uint256' }, { name: 'extraData', type: 'bytes' },
    ],
  },
  primaryType: 'SpendPermission' as const,
  message: p,
})

/** A new spend permission for a plan. `spender` is the RecurringBuy deployment. */
export function newPermission(args: {
  account: Address; spender: Address; index: Address; amount: bigint; frequency: Frequency; maxCostBps: number
  now: number; years?: number; salt?: bigint; executor?: Address | null
}): SpendPermission {
  const start = Math.floor(args.now)
  return {
    account: args.account, spender: args.spender, token: BANKR.usdc, allowance: args.amount,
    period: FREQUENCIES[args.frequency].seconds, start, end: start + Math.round((args.years ?? 1) * 365 * 86_400),
    salt: args.salt ?? BigInt(start), extraData: encodePlanExtra(args.index, args.maxCostBps, args.executor),
  }
}

/**
 * The key a recurring buy's history is filed under: `plan:<id>` for an approval plan, `perm:<hash>` for a spend
 * permission, where the hash is the Spend Permission Manager's own `getHash` (the EIP-712 digest, checked equal onchain
 * on 10 Dec), which RecurringBought also carries.
 */
export const planKey = (planId: bigint) => `plan:${planId}`
export const permissionKey = (p: SpendPermission) => `perm:${hashTypedData(spendPermissionTypedData(p, 8453)).toLowerCase()}`

/** A failed try's reason (a revert name from the simulation) in plain words, for Portfolio's history. */
export function friendlyReason(raw: string): string {
  const r = raw.toLowerCase()
  if (r.includes('navunavailable') || r.includes('pricestale') || r.includes('stale')) return 'prices not fresh (market closed)'
  if (r.includes('toolittleout')) return 'price above your cost cap'
  if (r.includes('transfer amount exceeds') || r.includes('insufficient') || r.includes('allowance')) return 'not enough USDC or approval'
  if (r.includes('wrappederror') || r.includes('paused')) return 'a token in the basket could not trade'
  if (r.includes('executoronly')) return 'waiting for the keeper'
  return 'the buy could not run'
}

/** What /api/recurring?history=1 returns (server/recurring-log.ts). */
export type RecurringHistory = {
  buys: { key: string; txHash: string; index: string; usdcRaw: string; sharesRaw: string; at: number }[]
  attempts: { key: string; periodStart: number; tries: number; reason: string; at: number }[]
}

export type TimelineEntry =
  | { kind: 'bought'; at: number; usdcRaw: bigint; sharesRaw: bigint; txHash: string; retries: number }
  | { kind: 'retrying'; at: number; tries: number; reason: string }
  | { kind: 'skipped'; at: number; tries: number; reason: string }

/**
 * One plan's history, newest first: each buy (with how many failed tries came before it in its period), the current
 * period while it is still retrying, and past periods that ended with failed tries and no buy (skipped).
 */
export function buildTimeline(key: string, period: number, h: RecurringHistory, now: number): TimelineEntry[] {
  const buys = h.buys.filter((b) => b.key === key)
  const out: TimelineEntry[] = []
  const inPeriod = (at: number, start: number) => at >= start && at < start + period
  for (const a of h.attempts.filter((x) => x.key === key)) {
    if (buys.some((b) => inPeriod(b.at, a.periodStart))) continue // bought in the end: shown on the buy
    out.push(a.periodStart + period > now
      ? { kind: 'retrying', at: a.at, tries: a.tries, reason: friendlyReason(a.reason) }
      : { kind: 'skipped', at: a.periodStart, tries: a.tries, reason: friendlyReason(a.reason) })
  }
  for (const b of buys) {
    const retries = h.attempts.find((a) => a.key === key && inPeriod(b.at, a.periodStart))?.tries ?? 0
    out.push({ kind: 'bought', at: b.at, usdcRaw: BigInt(b.usdcRaw), sharesRaw: BigInt(b.sharesRaw), txHash: b.txHash, retries })
  }
  return out.sort((x, y) => y.at - x.at)
}

export const frequencyOf = (seconds: number): Frequency | null =>
  (Object.keys(FREQUENCIES) as Frequency[]).find((f) => FREQUENCIES[f].seconds === seconds) ?? null

/** JSON-safe form of a permission (bigints as decimal strings), for the plans API. */
export const permissionToJson = (p: SpendPermission) => ({ ...p, allowance: p.allowance.toString(), salt: p.salt.toString() })
export const permissionFromJson = (j: ReturnType<typeof permissionToJson>): SpendPermission =>
  ({ ...j, allowance: BigInt(j.allowance), salt: BigInt(j.salt) })

const PERMISSION = '(address account, address spender, address token, uint160 allowance, uint48 period, uint48 start, uint48 end, uint256 salt, bytes extraData)'

/**
 * The RecurringBuy deployment on Base. Null until Ramit deploys it (contracts/script/DeployRecurringBuy.s.sol); the
 * browser can override it with VITE_RECURRING_ADDRESS and the server with RECURRING_ADDRESS, for staging.
 */
export const RECURRING_BUY: Address | null = null

/**
 * The keeper's address (the wallet of RECURRING_KEEPER_KEY, gas only). New plans name it as their executor, so for the
 * first two hours of each period only it or the owner can trigger the buy (DECISIONS §50). Null = no executor: anyone,
 * any time. The browser can override it with VITE_RECURRING_KEEPER.
 */
export const RECURRING_KEEPER: Address | null = '0xde6e8C99A59d3D1eb031F780E88e38f843939Bb6' // set 10 Dec (Ramit); a plain EOA

export const RECURRING_ABI = parseAbi([
  'function createPlan(address index, uint256 amount, uint32 period, uint40 start, uint40 end, uint16 maxCostBps, address executor) returns (uint256 id)',
  'function cancelPlan(uint256 id)',
  'function isDue(uint256 id) view returns (bool)',
  'function buyPlan(uint256 id, uint256 minShares) returns (uint256 shares)',
  `function buyWithPermission(${PERMISSION} p, bytes signature, uint256 minShares) returns (uint256 shares)`,
  'function navFloor(address index, uint256 usdcIn, uint16 maxCostBps) view returns (uint256)',
  'function planCount() view returns (uint256)',
  'function plans(uint256) view returns (address owner, uint40 start, uint40 end, uint16 maxCostBps, address index, uint32 period, uint32 nextWindow, bool cancelled, uint256 amount, address executor)',
  'event PlanCreated(uint256 indexed id, address indexed owner, address indexed index, uint256 amount, uint32 period, uint40 start, uint40 end, uint16 maxCostBps, address executor)',
  'event PlanCancelled(uint256 indexed id, address indexed owner)',
  'event RecurringBought(address indexed account, address indexed index, uint256 indexed planId, bytes32 permissionHash, uint256 usdcIn, uint256 sharesOut)',
  'error NotIndex()', 'error BadPlan()', 'error NotOwner()', 'error NotDue()', 'error PlanEnded()', 'error NavUnavailable()',
  'error TooLittleOut(uint256 got, uint256 floor)', 'error Reentered()', 'error TooManyPlans()',
  'error NotDelivered(uint256 received, uint256 floor)', 'error UsdcMismatch(uint256 spent, uint256 expected)',
  'error Leftover(uint256 amount)', 'error ExecutorOnly()',
  'function openPlans(address) view returns (uint256)',
  'function EXECUTOR_WINDOW() view returns (uint32)',
])

export const SPEND_PERMISSION_ABI = parseAbi([
  `function revoke(${PERMISSION} p)`,
  `function isValid(${PERMISSION} p) view returns (bool)`,
  `function isRevoked(${PERMISSION} p) view returns (bool)`,
  `function isApproved(${PERMISSION} p) view returns (bool)`,
  `function getCurrentPeriod(${PERMISSION} p) view returns ((uint48 start, uint48 end, uint160 spend))`,
])
