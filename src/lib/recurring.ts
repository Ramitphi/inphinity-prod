/**
 * Recurring buys of index tokens (contracts/RecurringBuy.sol). No browser-only code here, so scripts and `api/` can
 * import it too.
 *
 * One flow for every wallet (MetaMask, Rabby, Coinbase Wallet, a Coinbase Smart Wallet; Ramit, 12 Dec): a USDC
 * **approval** to RecurringBuy plus `createPlan` for a fixed number of buys. The contract enforces one buy per period,
 * the number of buys, and that the approval still covers every open plan. Plans name the KeeperRelay as executor: only
 * it (or the owner) may trigger a buy, except in the last two hours of each period, and Inphinity's keeper keys behind
 * it can be swapped without touching any plan (DECISIONS §50, v2).
 */
import { parseAbi, type Address } from 'viem'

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

/** The key a plan's history and registration are filed under. */
export const planKey = (planId: bigint) => `plan:${planId}`

/** A failed try's reason (a revert name from the simulation) in plain words, for Portfolio's history. */
export function friendlyReason(raw: string): string {
  const r = raw.toLowerCase()
  if (r.includes('navunavailable') || r.includes('pricestale') || r.includes('stale')) return 'prices not fresh (market closed)'
  if (r.includes('toolittleout')) return 'price above your cost cap'
  if (r.includes('transfer amount exceeds') || r.includes('insufficient') || r.includes('allowance') || r.includes('not enough usdc')) return 'not enough USDC or approval'
  if (r.includes('wrappederror') || r.includes('paused')) return 'a token in the basket could not trade'
  if (r.includes('executoronly')) return 'waiting for the keeper'
  if (r.includes('paused buys')) return 'Bankr paused buys of this index'
  if (r.includes('more gas')) return 'the buy needs more gas than the keeper allows'
  if (r.includes('failed onchain')) return 'the buy failed onchain (the price moved, or a token could not trade)'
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

/**
 * The RecurringBuy (v2) deployment on Base (deployed 12 Dec 2026, verified on Sourcify; DECISIONS §50). Set in code
 * so the contract users approve USDC to can only change through a reviewed PR: once set, the VITE_RECURRING_ADDRESS /
 * RECURRING_ADDRESS variables are ignored (security review, 12 Dec, finding 6). v1
 * (0x15b790490547247643717a6ACbBeFab8E6F9B3aC, 0 plans) is retired.
 */
export const RECURRING_BUY: Address | null = '0xBbdE50fB1Dc9D8Cd9A00093270359bFff868fb1b'

/**
 * The KeeperRelay deployed with it (12 Dec 2026): the executor every new plan names (DECISIONS §50, v2). Its owner
 * adds and removes the keeper keys allowed to trigger buys through it. Like RECURRING_BUY, set in code; the
 * VITE_RECURRING_RELAY / RECURRING_RELAY variables are ignored while it is set.
 */
export const RECURRING_RELAY: Address | null = '0xf2EC0e0b1c36d4bb7A77cB9877597A0E1B4EC4E4'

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
  'function createPlan(address index, uint256 amount, uint32 period, uint32 buys, uint16 maxCostBps, address executor, uint32 keeperFee) returns (uint256 id)',
  'function cancelPlan(uint256 id)',
  'function closeUnderApproved(address owner)',
  'function closeEnded(uint256 id)',
  'function isDue(uint256 id) view returns (bool)',
  'function buyPlan(uint256 id, uint256 minShares) returns (uint256 shares)',
  'function navFloor(address index, uint256 usdcIn, uint16 maxCostBps) view returns (uint256)',
  'function planCount() view returns (uint256)',
  `function plans(uint256 id) view returns (${PLAN})`,
  'function plansOf(address owner) view returns (uint256[])',
  'function openPlansOf(address owner) view returns (uint256[])',
  'function openPlans(address owner) view returns (uint256)',
  'function committed(address owner) view returns (uint256)',
  'event PlanCreated(uint256 indexed id, address indexed owner, address indexed index, uint256 amount, uint32 period, uint40 start, uint40 end, uint16 maxCostBps, address executor, uint32 buys, uint32 keeperFee)',
  'event PlanClosed(uint256 indexed id, address indexed owner, uint8 reason)',
  'event RecurringBought(address indexed account, address indexed index, uint256 indexed planId, uint256 usdcIn, uint256 sharesOut, uint256 fee)',
  ...RECURRING_ERRORS,
  'function OPEN_WINDOW() view returns (uint32)',
])

/** KeeperRelay: the keeper calls RecurringBuy through it. Carries RecurringBuy's errors, which it passes on. */
export const RELAY_ABI = parseAbi([
  'function buyPlan(uint256 id, uint256 minShares) returns (uint256)',
  'function closeUnderApproved(address planOwner)',
  'function isOperator(address) view returns (bool)',
  'function owner() view returns (address)',
  'function target() view returns (address)',
  'error NotOperator()', 'error NotOwner()',
  ...RECURRING_ERRORS,
])
