/**
 * Server side of recurring buys (contracts/RecurringBuy.sol): storing Coinbase Smart Wallet spend permissions, and the
 * scheduler run that triggers every due buy. Used by api/recurring.ts and api/cron/recurring.ts. No browser-only code.
 *
 * The scheduler's key only pays gas. RecurringBuy has no owner and lets anyone trigger a due buy; it can only buy what
 * the user set up, for the amount they set, into their own wallet, above a NAV floor. A leaked key can trigger buys
 * that are due anyway, and spend the key's ETH.
 */
import { Attribution } from 'ox/erc8021'
import { decodeAbiParameters, decodeFunctionData, erc20Abi, parseAbi, getAddress, isAddress, type Address, type Hex, type PublicClient, type WalletClient } from 'viem'
import { BANKR } from './bankr.js'
import { restriction } from './geo.js'
import { withGasBuffer } from './funding.js'
import {
  MAX_PLAN_USDC, MIN_PLAN_USDC, RECURRING_ABI, RECURRING_BUY, RECURRING_KEEPER, SPEND_PERMISSION_ABI, SPEND_PERMISSION_MANAGER,
  decodePlanExtra, frequencyOf, permissionFromJson, permissionKey, planKey, permissionToJson, spendPermissionTypedData, type SpendPermission,
} from './recurring.js'

/** Most stored permissions per wallet, and in total (the scheduler reads each one every run). */
export const MAX_PER_ACCOUNT = 5
export const MAX_TOTAL = 5_000
/** Longest signature accepted (hex characters): a Coinbase Smart Wallet passkey signature in an ERC-6492 wrapper fits. */
export const MAX_SIGNATURE_CHARS = 8_000
/** After this many failed tries in one period, a buy is tried hourly instead of every 15 minutes. */
export const BACKOFF_AFTER_TRIES = 4
/** Most buys one scheduler run sends; the rest wait for the next run. */
export const MAX_SENDS_PER_RUN = 25
/**
 * Most gas one buy may take (estimate before the 35% buffer); a bigger estimate is skipped, so one bad buy costs a
 * bounded amount. Real buys measured on Base, 10 Dec 2026 (100 USDC, every index): 1.0M (CHIP) to 7.1M (LPRX).
 */
export const MAX_BUY_GAS = 12_000_000n
/** RecurringBuy's EXECUTOR_WINDOW: the keeper's head start in each period. */
export const EXECUTOR_WINDOW_S = 2 * 3600
/** Most buys one run simulates (each is an RPC round trip), so spam can't use up the run. */
export const MAX_SIMULATIONS_PER_RUN = 120
/** Stop starting new simulations after this long: the cron function may run 120 s (vercel.json) and then waits up to 20 s for receipts. */
export const RUN_BUDGET_MS = 80_000
/** A stored permission whose smart wallet still isn't deployed after this long is dropped (a real first buy deploys it). */
export const UNDEPLOYED_TTL_S = 7 * 86_400
/** ERC-6492 suffix: a signature from a smart wallet that isn't deployed yet. */
const ERC6492_MAGIC = '6492649264926492649264926492649264926492649264926492649264926492'
/**
 * Coinbase Smart Wallet factories (v1.1 and v1), the only ones accepted for a wallet that isn't deployed yet: any other
 * factory lets anyone make unlimited free "wallets" to fill the store (QuillShield review, DECISIONS §50).
 */
export const SMART_WALLET_FACTORIES = ['0xBA5ED110eFDBa3D005bfC882d75358ACBbB85842', '0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a']

/** The factory and factory call an ERC-6492 signature deploys the wallet with, or null if it isn't ERC-6492. */
export function erc6492Parts(signature: Hex): { factory: Address; calldata: Hex } | null {
  if (!signature.toLowerCase().endsWith(ERC6492_MAGIC)) return null
  try {
    const [factory, calldata] = decodeAbiParameters([{ type: 'address' }, { type: 'bytes' }, { type: 'bytes' }], `0x${signature.slice(2, -64)}`)
    return { factory, calldata }
  } catch { return null }
}
export const erc6492Factory = (signature: Hex): Address | null => erc6492Parts(signature)?.factory ?? null

/**
 * A deployed Coinbase Smart Wallet: the factories' ERC-1967 proxy (the same 61 bytes for every wallet), pointing at one
 * of Coinbase's wallet implementations (`implementation()` of the v1.1 and v1 factories, read on Base 10 Dec 2026).
 * Checked because during a buy the Spend Permission Manager runs the wallet's own `execute`: a look-alike contract could
 * pass the keeper's simulation and then fail for real, so the keeper pays gas for nothing (QuillShield re-run, H-1).
 * The keeper re-checks before each buy, since a wallet's owner can upgrade it.
 */
export const SMART_WALLET_PROXY_CODE = '0x363d3d373d3d363d7f360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc545af43d6000803e6038573d6000fd5b3d6000f3'
export const SMART_WALLET_IMPLEMENTATIONS = ['0x00000110dCdEdC9581cb5eCB8467282f2926534d', '0x000100abaad02f1cfC8Bbe32bD5a564817339E72']
const IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc'
const FACTORY_ABI = parseAbi([
  'function createAccount(bytes[] owners, uint256 nonce) payable returns (address)',
  'function getAddress(bytes[] owners, uint256 nonce) view returns (address)',
])

/** Why `account` is not a Coinbase Smart Wallet (deployed: by its code; not yet: by the ERC-6492 signature), or null. */
export async function smartWalletProblem(client: PublicClient, account: Address, signature: Hex | null): Promise<string | null> {
  const code = await client.getCode({ address: account })
  if (code && code !== '0x') {
    if (code.toLowerCase() !== SMART_WALLET_PROXY_CODE) return 'not a Coinbase Smart Wallet'
    const slot = await client.getStorageAt({ address: account, slot: IMPLEMENTATION_SLOT })
    const impl = `0x${(slot ?? '0x').slice(-40)}`
    return SMART_WALLET_IMPLEMENTATIONS.some((x) => same(x, impl)) ? null : 'an unknown Coinbase Smart Wallet version'
  }
  // Not deployed: the signature must deploy it through Coinbase's factory, and that call must give this address.
  const parts = signature ? erc6492Parts(signature) : null
  if (!parts || !SMART_WALLET_FACTORIES.some((f) => same(f, parts.factory))) return 'not a Coinbase Smart Wallet'
  try {
    const call = decodeFunctionData({ abi: FACTORY_ABI, data: parts.calldata })
    if (call.functionName !== 'createAccount') return 'not a Coinbase Smart Wallet'
    const [owners, nonce] = call.args
    const predicted = await client.readContract({ address: parts.factory, abi: FACTORY_ABI, functionName: 'getAddress', args: [owners, nonce] })
    return same(predicted, account) ? null : 'the wallet does not match its signature'
  } catch {
    return 'not a Coinbase Smart Wallet'
  }
}

export type PermissionJson = ReturnType<typeof permissionToJson>
export type StoredPermission = { permission: PermissionJson; signature: Hex; createdAt: string }

/**
 * Where signed spend permissions are kept: Postgres in production (`server/recurring-permissions.ts`, one row per
 * permission, atomic inserts and deletes), memory in tests. Nothing in it can move money: a buy needs the user's own
 * signature, which Coinbase's Spend Permission Manager checks onchain, and the keeper re-checks every row against the
 * chain before using it. So a tampered or injected row can at most be skipped (DECISIONS §50).
 */
export interface PermissionStore {
  listFor(account: string): Promise<StoredPermission[]>
  /** At most `limit` rows, oldest first. */
  listAll(limit: number): Promise<StoredPermission[]>
  /** Saves one permission under its key, unless the wallet or the whole store is full ('ok' if it was already there). */
  insert(item: StoredPermission, maxPerAccount: number, maxTotal: number): Promise<'ok' | 'account-full' | 'full'>
  remove(keys: string[]): Promise<void>
}

export function memoryPermissionStore(initial: StoredPermission[] = []): PermissionStore & { rows: Map<string, StoredPermission> } {
  const rows = new Map(initial.map((i) => [keyOf(i.permission), i]))
  return {
    rows,
    listFor: (account) => Promise.resolve([...rows.values()].filter((i) => same(i.permission.account, account))),
    listAll: (limit) => Promise.resolve([...rows.values()].slice(0, limit)),
    insert: (item, maxPerAccount, maxTotal) => {
      const key = keyOf(item.permission)
      if (rows.has(key)) return Promise.resolve('ok' as const)
      if ([...rows.values()].filter((i) => same(i.permission.account, item.permission.account)).length >= maxPerAccount) return Promise.resolve('account-full' as const)
      if (rows.size >= maxTotal) return Promise.resolve('full' as const)
      rows.set(key, item)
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

/** The keeper address new plans name as executor: RECURRING_KEEPER, else VITE_RECURRING_KEEPER, else the constant. */
export function configuredKeeper(env: Record<string, string | undefined>): Address | null {
  for (const v of [env.RECURRING_KEEPER, env.VITE_RECURRING_KEEPER]) if (v && isAddress(v.trim())) return getAddress(v.trim())
  return RECURRING_KEEPER
}

/** Below this the cron warns that the keeper needs ETH: about 50 buys at today's Base fees. */
export const KEEPER_LOW_WEI = 2_000_000_000_000_000n

export function recurringAddress(env: Record<string, string | undefined>): Address | null {
  const v = env.RECURRING_ADDRESS?.trim()
  if (v && isAddress(v)) return getAddress(v)
  return RECURRING_BUY
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const keyOf = (p: PermissionJson) => `${p.account.toLowerCase()}:${p.salt}:${p.start}`

/** Why a permission can't be a plan, or null. Mirrors the contract's checks plus the app's limits. */
export function checkPermission(p: SpendPermission, spender: Address, now: number): string | null {
  if (!isAddress(p.account) || !isAddress(p.spender) || !isAddress(p.token)) return 'bad address'
  if (!same(p.spender, spender)) return 'the permission is for another spender'
  if (!same(p.token, BANKR.usdc)) return 'the permission must be in USDC'
  if (p.allowance < MIN_PLAN_USDC || p.allowance > MAX_PLAN_USDC) return 'each buy must be between 5 and 10,000 USDC'
  if (!frequencyOf(p.period)) return 'the period must be daily, weekly or monthly'
  if (p.end <= now || p.end <= p.start || p.start > now + 31 * 86_400) return 'bad start or end'
  let extra
  try { extra = decodePlanExtra(p.extraData) } catch { return 'bad extraData' }
  if (!isAddress(extra.index)) return 'bad index'
  if (extra.maxCostBps > 1_000) return 'the cost cap is above 10%'
  return null
}

export type SaveResult = { ok: true } | { ok: false; status: number; error: string }

/**
 * Stores a signed spend permission so the scheduler can run it. Checks the location (from Vercel's geo headers), the
 * terms, that the account is a smart wallet (deployed, or an ERC-6492 signature for one that isn't yet) and the
 * signature itself (ERC-1271 / ERC-6492 through viem).
 */
export async function savePermission(args: {
  store: PermissionStore; client: PublicClient; spender: Address; body: unknown; country?: string | null; region?: string | null; now: number
}): Promise<SaveResult> {
  const blocked = restriction(args.country, args.region)
  if (blocked) return { ok: false, status: 403, error: `Recurring buys are not available in ${blocked}.` }
  const b = args.body as { permission?: PermissionJson; signature?: Hex } | null
  if (!b?.permission || typeof b.signature !== 'string' || !/^0x[0-9a-fA-F]*$/.test(b.signature) || b.signature.length > MAX_SIGNATURE_CHARS) {
    return { ok: false, status: 400, error: 'Send { permission, signature }.' }
  }
  let p: SpendPermission
  try { p = permissionFromJson(b.permission) } catch { return { ok: false, status: 400, error: 'Bad permission.' } }
  const bad = checkPermission(p, args.spender, args.now)
  if (bad) return { ok: false, status: 400, error: `Bad permission: ${bad}.` }

  if (await smartWalletProblem(args.client, p.account, b.signature)) {
    return { ok: false, status: 400, error: 'Spend permissions need a Coinbase Smart Wallet; other wallets use an approval plan.' }
  }
  // The wallet must hold the first buy now: an empty wallet can't buy, and free empty wallets would fill the store.
  const balance = await args.client.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [p.account] })
  if (balance < p.allowance) return { ok: false, status: 400, error: 'Add the first buy\'s USDC to your wallet, then try again.' }
  const valid = await args.client.verifyTypedData({ address: p.account, ...spendPermissionTypedData(p, 8453), signature: b.signature })
    .catch(() => false)
  if (!valid) return { ok: false, status: 400, error: 'The signature does not match this permission.' }

  const r = await args.store.insert(
    { permission: permissionToJson(p), signature: b.signature, createdAt: new Date(args.now * 1000).toISOString() }, MAX_PER_ACCOUNT, MAX_TOTAL,
  )
  if (r === 'account-full') return { ok: false, status: 429, error: `At most ${MAX_PER_ACCOUNT} recurring buys per wallet.` }
  if (r === 'full') return { ok: false, status: 503, error: 'Recurring buys are full for now. Try again later.' }
  return { ok: true }
}

export const listPermissions = (store: PermissionStore, account: string) => store.listFor(account)

/** One failed try at a period's buy, for the history log (`server/recurring-log.ts`). */
export type Attempt = { key: string; account: Address; periodStart: number; reason: string }

export type RunReport = {
  plans: number; permissions: number; due: number; sent: { kind: 'plan' | 'permission'; id: string; hash: Hex; account?: Address }[]
  skipped: { kind: 'plan' | 'permission'; id: string; why: string }[]; pruned: number
  /** Simulations that failed (stale price, paused stock, cost above the cap…), one per due buy. */
  attempts: Attempt[]
  /** Each plan read this run and whether it is still active (not cancelled, not ended), for server/recurring-plans.ts. */
  planStates: { id: bigint; active: boolean }[]
  /** The time budget ran out during the plan scan; the rest is read next run. */
  scanStopped: boolean
}

/** Short, key-free reason from a viem error. */
const why = (e: unknown) => (e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message : String(e)).split('\n')[0].slice(0, 160)

/** Plans read per round trip (two calls each: `plans` and `isDue`). */
const SCAN_CHUNK = 250

/**
 * One scheduler run: finds every due approval plan and spend permission, simulates each buy and sends the ones that
 * pass from `wallet` (the keeper). With `wallet` null it only reports (a dry run). Missed periods are skipped by the
 * contract and the wallet's manager, never bought twice.
 *
 * Everything counts against one time budget, the plan scan included, so no amount of spam plans can stop a run before
 * it buys. Buys that can never fill (a cost cap below the index fee) are not simulated; buys that keep failing in a
 * period are tried hourly. Stored permissions are re-checked against the chain before use, so a tampered or injected
 * row is skipped, never acted on (DECISIONS §50).
 */
export async function runRecurring(args: {
  client: PublicClient; wallet: WalletClient | null; permissions: PermissionStore | null; spender: Address; now: number
  builderCode?: string; budgetMs?: number; clock?: () => number
  /** Wallets the keeper has paused (lowercase): a real buy failed after its simulation passed (server/recurring-log.ts). */
  paused?: ReadonlySet<string>
  /** Which plan ids to read, given `planCount` (server/recurring-plans.ts keeps the active ones); all ids when absent. */
  planIds?: (count: number) => bigint[]
  /** An index's fee in bps, when known (Bankr's API). */
  feeBps?: (index: Address) => number | undefined
  /** Failed tries so far, by `${historyKey}:${periodStart}` (rec_attempts). */
  tries?: ReadonlyMap<string, number>
}): Promise<RunReport> {
  const { client, wallet, spender } = args
  const clock = args.clock ?? Date.now
  const deadline = clock() + (args.budgetMs ?? RUN_BUDGET_MS)
  const report: RunReport = { plans: 0, permissions: 0, due: 0, sent: [], skipped: [], pruned: 0, attempts: [], planStates: [], scanStopped: false }
  const keeper = wallet?.account?.address ?? spender // a dry run simulates from the contract's own address
  const dataSuffix = args.builderCode ? Attribution.toDataSuffix({ codes: [args.builderCode] }) : undefined
  type Job = { kind: 'plan' | 'permission'; id: string; functionName: 'buyPlan' | 'buyWithPermission'; args: readonly unknown[]; log?: Omit<Attempt, 'reason'> }
  const jobs: Job[] = []
  const hourly = Math.floor(args.now / 900) % 4 === 0
  /** Why a due buy isn't worth simulating now, or null. */
  const notNow = (key: string, periodStart: number, index: Address, capBps: number): string | null => {
    const fee = args.feeBps?.(index)
    if (fee !== undefined && capBps < fee) return `cost cap ${capBps} bps is below the index fee ${fee} bps: it can never fill`
    if ((args.tries?.get(`${key}:${periodStart}`) ?? 0) >= BACKOFF_AFTER_TRIES && !hourly) return 'failed repeatedly this period: trying hourly'
    return null
  }

  // Approval plans: read each candidate's terms and isDue together, in chunks, inside the time budget. isDue is false
  // for a plan whose owner's USDC balance or approval can't cover the buy, so empty spam plans never reach a simulation.
  const count = Number(await client.readContract({ address: spender, abi: RECURRING_ABI, functionName: 'planCount' }))
  report.plans = count
  const ids = args.planIds ? args.planIds(count) : Array.from({ length: count }, (_, i) => BigInt(i + 1))
  for (let from = 0; from < ids.length; from += SCAN_CHUNK) {
    if (clock() > deadline) { report.scanStopped = true; break }
    const chunk = ids.slice(from, from + SCAN_CHUNK)
    const reads = await client.multicall({
      contracts: chunk.flatMap((id) => [
        { address: spender, abi: RECURRING_ABI, functionName: 'plans', args: [id] },
        { address: spender, abi: RECURRING_ABI, functionName: 'isDue', args: [id] },
      ] as const),
      allowFailure: true,
    })
    chunk.forEach((id, i) => {
      const plan = reads[2 * i], due = reads[2 * i + 1]
      if (plan?.status !== 'success') return
      let terms
      try {
        const [owner, start, end, maxCostBps, index, period, , cancelled] = plan.result as unknown as readonly [Address, number, number, number, Address, number, number, boolean]
        terms = { owner, start, end, maxCostBps, index, period, cancelled }
      } catch { return }
      if (/^0x0+$/.test(terms.owner)) return
      const active = !terms.cancelled && args.now < terms.end
      report.planStates.push({ id, active })
      if (!active || due?.status !== 'success' || due.result !== true) return
      const periodStart = terms.start + Math.floor((args.now - terms.start) / terms.period) * terms.period
      const log = { key: planKey(id), account: terms.owner, periodStart }
      const skip = notNow(log.key, periodStart, terms.index, terms.maxCostBps)
      if (skip) { report.skipped.push({ kind: 'plan', id: String(id), why: skip }); return }
      jobs.push({ kind: 'plan', id: String(id), functionName: 'buyPlan', args: [id, 0n], log })
    })
  }

  // Spend permissions: re-check each stored row against the chain (its own terms, the manager's view and, while not
  // yet approved onchain, its signature), drop ended, revoked and long-undeployed ones, run those not spent this period.
  if (args.permissions) {
    const items = await args.permissions.listAll(MAX_TOTAL)
    report.permissions = items.length
    const prune: string[] = []
    const perms: { item: StoredPermission; p: SpendPermission }[] = []
    for (const item of items) {
      try {
        const p = permissionFromJson(item.permission)
        if (checkPermission(p, spender, Math.min(args.now, p.end - 1)) || typeof item.signature !== 'string') { prune.push(keyOf(item.permission)); continue }
        perms.push({ item, p })
      } catch { report.skipped.push({ kind: 'permission', id: 'unreadable row', why: 'unreadable stored permission' }) }
    }
    const reads = perms.length ? await client.multicall({
      contracts: perms.flatMap(({ p }) => [
        { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'isRevoked', args: [p] },
        { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'getCurrentPeriod', args: [p] },
        { address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [p.account] },
        { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'isApproved', args: [p] },
      ] as const),
      allowFailure: true,
    }) : []
    // Wallets that are still not deployed a week after saving: a real user's first buy deploys the wallet.
    const codes = await Promise.all(perms.map(({ item, p }) => (args.now - Date.parse(item.createdAt) / 1000 > UNDEPLOYED_TTL_S
      ? client.getCode({ address: p.account }).catch(() => '0x1') : Promise.resolve('0x1'))))
    for (const [i, { item, p }] of perms.entries()) {
      const key = keyOf(item.permission)
      const revoked = reads[4 * i], period = reads[4 * i + 1], balance = reads[4 * i + 2], approved = reads[4 * i + 3]
      if (p.end <= args.now || (revoked?.status === 'success' && revoked.result === true) || !codes[i] || codes[i] === '0x') { prune.push(key); continue }
      if (p.start > args.now || period?.status !== 'success') continue
      if (balance?.status === 'success' && (balance.result as bigint) < p.allowance) continue // can't buy: no simulation
      const { spend: spent, start: periodStart } = period.result as { spend: bigint; start: number }
      if (spent >= p.allowance) continue
      if (args.paused?.has(p.account.toLowerCase())) {
        report.skipped.push({ kind: 'permission', id: key, why: 'paused: a real buy from this wallet failed after its simulation passed' }); continue
      }
      // Not approved onchain yet: the stored signature is what approves it, so check it here rather than trust the row.
      if (!(approved?.status === 'success' && approved.result === true)) {
        const ok = await client.verifyTypedData({ address: p.account, ...spendPermissionTypedData(p, 8453), signature: item.signature }).catch(() => false)
        if (!ok) { prune.push(key); report.skipped.push({ kind: 'permission', id: key, why: 'stored signature does not match' }); continue }
      }
      const extra = decodePlanExtra(p.extraData)
      const log = { key: permissionKey(p), account: p.account, periodStart: Number(periodStart) }
      const skip = notNow(log.key, log.periodStart, extra.index, extra.maxCostBps)
      if (skip) { report.skipped.push({ kind: 'permission', id: key, why: skip }); continue }
      jobs.push({ kind: 'permission', id: key, functionName: 'buyWithPermission', args: [p, item.signature, 0n], log })
    }
    report.pruned = prune.length
    if (prune.length) await args.permissions.remove(prune) // deletes only these rows; concurrent saves are untouched
  }

  report.due = jobs.length
  // Order: plans still inside their executor window first (after it, anyone may trigger them, so they matter most
  // now), then the rest. Within each group, each 15-minute run starts where the last run's batch ended, so a long
  // queue (or spam that is due but never fills) is walked through in full instead of one job per run.
  const inWindow = (j: Job) => !!j.log && args.now - j.log.periodStart < EXECUTOR_WINDOW_S
  const rotate = (list: Job[]) => {
    const offset = list.length ? (Math.floor(args.now / 900) * MAX_SIMULATIONS_PER_RUN) % list.length : 0
    return [...list.slice(offset), ...list.slice(0, offset)]
  }
  const queue = [...rotate(jobs.filter(inWindow)), ...rotate(jobs.filter((j) => !inWindow(j)))]
  // Simulate at the real gas price, not 0, so a wallet can't tell the simulation from the real send that way.
  const fees = wallet ? await Promise.resolve().then(() => client.estimateFeesPerGas()).catch(() => undefined) : undefined
  const feeArgs = fees?.maxFeePerGas ? { maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas } : {}
  let simulated = 0
  for (const job of queue) {
    if (report.sent.length >= MAX_SENDS_PER_RUN || simulated >= MAX_SIMULATIONS_PER_RUN || clock() > deadline) {
      report.skipped.push({ kind: job.kind, id: job.id, why: 'run limit; next run' }); continue
    }
    simulated++
    try {
      // Free check first: a paused stock, a stale price, a missing approval or a cost above the cap all revert here.
      if (job.kind === 'permission') {
        // A spend-permission buy runs the wallet's own code: check it is still a Coinbase Smart Wallet (owners can upgrade).
        const [p, signature] = job.args as [SpendPermission, Hex]
        const problem = await smartWalletProblem(client, p.account, signature)
        if (problem) { report.skipped.push({ kind: job.kind, id: job.id, why: problem }); continue }
      }
      const { request } = await client.simulateContract({
        account: keeper, address: spender, abi: RECURRING_ABI, functionName: job.functionName, args: job.args as never, ...feeArgs,
      })
      if (!wallet) { report.skipped.push({ kind: job.kind, id: job.id, why: 'dry run: would buy' }); continue }
      // Our own limit, as for every app transaction (DECISIONS §40): the estimate with the Builder Code + 35%. A buy is
      // several calls deep (RecurringBuy → router → pool manager → Bankr's hook → each stock) and each passes on only
      // 63/64 of its gas, so a tight limit can revert deep inside.
      const estimate = await client.estimateContractGas({
        account: keeper, address: spender, abi: RECURRING_ABI, functionName: job.functionName, args: job.args as never, dataSuffix, ...feeArgs,
      })
      if (estimate > MAX_BUY_GAS) { report.skipped.push({ kind: job.kind, id: job.id, why: `gas ${estimate} above the cap` }); continue }
      const hash = await wallet.writeContract({ ...(request as object), account: wallet.account!, chain: wallet.chain, dataSuffix, gas: withGasBuffer(estimate) } as never)
      report.sent.push({ kind: job.kind, id: job.id, hash, account: job.log?.account ?? (job.kind === 'permission' ? (job.args[0] as SpendPermission).account : undefined) })
    } catch (e) {
      report.skipped.push({ kind: job.kind, id: job.id, why: why(e) })
      if (job.log) report.attempts.push({ ...job.log, reason: why(e) })
    }
  }
  return report
}
