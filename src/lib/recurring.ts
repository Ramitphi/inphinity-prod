/**
 * Recurring buys of index tokens (contracts/RecurringBuy.sol). No browser-only code here, so scripts and `api/` can
 * import it too.
 *
 * Two ways to fund a plan, picked by wallet:
 * - Coinbase Smart Wallet / Base Account: a **spend permission** (EIP-712, signed once, no transaction). The wallet's
 *   Spend Permission Manager enforces "this much per period, until I revoke". The index and the cost cap travel inside
 *   the signed permission (`extraData`).
 * - Any other wallet: a USDC **approval** to RecurringBuy plus `createPlan` for a fixed number of buys; the contract
 *   enforces one buy per period, the number of buys, and that the approval still covers every open plan.
 * Both name the KeeperRelay as executor: only it (or the owner) may trigger a buy, except in the last two hours of each
 * period, and Inphinity's keeper keys behind it can be swapped without touching any plan (DECISIONS §50, v2).
 */
import { hashTypedData, encodeAbiParameters, decodeAbiParameters, parseAbi, type Address, type Hex } from 'viem'
import { BANKR } from './bankr.js'

export const SPEND_PERMISSION_MANAGER: Address = '0xf85210B21cC50302F477BA56686d2019dC9b67Ad'

export const FREQUENCIES = {
  daily: { label: 'Daily', seconds: 86_400, perYear: 365 },
  weekly: { label: 'Weekly', seconds: 7 * 86_400, perYear: 52 },
  monthly: { label: 'Monthly', seconds: 30 * 86_400, perYear: 12 },
} as const
/** A plan's end: exactly `buys` periods after its start, so "a year" is 52 weekly or 12 monthly buys, never 53 or 13. */
export const planEnd = (start: number, period: number, buys: number) => start + period * buys
export type Frequency = keyof typeof FREQUENCIES

/** Default cost cap: the index fee plus 1.5%, the same rule the Trade panel uses, rounded up to 50 bps. */
export const defaultMaxCostBps = (feeBps: number) => Math.min(1_000, Math.ceil((feeBps + 150) / 50) * 50)
/** The app's limits on one buy. The contract requires at least 5 USDC (`MIN_AMOUNT`, DECISIONS §50). */
export const MIN_PLAN_USDC = 5_000_000n
/** Most open approval plans per wallet; the contract enforces it (`MAX_PLANS_PER_OWNER`). */
export const MAX_PLANS_PER_WALLET = 5
export const MAX_PLAN_USDC = 10_000_000_000n // 10,000 USDC
/** How many buys a plan makes by default: about a year. The approval covers exactly these (the plan's budget). */
export const DEFAULT_BUYS: Record<Frequency, number> = { daily: 365, weekly: 52, monthly: 12 }
/** Keeper fee per buy the app writes into new plans, in USDC units (6 decimals). 0 for now (DECISIONS §50, v2). */
export const KEEPER_FEE = 0
/** The contract's limit on that fee: 0.10 USDC. */
export const MAX_KEEPER_FEE = 100_000

export type SpendPermission = {
  account: Address; spender: Address; token: Address; allowance: bigint; period: number; start: number; end: number
  salt: bigint; extraData: Hex
}

const PLAN_EXTRA = [{ type: 'address' }, { type: 'uint16' }, { type: 'address' }, { type: 'uint32' }] as const
const NO_EXECUTOR = '0x0000000000000000000000000000000000000000' as Address

/**
 * A spend permission's `extraData`: the index, the cost cap, the executor (the KeeperRelay, which alone may trigger the
 * buy until the last `OPEN_WINDOW` of each period; zero for anyone) and the keeper fee per buy, all signed by the
 * wallet. DECISIONS §50.
 */
export const encodePlanExtra = (index: Address, maxCostBps: number, executor: Address | null = null, keeperFee = 0): Hex =>
  encodeAbiParameters(PLAN_EXTRA, [index, maxCostBps, executor ?? NO_EXECUTOR, keeperFee])

export function decodePlanExtra(extra: Hex): { index: Address; maxCostBps: number; executor: Address; keeperFee: number } {
  const [index, maxCostBps, executor, keeperFee] = decodeAbiParameters(PLAN_EXTRA, extra)
  return { index, maxCostBps, executor, keeperFee }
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

/**
 * A new spend permission for a plan. `spender` is the RecurringBuy deployment. It ends after exactly `buys` periods
 * (default about a year). `salt` defaults to a random 64-bit number, so two permissions signed in the same second (an
 * edit of an edit) never collide.
 */
export function newPermission(args: {
  account: Address; spender: Address; index: Address; amount: bigint; frequency: Frequency; maxCostBps: number
  now: number; buys?: number; salt?: bigint; executor?: Address | null; keeperFee?: number; start?: number
}): SpendPermission {
  const start = Math.floor(args.start ?? args.now)
  const period = FREQUENCIES[args.frequency].seconds
  return {
    account: args.account, spender: args.spender, token: BANKR.usdc, allowance: args.amount,
    period, start, end: planEnd(start, period, args.buys ?? DEFAULT_BUYS[args.frequency]),
    salt: args.salt ?? randomSalt(), extraData: encodePlanExtra(args.index, args.maxCostBps, args.executor, args.keeperFee ?? KEEPER_FEE),
  }
}

function randomSalt(): bigint {
  const b = new Uint8Array(8)
  globalThis.crypto.getRandomValues(b)
  return b.reduce((n, x) => (n << 8n) | BigInt(x), 0n)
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
  if (r.includes('transfer amount exceeds') || r.includes('insufficient') || r.includes('allowance') || r.includes('not enough usdc')) return 'not enough USDC or approval'
  if (r.includes('wrappederror') || r.includes('paused')) return 'a token in the basket could not trade'
  if (r.includes('executoronly')) return 'waiting for the keeper'
  if (r.includes('underapproved')) return 'the USDC approval was lowered, so the plan stopped'
  const cost = /cost about ([\d.]+)% .*cap ([\d.]+)%/.exec(raw)
  if (cost) return `today's cost (about ${cost[1]}%) is above your ${cost[2]}% cost cap`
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
 * The RecurringBuy (v2) deployment on Base. Null until Ramit deploys it (contracts/script/DeployRecurringBuy.s.sol); the
 * browser can override it with VITE_RECURRING_ADDRESS and the server with RECURRING_ADDRESS, for staging. v1
 * (0x15b790490547247643717a6ACbBeFab8E6F9B3aC, 0 plans) is retired.
 */
export const RECURRING_BUY: Address | null = null

/**
 * The KeeperRelay deployed with it: the executor every new plan names (DECISIONS §50, v2). Its owner adds and removes
 * the keeper keys allowed to trigger buys through it. Null until deployed; VITE_RECURRING_RELAY / RECURRING_RELAY
 * override it for staging.
 */
export const RECURRING_RELAY: Address | null = null

/**
 * The keeper key's address (the wallet of RECURRING_KEEPER_KEY, gas only): the relay's first operator. Plans name the
 * relay, not this key, so the key can be rotated (KeeperRelay.setOperator).
 */
export const RECURRING_KEEPER: Address | null = '0xde6e8C99A59d3D1eb031F780E88e38f843939Bb6' // set 10 Dec (Ramit); a plain EOA

const PLAN = '(address owner, uint40 start, uint40 end, uint16 maxCostBps, address index, uint32 period, uint32 nextWindow, bool cancelled, uint256 amount, address executor, uint32 keeperFee, uint256 remaining)'

const RECURRING_ERRORS = [
  'error NotIndex()', 'error BadPlan()', 'error NotOwner()', 'error NotDue()', 'error PlanEnded()', 'error NavUnavailable()',
  'error TooLittleOut(uint256 got, uint256 floor)', 'error Reentered()', 'error TooManyPlans()',
  'error NotDelivered(uint256 received, uint256 floor)', 'error UsdcMismatch(uint256 spent, uint256 expected)',
  'error Leftover(uint256 amount)', 'error ExecutorOnly()', 'error UnderApproved()', 'error NotApproved()',
  // Uniswap v4's own minimum-out check (the router enforces our floor first): (minimum, received).
  'error V4TooLittleReceived(uint256 minAmountOutReceived, uint256 amountReceived)',
] as const

export const RECURRING_ABI = parseAbi([
  'function createPlan(address index, uint256 amount, uint32 period, uint40 start, uint32 buys, uint16 maxCostBps, address executor, uint32 keeperFee) returns (uint256 id)',
  'function cancelPlan(uint256 id)',
  'function closeUnderApproved(address owner)',
  'function closeEnded(uint256 id)',
  'function isDue(uint256 id) view returns (bool)',
  'function buyPlan(uint256 id, uint256 minShares) returns (uint256 shares)',
  `function buyWithPermission(${PERMISSION} p, bytes signature, uint256 minShares) returns (uint256 shares)`,
  'function navFloor(address index, uint256 usdcIn, uint16 maxCostBps) view returns (uint256)',
  'function planCount() view returns (uint256)',
  `function plans(uint256 id) view returns (${PLAN})`,
  'function plansOf(address owner) view returns (uint256[])',
  'function openPlansOf(address owner) view returns (uint256[])',
  'function openPlans(address owner) view returns (uint256)',
  'function committed(address owner) view returns (uint256)',
  'event PlanCreated(uint256 indexed id, address indexed owner, address indexed index, uint256 amount, uint32 period, uint40 start, uint40 end, uint16 maxCostBps, address executor, uint32 buys, uint32 keeperFee)',
  'event PlanClosed(uint256 indexed id, address indexed owner, uint8 reason)',
  'event RecurringBought(address indexed account, address indexed index, uint256 indexed planId, bytes32 permissionHash, uint256 usdcIn, uint256 sharesOut, uint256 fee)',
  ...RECURRING_ERRORS,
  'function OPEN_WINDOW() view returns (uint32)',
])

/** KeeperRelay: the keeper calls RecurringBuy through it. Carries RecurringBuy's errors, which it passes on. */
export const RELAY_ABI = parseAbi([
  'function buyPlan(uint256 id, uint256 minShares) returns (uint256)',
  `function buyWithPermission(${PERMISSION} p, bytes signature, uint256 minShares) returns (uint256)`,
  'function closeUnderApproved(address planOwner)',
  'function isOperator(address) view returns (bool)',
  'function owner() view returns (address)',
  'function target() view returns (address)',
  'error NotOperator()', 'error NotOwner()',
  ...RECURRING_ERRORS,
])

export const SPEND_PERMISSION_ABI = parseAbi([
  `function revoke(${PERMISSION} p)`,
  `function isValid(${PERMISSION} p) view returns (bool)`,
  `function isRevoked(${PERMISSION} p) view returns (bool)`,
  `function isApproved(${PERMISSION} p) view returns (bool)`,
  `function getCurrentPeriod(${PERMISSION} p) view returns ((uint48 start, uint48 end, uint160 spend))`,
])
