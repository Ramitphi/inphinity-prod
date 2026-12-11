/**
 * Server side of recurring buys (contracts/RecurringBuy.sol v2 and contracts/KeeperRelay.sol): registering plans made in
 * the app, and the keeper run that triggers every due buy. Used by api/recurring.ts and api/cron/recurring.ts. No
 * browser-only code.
 *
 * One kind of plan for every wallet (Ramit, 12 Dec): a USDC approval plus `createPlan`. A Coinbase Smart Wallet does
 * exactly what MetaMask does. What the keeper runs (DECISIONS §50, v2):
 * - **Only plans made in the app.** The app registers each plan through POST /api/recurring, which checks the visitor's
 *   location, that the plan names the relay, buys a stock index, and that the wallet holds the first buy. Someone who
 *   goes to the contract directly can still run their own plan; Inphinity's keeper doesn't.
 * - **One cheap chain read before any simulation**: closed, unfunded or under-approved plans are dropped in one
 *   multicall. A buy never runs the owner's own code, so a passing simulation predicts the real buy.
 * - **If the database is down** the keeper still runs, from the chain alone, limited to plans that name our relay.
 *
 * The database holds plan ids and public terms only. The keeper's key only pays gas, through the KeeperRelay (its owner
 * can swap keys). RecurringBuy can only buy what the user set up, for the amount they set, into their own wallet,
 * above a NAV floor.
 */
import { Attribution } from 'ox/erc8021'
import { erc20Abi, getAddress, isAddress, type Address, type Hex, type PublicClient, type WalletClient } from 'viem'
import { BANKR } from './bankr.js'
import { restriction } from './geo.js'
import { withGasBuffer } from './funding.js'
import { RECURRING_ABI, RECURRING_BUY, RECURRING_KEEPER, RECURRING_RELAY, RELAY_ABI, planKey } from './recurring.js'

/** Most registered plans per wallet (the contract allows 5 open plans per wallet). */
export const MAX_PER_ACCOUNT = 5
/** Most registrations in total (the keeper reads them, a few calls each, inside its time budget). */
export const MAX_TOTAL = 20_000
/** After this many failed tries in one period, a buy is tried hourly instead of every 15 minutes. */
export const BACKOFF_AFTER_TRIES = 4
/** Most buys one keeper run sends; the rest wait for the next run. */
export const MAX_SENDS_PER_RUN = 25
/**
 * Most gas one buy may take (estimate before the 35% buffer); a bigger estimate is skipped, so one bad buy costs a
 * bounded amount. Real buys measured on Base, 10 Dec 2026 (100 USDC, every index): 1.0M (CHIP) to 7.1M (LPRX).
 */
export const MAX_BUY_GAS = 12_000_000n
/** RecurringBuy's OPEN_WINDOW: the last part of each period, when anyone may trigger a due buy. */
export const OPEN_WINDOW_S = 2 * 3600
/** Most buys one run simulates (each is an RPC round trip), so spam can't use up the run. */
export const MAX_SIMULATIONS_PER_RUN = 120
/** Stop starting new work after this long: the cron function may run 120 s (vercel.json) and then waits up to 20 s for receipts. */
export const RUN_BUDGET_MS = 80_000
/** Without the database, how many of the newest plans the keeper reads (it can't know which were registered). */
export const FALLBACK_PLAN_SCAN = 2_000

/**
 * A plan registered through the app (`rec_registrations`, key `plan:<id>`). Losing or tampering with a row can at most
 * stop or start the keeper's service for a plan its owner set up; it can't change what any buy does (DECISIONS §50).
 */
export type Registration = { key: string; account: string; index: string; createdAt: string }

export interface RegistrationStore {
  listFor(account: string): Promise<Registration[]>
  /** At most `limit` rows, oldest first. */
  listAll(limit: number): Promise<Registration[]>
  /** Saves one registration under its key, unless the wallet or the whole store is full ('ok' if it was already there). */
  insert(item: Registration, maxPerAccount: number, maxTotal: number): Promise<'ok' | 'account-full' | 'full'>
  remove(keys: string[]): Promise<void>
}

export function memoryRegistrationStore(initial: Registration[] = []): RegistrationStore & { rows: Map<string, Registration> } {
  const rows = new Map(initial.map((i) => [i.key, i]))
  return {
    rows,
    listFor: (account) => Promise.resolve([...rows.values()].filter((i) => same(i.account, account))),
    listAll: (limit) => Promise.resolve([...rows.values()].slice(0, limit)),
    insert: (item, maxPerAccount, maxTotal) => {
      if (rows.has(item.key)) return Promise.resolve('ok' as const)
      if ([...rows.values()].filter((i) => same(i.account, item.account)).length >= maxPerAccount) return Promise.resolve('account-full' as const)
      if (rows.size >= maxTotal) return Promise.resolve('full' as const)
      rows.set(item.key, item)
      return Promise.resolve('ok' as const)
    },
    remove: (keys) => { for (const k of keys) rows.delete(k); return Promise.resolve() },
  }
}

/**
 * The keeper's private key from RECURRING_KEEPER_KEY, accepted with or without `0x` and with stray spaces or quotes.
 * A value that is set but isn't a key is a `problem` (the cron fails loudly instead of quietly running dry).
 */
export function parseKeeperKey(raw: string | undefined): { key: Hex | null; problem: string | null } {
  let k = (raw ?? '').trim().replace(/^["']+|["']+$/g, '').trim()
  if (!k) return { key: null, problem: null }
  if (/^[0-9a-fA-F]{64}$/.test(k)) k = `0x${k}`
  if (!/^0x[0-9a-fA-F]{64}$/.test(k)) return { key: null, problem: 'RECURRING_KEEPER_KEY is set but is not a private key (0x and 64 hex characters)' }
  return { key: k as Hex, problem: null }
}

/** The keeper key's expected address: RECURRING_KEEPER, else VITE_RECURRING_KEEPER, else the constant. */
export function configuredKeeper(env: Record<string, string | undefined>): Address | null {
  for (const v of [env.RECURRING_KEEPER, env.VITE_RECURRING_KEEPER]) if (v && isAddress(v.trim())) return getAddress(v.trim())
  return RECURRING_KEEPER
}

/** Below this the cron warns that the keeper needs ETH: about 50 buys at today's Base fees. */
export const KEEPER_LOW_WEI = 2_000_000_000_000_000n

const envAddress = (v: string | undefined, fallback: Address | null): Address | null => {
  const t = v?.trim()
  return t && isAddress(t) ? getAddress(t) : fallback
}
export const recurringAddress = (env: Record<string, string | undefined>) => envAddress(env.RECURRING_ADDRESS, RECURRING_BUY)
export const relayAddress = (env: Record<string, string | undefined>) => envAddress(env.RECURRING_RELAY, RECURRING_RELAY)

/** Wallets the keeper never pauses (RECURRING_NO_PAUSE, comma-separated): the team's own test wallets (Ramit, 11 Dec). */
export function noPauseList(env: Record<string, string | undefined>): Set<string> {
  return new Set((env.RECURRING_NO_PAUSE ?? '').split(/[\s,]+/).filter((a) => isAddress(a, { strict: false })).map((a) => a.toLowerCase()))
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export type SaveResult = { ok: true } | { ok: false; status: number; error: string }

/** Whether an index may get recurring buys: stock-only indexes (Bankr API), checked when a plan is registered. */
export type IndexCheck = (index: Address) => Promise<boolean>

/** The fields of `plans(id)`. */
export type PlanView = { owner: Address; start: number; end: number; maxCostBps: number; index: Address; period: number; nextWindow: number; cancelled: boolean; amount: bigint; executor: Address; keeperFee: number; remaining: bigint }

/**
 * Removes the wallet's registrations whose plan can never buy again (closed or ended), so a wallet at the limit can
 * still edit: an edit cancels the old plan, then registers the new one (audit, 11 Dec).
 */
async function pruneAccount(store: RegistrationStore, client: PublicClient, spender: Address, account: string, now: number) {
  const rows = await store.listFor(account)
  const views = rows.length ? await client.multicall({
    contracts: rows.map((r) => ({ address: spender, abi: RECURRING_ABI, functionName: 'plans', args: [BigInt(r.key.slice(5))] }) as const), allowFailure: true,
  }) : []
  const dead = rows.filter((_, i) => {
    const v: PlanView | null = views[i]?.status === 'success' ? views[i].result : null
    return !!v && (v.cancelled || v.end <= now)
  }).map((r) => r.key)
  if (dead.length) await store.remove(dead)
}

/**
 * Registers an approval plan the app just created, so the keeper runs it. Checks the location, and onchain that the
 * plan is open, names the relay, buys a stock index, and that the owner holds at least one buy now (empty spam plans
 * cost the spammer real USDC). Anyone may register any plan: it only lets the keeper run what its owner set up; the
 * location check is on whoever registers it, which in the app is the owner.
 */
export async function registerPlan(args: {
  store: RegistrationStore; client: PublicClient; spender: Address; relay: Address | null; id: unknown; allowedIndex: IndexCheck
  country?: string | null; region?: string | null; now: number
}): Promise<SaveResult> {
  const blocked = restriction(args.country, args.region)
  if (blocked) return { ok: false, status: 403, error: `Recurring buys are not available in ${blocked}.` }
  if (typeof args.id !== 'string' || !/^[1-9][0-9]{0,30}$/.test(args.id)) return { ok: false, status: 400, error: 'Send { plan: "<id>" }.' }
  const id = BigInt(args.id)
  const plan: PlanView | null = await args.client.readContract({ address: args.spender, abi: RECURRING_ABI, functionName: 'plans', args: [id] }).catch(() => null)
  if (!plan || /^0x0+$/.test(plan.owner)) return { ok: false, status: 404, error: 'No such plan.' }
  if (plan.cancelled || plan.end <= args.now) return { ok: false, status: 400, error: 'This plan has ended.' }
  if (args.relay && !same(plan.executor, args.relay)) return { ok: false, status: 400, error: 'This plan does not name Inphinity\'s keeper.' }
  if (!(await args.allowedIndex(plan.index).catch(() => false))) return { ok: false, status: 400, error: 'Recurring buys are for stock indexes only.' }
  const balance = await args.client.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [plan.owner] })
  if (balance < plan.amount) return { ok: false, status: 400, error: 'Add the first buy\'s USDC to your wallet, then try again.' }
  const item: Registration = { key: planKey(id), account: plan.owner.toLowerCase(), index: plan.index.toLowerCase(), createdAt: new Date(args.now * 1000).toISOString() }
  let r = await args.store.insert(item, MAX_PER_ACCOUNT, MAX_TOTAL)
  if (r === 'account-full') {
    await pruneAccount(args.store, args.client, args.spender, plan.owner, args.now).catch(() => {})
    r = await args.store.insert(item, MAX_PER_ACCOUNT, MAX_TOTAL)
  }
  if (r === 'account-full') return { ok: false, status: 429, error: `At most ${MAX_PER_ACCOUNT} recurring buys per wallet.` }
  if (r === 'full') return { ok: false, status: 503, error: 'Recurring buys are full for now. Try again later.' }
  return { ok: true }
}

/** One failed try (or an unfunded period) at a period's buy, for the history log (`server/recurring-log.ts`). */
export type Attempt = { key: string; account: Address; periodStart: number; reason: string }

export type RunReport = {
  plans: number; due: number; sent: { id: string; hash: Hex; account: Address }[]
  skipped: { id: string; why: string }[]
  /** Failed simulations and unfunded periods, one per plan and run. */
  attempts: Attempt[]
  /** Registrations whose plan can never buy again (closed or ended): the cron removes them. */
  closed: string[]
  /** The time budget ran out during the plan scan; the rest is read next run (from a different start). */
  scanStopped: boolean
  /** Ran without the database's registrations (fallback: plans naming the relay). */
  fallback: boolean
  /** Owners whose plans the keeper closed because they lowered their USDC approval (closeUnderApproved). */
  closedOnchain: { owner: Address; hash: Hex }[]
}

/** Short, key-free reason from a viem error. */
const why = (e: unknown) => (e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message : String(e)).split('\n')[0].slice(0, 160)

/** A contract revert's name and arguments inside a viem error, if any. */
export function revertOf(e: unknown): { name: string; args: readonly unknown[] } | null {
  for (let x = e as { data?: { errorName?: string; args?: readonly unknown[] }; cause?: unknown } | undefined, i = 0; x && i < 8; x = x.cause as typeof x, i++) {
    if (x.data?.errorName) return { name: x.data.errorName, args: x.data.args ?? [] }
  }
  return null
}

/**
 * The cost a failed buy implies (bps against NAV), from the floor check that refused it: the floor is NAV less the
 * plan's cap, so cost = 1 − received / floor × (1 − cap). Null for any other failure.
 */
export function impliedCostBps(e: unknown, capBps: number): number | null {
  const r = revertOf(e)
  if (!r) return null
  let got: bigint, floor: bigint
  if (r.name === 'TooLittleOut') [got, floor] = r.args as [bigint, bigint]
  else if (r.name === 'V4TooLittleReceived') [floor, got] = r.args as [bigint, bigint]
  else return null
  if (!floor) return null
  return Math.round(10_000 - (Number(got) / Number(floor)) * (10_000 - capBps))
}

/** Plans read per round trip (five calls each). */
const SCAN_CHUNK = 200

/**
 * One keeper run: finds every due plan the app registered, checks each against the chain, simulates the buys that can
 * run and sends the ones that pass from `wallet` through the relay. With `wallet` null it only reports (a dry run;
 * it simulates from `operator` when given). Missed periods are skipped by the contract, never bought twice.
 *
 * Everything counts against one time budget. The scan starts at a different place each run, so no number of
 * registrations can keep a plan from being read. Buys that can never fill (a cost cap below the index fee, or below
 * the cost another plan on the same index just hit) are not simulated; buys that keep failing in a period are tried
 * hourly.
 */
export async function runRecurring(args: {
  client: PublicClient; wallet: WalletClient | null; spender: Address; relay: Address; now: number
  /** Registrations from the database; null when it can't be read (then: the newest plans that name the relay). */
  registrations: Registration[] | null
  /** Whether an index may get recurring buys (stock-only); undefined when unknown (registration checked it). */
  allowedIndex?: (index: Address) => boolean | undefined
  operator?: Address | null; builderCode?: string; budgetMs?: number; clock?: () => number
  /** Wallets the keeper has paused (lowercase): a real buy burned its gas after its simulation passed (server/recurring-log.ts). */
  paused?: ReadonlySet<string>
  /** An index's fee in bps, when known (Bankr's API). */
  feeBps?: (index: Address) => number | undefined
  /** Failed tries so far, by `${historyKey}:${periodStart}` (rec_attempts). */
  tries?: ReadonlyMap<string, number>
}): Promise<RunReport> {
  const { client, wallet, spender, relay } = args
  const clock = args.clock ?? Date.now
  const deadline = clock() + (args.budgetMs ?? RUN_BUDGET_MS)
  const report: RunReport = { plans: 0, due: 0, sent: [], skipped: [], attempts: [], closed: [], scanStopped: false, fallback: args.registrations === null, closedOnchain: [] }
  const keeper = wallet?.account?.address ?? args.operator ?? null
  const dataSuffix = args.builderCode ? Attribution.toDataSuffix({ codes: [args.builderCode] }) : undefined
  type Job = { id: string; functionName: 'buyPlan' | 'closeUnderApproved'; args: readonly unknown[]; log: Omit<Attempt, 'reason'>; index: Address; capBps: number; periodEnd: number }
  const jobs: Job[] = []
  /** Owners whose approval fell below their plans' needs: their plans are closed for good (one call each). */
  const closeFor = new Map<string, Job>()
  const run = Math.floor(args.now / 900)
  const hourly = run % 4 === 0
  const allowed = (index: Address) => args.allowedIndex?.(index) !== false
  /** Why a due buy isn't worth simulating now, or null. */
  const notNow = (key: string, periodStart: number, index: Address, capBps: number): string | null => {
    const fee = args.feeBps?.(index)
    if (fee !== undefined && capBps < fee) return `cost cap ${capBps} bps is below the index fee ${fee} bps: it can never fill`
    if ((args.tries?.get(`${key}:${periodStart}`) ?? 0) >= BACKOFF_AFTER_TRIES && !hourly) return 'failed repeatedly this period: trying hourly'
    return null
  }
  const rotate = <T>(list: T[], step: number) => {
    const offset = list.length ? (run * step) % list.length : 0
    return [...list.slice(offset), ...list.slice(0, offset)]
  }

  // The registered ids (or, without the database, the newest ones), read in chunks with the owner's balance, approval
  // and commitment, so an unfunded or under-approved plan is reported without a simulation.
  const count = Number(await client.readContract({ address: spender, abi: RECURRING_ABI, functionName: 'planCount' }))
  report.plans = count
  const registered = new Set((args.registrations ?? []).map((r) => r.key))
  const ids = rotate(args.registrations
    ? [...registered].filter((k) => /^plan:[1-9][0-9]*$/.test(k)).map((k) => BigInt(k.slice(5))).filter((id) => id <= BigInt(count))
    : Array.from({ length: Math.min(count, FALLBACK_PLAN_SCAN) }, (_, i) => BigInt(count - i)), SCAN_CHUNK)
  for (let from = 0; from < ids.length; from += SCAN_CHUNK) {
    if (clock() > deadline) { report.scanStopped = true; break }
    const chunk = ids.slice(from, from + SCAN_CHUNK)
    const plans = await client.multicall({
      contracts: chunk.map((id) => ({ address: spender, abi: RECURRING_ABI, functionName: 'plans', args: [id] }) as const), allowFailure: true,
    })
    const views = plans.map((r): PlanView | null => (r.status === 'success' ? r.result : null))
    const reads = await client.multicall({
      contracts: chunk.flatMap((id, i) => {
        const owner = views[i]?.owner ?? spender
        return [
          { address: spender, abi: RECURRING_ABI, functionName: 'isDue', args: [id] },
          { address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [owner] },
          { address: BANKR.usdc, abi: erc20Abi, functionName: 'allowance', args: [owner, spender] },
          { address: spender, abi: RECURRING_ABI, functionName: 'committed', args: [owner] },
        ] as const
      }),
      allowFailure: true,
    })
    chunk.forEach((id, i) => {
      const plan = views[i]
      const key = planKey(id)
      if (!plan || /^0x0+$/.test(plan.owner)) return
      if (plan.cancelled || args.now >= plan.end) { if (registered.has(key)) report.closed.push(key); return }
      if (!same(plan.executor, relay) || !allowed(plan.index)) return // not a plan Inphinity's keeper runs
      if (args.now < plan.start) return
      const window = Math.floor((args.now - plan.start) / plan.period)
      if (window < plan.nextWindow) return // bought this period
      const periodStart = plan.start + window * plan.period
      const log = { key, account: plan.owner, periodStart }
      const [due, balance, allowance, committed] = [0, 1, 2, 3].map((k) => reads[4 * i + k])
      if (due?.status !== 'success' || due.result !== true) {
        if (allowance?.status === 'success' && committed?.status === 'success' && (allowance.result as bigint) < (committed.result as bigint)) {
          report.attempts.push({ ...log, reason: 'UnderApproved' })
          closeFor.set(plan.owner.toLowerCase(), {
            id: `close ${plan.owner}`, functionName: 'closeUnderApproved', args: [plan.owner], log, index: plan.index, capBps: 1_000, periodEnd: 0,
          })
        } else if (balance?.status === 'success' && (balance.result as bigint) < plan.amount) {
          report.attempts.push({ ...log, reason: 'not enough USDC in the wallet' })
        }
        return
      }
      if (args.paused?.has(plan.owner.toLowerCase())) {
        report.skipped.push({ id: String(id), why: 'paused: a real buy from this wallet burned its gas after its simulation passed' }); return
      }
      const skip = notNow(key, periodStart, plan.index, plan.maxCostBps)
      if (skip) { report.skipped.push({ id: String(id), why: skip }); return }
      jobs.push({ id: String(id), functionName: 'buyPlan', args: [id, 0n], log, index: plan.index, capBps: plan.maxCostBps, periodEnd: periodStart + plan.period })
    })
  }

  report.due = jobs.length
  jobs.sort((x, y) => (BigInt(x.id) < BigInt(y.id) ? -1 : 1)) // the scan's rotated order shouldn't leak into the queue's
  // Order: closes of under-approved plans (cheap, and they make a revoke final onchain), then buys whose period ends
  // within six hours (in its last two hours anyone may run them, and after it the period is lost), then the rest.
  // Within each group each 15-minute run starts a whole batch further on, so a long queue is walked through in full.
  const urgent = (j: Job) => j.periodEnd - args.now < OPEN_WINDOW_S + 4 * 3600
  const queue = [...closeFor.values(), ...rotate(jobs.filter(urgent), MAX_SIMULATIONS_PER_RUN), ...rotate(jobs.filter((j) => !urgent(j)), MAX_SIMULATIONS_PER_RUN)]
  // Simulate at the real gas price, not 0, so the simulation matches the real send.
  const fees = wallet ? await Promise.resolve().then(() => client.estimateFeesPerGas()).catch(() => undefined) : undefined
  const feeArgs = fees?.maxFeePerGas ? { maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas } : {}
  /** The lowest cost seen this run per index from a refused buy: a plan whose cap is below it is not simulated. */
  const seenCost = new Map<string, number>()
  let simulated = 0
  for (const job of queue) {
    if (report.sent.length >= MAX_SENDS_PER_RUN || simulated >= MAX_SIMULATIONS_PER_RUN || clock() > deadline) {
      report.skipped.push({ id: job.id, why: 'run limit; next run' }); continue
    }
    const cost = seenCost.get(job.index.toLowerCase())
    if (job.functionName === 'buyPlan' && cost !== undefined && job.capBps < cost) {
      const reason = `price: cost about ${(cost / 100).toFixed(2)}% is above your cap ${(job.capBps / 100).toFixed(2)}%`
      report.skipped.push({ id: job.id, why: reason }); report.attempts.push({ ...job.log, reason }); continue
    }
    if (!keeper) { report.skipped.push({ id: job.id, why: 'dry run: would simulate' }); continue }
    simulated++
    try {
      // Free check first: a paused stock, a stale price or a cost above the cap all revert here.
      const { request } = await client.simulateContract({
        account: keeper, address: relay, abi: RELAY_ABI, functionName: job.functionName, args: job.args as never, ...feeArgs,
      })
      if (!wallet) { report.skipped.push({ id: job.id, why: 'dry run: would buy' }); continue }
      // Our own limit, as for every app transaction (DECISIONS §40): the estimate with the Builder Code + 35%. A buy is
      // several calls deep (relay → RecurringBuy → router → pool manager → Bankr's hook → each stock) and each passes on
      // only 63/64 of its gas, so a tight limit can revert deep inside.
      const estimate = await client.estimateContractGas({
        account: keeper, address: relay, abi: RELAY_ABI, functionName: job.functionName, args: job.args as never, dataSuffix, ...feeArgs,
      })
      if (estimate > MAX_BUY_GAS) { report.skipped.push({ id: job.id, why: `gas ${estimate} above the cap` }); continue }
      const hash = await wallet.writeContract({ ...(request as object), account: wallet.account!, chain: wallet.chain, dataSuffix, gas: withGasBuffer(estimate) } as never)
      if (job.functionName === 'closeUnderApproved') { report.closedOnchain.push({ owner: job.log.account, hash }); continue }
      report.sent.push({ id: job.id, hash, account: job.log.account })
    } catch (e) {
      const implied = impliedCostBps(e, job.capBps)
      let reason = why(e)
      if (implied !== null) {
        const k = job.index.toLowerCase()
        seenCost.set(k, Math.min(seenCost.get(k) ?? Infinity, implied))
        reason = `price: cost about ${(implied / 100).toFixed(2)}% is above your cap ${(job.capBps / 100).toFixed(2)}%`
      }
      report.skipped.push({ id: job.id, why: reason })
      if (job.functionName !== 'closeUnderApproved') report.attempts.push({ ...job.log, reason })
    }
  }
  return report
}
