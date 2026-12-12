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
import { erc20Abi, getAddress, isAddress, parseAbi, type Address, type Hex, type PublicClient, type WalletClient } from 'viem'
import { BANKR, lensAbi } from './bankr.js'
import { restriction } from './geo.js'
import { withGasBuffer } from './funding.js'
import { KEEPER_FEE, RECURRING_ABI, RECURRING_BUY, RECURRING_KEEPER, RECURRING_RELAY, RELAY_ABI, planKey } from './recurring.js'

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
/**
 * Every Bankr index on Base is a minimal clone (EIP-1167) of one implementation, a plain ERC-20 with no receiver hooks
 * (checked 12 Dec for all 17 live indexes). The keeper only runs plans on indexes with exactly this code, so "a buy
 * never runs the owner's code" keeps holding if Bankr ever ships a different implementation (audit, 12 Dec).
 */
export const INDEX_CLONE_CODE = '0x363d3d373d3d3d363d73569e3d9c25cf181be5e3f636ce2bdd17ac13cac65af43d82803e903d91602b57fd5bf3'
const HOOK_ABI = parseAbi(['function buysPaused(address vault) view returns (bool)'])

/** The plan scan's share of the run budget, so buys always get time (audit, 12 Dec). */
export const SCAN_BUDGET_MS = 30_000
/** A registered plan that has bought before is dropped after this many periods in a row without the USDC for a buy. */
export const UNFUNDED_PERIODS_TO_DROP = 2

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

/** Extra reads, REGISTER_WAIT_MS apart, of a plan the server's node hasn't seen yet (about 2 Base blocks each). */
export const REGISTER_READS = 3
export const REGISTER_WAIT_MS = 1_500

/** Below this the cron warns that the keeper needs ETH: about 50 buys at today's Base fees. */
export const KEEPER_LOW_WEI = 2_000_000_000_000_000n

const envAddress = (v: string | undefined, fallback: Address | null): Address | null => {
  const t = v?.trim()
  return t && isAddress(t) ? getAddress(t) : fallback
}
/**
 * The deployed addresses in src/lib/recurring.ts win; RECURRING_ADDRESS / RECURRING_RELAY are read only while those are
 * null (a new deployment being tried on staging), so a Vercel variable can't redirect the keeper or the API (security
 * review, 12 Dec, finding 6).
 */
export const recurringAddress = (env: Record<string, string | undefined>) => RECURRING_BUY ?? envAddress(env.RECURRING_ADDRESS, null)
export const relayAddress = (env: Record<string, string | undefined>) => RECURRING_RELAY ?? envAddress(env.RECURRING_RELAY, null)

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
  /** Waits between reads of a plan the server's node hasn't seen yet (tests pass a no-op). */
  wait?: (ms: number) => Promise<void>
}): Promise<SaveResult> {
  const blocked = restriction(args.country, args.region)
  if (blocked) return { ok: false, status: 403, error: `Recurring buys are not available in ${blocked}.` }
  if (typeof args.id !== 'string' || !/^[1-9][0-9]{0,30}$/.test(args.id)) return { ok: false, status: 400, error: 'Send { plan: "<id>" }.' }
  const id = BigInt(args.id)
  // The app registers a plan right after its wallet saw the save confirmed; the server's Base node can be a block or
  // two behind, so an empty plan is read again for a few seconds before it counts as missing (staging, 12 Dec). A
  // failed read is "try again", never "no such plan".
  const wait = args.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const read = () => args.client.readContract({ address: args.spender, abi: RECURRING_ABI, functionName: 'plans', args: [id] })
    .then((v): PlanView => v, (): undefined => undefined)
  let plan = await read()
  for (let i = 0; i < REGISTER_READS && plan && /^0x0+$/.test(plan.owner); i++) {
    await wait(REGISTER_WAIT_MS)
    plan = await read()
  }
  if (!plan) return { ok: false, status: 503, error: 'Could not read the plan right now. Try again in a minute.' }
  if (/^0x0+$/.test(plan.owner)) return { ok: false, status: 404, error: 'No such plan yet. If you just saved it, try again in a few seconds.' }
  if (plan.cancelled || plan.end <= args.now) return { ok: false, status: 400, error: 'This plan has ended.' }
  if (args.relay && !same(plan.executor, args.relay)) return { ok: false, status: 400, error: 'This plan does not name Inphinity\'s keeper.' }
  // The app always saves plans with KEEPER_FEE; a fee plan only comes from calling the contract directly. It can never
  // fill at a fee-free cost, so it would only use the keeper's simulations every run (security review, 12 Dec).
  if (plan.keeperFee !== KEEPER_FEE) return { ok: false, status: 400, error: 'Only plans set up in the Inphinity app can be turned on.' }
  const code = await args.client.getCode({ address: plan.index }).catch(() => null)
  if (code === null) return { ok: false, status: 503, error: 'Could not check this index right now. Try again in a minute.' }
  if ((code ?? '0x').toLowerCase() !== INDEX_CLONE_CODE) return { ok: false, status: 400, error: 'Recurring buys are for standard Bankr stock indexes only.' }
  const stock = await args.allowedIndex(plan.index).catch(() => null)
  if (stock === null) return { ok: false, status: 503, error: 'Could not check this index right now. Try again in a minute.' }
  if (!stock) return { ok: false, status: 400, error: 'Recurring buys are for stock indexes only.' }
  const balance = await args.client.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [plan.owner] })
  // Spam guard: the owner holds a buy's USDC now, or the plan has already bought (it paid real USDC; the app registers
  // in the background, so its first buy can land before the registration does).
  if (balance < plan.amount && plan.nextWindow === 0) return { ok: false, status: 400, error: 'Add the first buy\'s USDC to your wallet, then try again.' }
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
  plans: number; due: number; sent: { id: string; hash: Hex; account: Address; key: string; periodStart: number }[]
  skipped: { id: string; why: string }[]
  /** Failed simulations and unfunded periods, one per plan and run. */
  attempts: Attempt[]
  /**
   * Registrations to remove: plans that can never buy again (closed or ended), and unfunded ones (never bought and no
   * USDC now, or two periods in a row without USDC). The app shows those as "not turned on" with a button to turn
   * them on again, so spam that moved the same $5 from wallet to wallet doesn't stay (audit, 12 Dec).
   */
  closed: string[]
  /** The scan's share of the time budget ran out; the rest is read next run (from a different start). */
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
  const scanDeadline = clock() + Math.min(SCAN_BUDGET_MS, args.budgetMs ?? RUN_BUDGET_MS)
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
  /** Logs a reason for a plan's period once (not every 15 minutes): unfunded periods and skips that need no simulation. */
  const noteOnce = (a: Attempt) => { if (!args.tries?.has(`${a.key}:${a.periodStart}`)) report.attempts.push(a) }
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
  // Without the database every plan id is a candidate (only those naming the relay are run); the scan starts at a
  // different place each run, so no number of plans, registered or not, keeps any plan from being read.
  const ids = rotate(args.registrations
    ? [...registered].filter((k) => /^plan:[1-9][0-9]*$/.test(k)).map((k) => BigInt(k.slice(5))).filter((id) => id <= BigInt(count))
    : Array.from({ length: count }, (_, i) => BigInt(count - i)), SCAN_CHUNK)
  for (let from = 0; from < ids.length; from += SCAN_CHUNK) {
    if (clock() > scanDeadline) { report.scanStopped = true; break }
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
      // Not made in the app (a keeper fee): never run, and its registration is dropped (security review, 12 Dec).
      if (plan.keeperFee !== KEEPER_FEE) { if (registered.has(key)) report.closed.push(key); return }
      if (args.now < plan.start) return
      const window = Math.floor((args.now - plan.start) / plan.period)
      const periodStart = plan.start + window * plan.period
      const log = { key, account: plan.owner, periodStart }
      const [due, balance, allowance, committed] = [0, 1, 2, 3].map((k) => reads[4 * i + k])
      // A lowered approval stops every plan of the owner at once; close them onchain right away, whether or not this
      // period has bought, so raising the approval later can't bring a revoked plan back (audit, 12 Dec, L-1).
      if (allowance?.status === 'success' && committed?.status === 'success' && (allowance.result as bigint) < (committed.result as bigint)) {
        noteOnce({ ...log, reason: 'UnderApproved' })
        closeFor.set(plan.owner.toLowerCase(), {
          id: `close ${plan.owner}`, functionName: 'closeUnderApproved', args: [plan.owner], log, index: plan.index, capBps: 1_000, periodEnd: 0,
        })
        return
      }
      if (window < plan.nextWindow) return // bought this period
      if (due?.status !== 'success' || due.result !== true) {
        if (balance?.status === 'success' && (balance.result as bigint) < plan.amount) {
          noteOnce({ ...log, reason: 'not enough USDC in the wallet' })
          // Never bought and no USDC now, or two periods in a row without it: stop serving it until the owner turns
          // it on again from the app (spam that recycles one $5 between wallets drops out within a run).
          if (registered.has(key) && (plan.nextWindow === 0 || window - plan.nextWindow >= UNFUNDED_PERIODS_TO_DROP)) report.closed.push(key)
        }
        return
      }
      if (args.paused?.has(plan.owner.toLowerCase())) {
        report.skipped.push({ id: String(id), why: 'paused: a real buy from this wallet burned its gas after its simulation passed' })
        noteOnce({ ...log, reason: 'paused: a buy from this wallet failed in a way that cost gas' }); return
      }
      const skip = notNow(key, periodStart, plan.index, plan.maxCostBps)
      if (skip) {
        report.skipped.push({ id: String(id), why: skip })
        if (!skip.startsWith('failed repeatedly')) noteOnce({ ...log, reason: skip })
        return
      }
      jobs.push({ id: String(id), functionName: 'buyPlan', args: [id, 0n], log, index: plan.index, capBps: plan.maxCostBps, periodEnd: periodStart + plan.period })
    })
  }

  // One check per index, not one failed simulation per plan: Bankr paused buys, prices not fresh, or an index that is
  // not the standard clone (audit, 12 Dec). Every plan on such an index is skipped this run with one reason.
  const indexes = [...new Set(jobs.map((j) => j.index.toLowerCase()))] as Address[]
  const badIndex = new Map<string, string>()
  if (indexes.length) {
    const checks = await client.multicall({
      contracts: indexes.flatMap((index) => [
        { address: BANKR.hook, abi: HOOK_ABI, functionName: 'buysPaused', args: [index] },
        { address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [index] },
      ] as const),
      allowFailure: true,
    }).catch(() => [])
    const codes = await Promise.all(indexes.map((index) => client.getCode({ address: index }).catch(() => undefined)))
    indexes.forEach((index, i) => {
      const paused = checks[2 * i], nav = checks[2 * i + 1]
      if (codes[i] !== undefined && (codes[i] ?? '0x').toLowerCase() !== INDEX_CLONE_CODE) badIndex.set(index, 'this index is not a standard Bankr index')
      else if (paused?.status === 'success' && paused.result === true) badIndex.set(index, 'Bankr has paused buys of this index')
      else if (nav?.status === 'success' && (nav.result as readonly unknown[])[3] === false) badIndex.set(index, 'NavUnavailable: prices not fresh')
    })
  }
  for (let i = jobs.length - 1; i >= 0; i--) {
    const why = badIndex.get(jobs[i].index.toLowerCase())
    if (!why) continue
    report.skipped.push({ id: jobs[i].id, why }); noteOnce({ ...jobs[i].log, reason: why })
    jobs.splice(i, 1)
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
  // Every due plan gets its own simulation, against its own amount and cap. There is deliberately no shortcut that
  // skips other plans on an index after one refusal: a plan built to be refused (a keeper fee, or a much larger
  // amount) could otherwise stall every plan on that index (security review, 12 Dec, finding 2).
  let simulated = 0
  for (const job of queue) {
    if (report.sent.length >= MAX_SENDS_PER_RUN || simulated >= MAX_SIMULATIONS_PER_RUN || clock() > deadline) {
      report.skipped.push({ id: job.id, why: 'run limit; next run' }); continue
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
      if (estimate > MAX_BUY_GAS) {
        report.skipped.push({ id: job.id, why: `gas ${estimate} above the cap` })
        if (job.functionName === 'buyPlan') noteOnce({ ...job.log, reason: 'the buy needs more gas than the keeper allows' })
        continue
      }
      const hash = await wallet.writeContract({ ...(request as object), account: wallet.account!, chain: wallet.chain, dataSuffix, gas: withGasBuffer(estimate) } as never)
      if (job.functionName === 'closeUnderApproved') { report.closedOnchain.push({ owner: job.log.account, hash }); continue }
      report.sent.push({ id: job.id, hash, account: job.log.account, key: job.log.key, periodStart: job.log.periodStart })
    } catch (e) {
      const implied = impliedCostBps(e, job.capBps)
      let reason = why(e)
      if (implied !== null) {
        reason = `price: cost about ${(implied / 100).toFixed(2)}% is above your cap ${(job.capBps / 100).toFixed(2)}%`
      }
      report.skipped.push({ id: job.id, why: reason })
      if (job.functionName !== 'closeUnderApproved') report.attempts.push({ ...job.log, reason })
    }
  }
  return report
}
