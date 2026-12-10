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
  MAX_PLAN_USDC, MIN_PLAN_USDC, RECURRING_ABI, RECURRING_BUY, SPEND_PERMISSION_ABI, SPEND_PERMISSION_MANAGER,
  decodePlanExtra, frequencyOf, permissionFromJson, permissionKey, planKey, permissionToJson, spendPermissionTypedData, type SpendPermission,
} from './recurring.js'
import type { Store } from './store.js'

export const PERMISSIONS_KEY = 'recurring/permissions.json'
/** Most stored permissions per wallet, and in total (the scheduler reads each one every run). */
export const MAX_PER_ACCOUNT = 5
export const MAX_TOTAL = 2_000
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
type Doc = { items: StoredPermission[] }

export function recurringAddress(env: Record<string, string | undefined>): Address | null {
  const v = env.RECURRING_ADDRESS?.trim()
  if (v && isAddress(v)) return getAddress(v)
  return RECURRING_BUY
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const keyOf = (p: PermissionJson) => `${p.account.toLowerCase()}:${p.salt}:${p.start}`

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
  store: Store; client: PublicClient; spender: Address; body: unknown; country?: string | null; region?: string | null; now: number
}): Promise<SaveResult> {
  const blocked = restriction(args.country, args.region)
  if (blocked) return { ok: false, status: 403, error: `Recurring buys are not available in ${blocked}.` }
  const b = args.body as { permission?: PermissionJson; signature?: Hex } | null
  if (!b?.permission || typeof b.signature !== 'string' || !/^0x[0-9a-fA-F]*$/.test(b.signature) || b.signature.length > 20_000) {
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

  const doc = (await args.store.read<Doc>(PERMISSIONS_KEY)) ?? { items: [] }
  const json = permissionToJson(p)
  const items = doc.items.filter((i) => keyOf(i.permission) !== keyOf(json))
  if (items.filter((i) => same(i.permission.account, p.account)).length >= MAX_PER_ACCOUNT) {
    return { ok: false, status: 429, error: `At most ${MAX_PER_ACCOUNT} recurring buys per wallet.` }
  }
  if (items.length >= MAX_TOTAL) return { ok: false, status: 503, error: 'Recurring buys are full for now. Try again later.' }
  items.push({ permission: json, signature: b.signature, createdAt: new Date(args.now * 1000).toISOString() })
  await args.store.write(PERMISSIONS_KEY, { items } satisfies Doc)
  return { ok: true }
}

export async function listPermissions(store: Store, account: string): Promise<StoredPermission[]> {
  const doc = await store.read<Doc>(PERMISSIONS_KEY)
  return (doc?.items ?? []).filter((i) => same(i.permission.account, account))
}

/** One failed try at a period's buy, for the history log (`server/recurring-log.ts`). */
export type Attempt = { key: string; account: Address; periodStart: number; reason: string }

export type RunReport = {
  plans: number; permissions: number; due: number; sent: { kind: 'plan' | 'permission'; id: string; hash: Hex; account?: Address }[]
  skipped: { kind: 'plan' | 'permission'; id: string; why: string }[]; pruned: number
  /** Simulations that failed (stale price, paused stock, cost above the cap…), one per due buy. */
  attempts: Attempt[]
}

/** Short, key-free reason from a viem error. */
const why = (e: unknown) => (e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message : String(e)).split('\n')[0].slice(0, 160)

/**
 * One scheduler run: finds every due approval plan and spend permission, simulates each buy and sends the ones that
 * pass from `wallet` (the keeper). With `wallet` null it only reports (a dry run). Prunes permissions that ended or
 * were revoked. Missed periods are skipped by the contract and the wallet's manager, never bought twice.
 */
export async function runRecurring(args: {
  client: PublicClient; wallet: WalletClient | null; store: Store | null; spender: Address; now: number; builderCode?: string
  budgetMs?: number; clock?: () => number
  /** Wallets the keeper has paused (lowercase): a real buy failed after its simulation passed (server/recurring-log.ts). */
  paused?: ReadonlySet<string>
}): Promise<RunReport> {
  const { client, wallet, spender } = args
  const clock = args.clock ?? Date.now
  const deadline = clock() + (args.budgetMs ?? RUN_BUDGET_MS)
  const report: RunReport = { plans: 0, permissions: 0, due: 0, sent: [], skipped: [], pruned: 0, attempts: [] }
  const keeper = wallet?.account?.address ?? spender // a dry run simulates from the contract's own address
  const dataSuffix = args.builderCode ? Attribution.toDataSuffix({ codes: [args.builderCode] }) : undefined
  type Job = { kind: 'plan' | 'permission'; id: string; functionName: 'buyPlan' | 'buyWithPermission'; args: readonly unknown[]; log?: Omit<Attempt, 'reason'> }
  const jobs: Job[] = []

  // Approval plans: every id, then isDue for each (multicalls of 500). isDue is false for a plan whose owner's USDC
  // balance or approval can't cover the buy, so empty spam plans never reach a simulation.
  const count = Number(await client.readContract({ address: spender, abi: RECURRING_ABI, functionName: 'planCount' }))
  report.plans = count
  for (let from = 1; from <= count; from += 500) {
    const ids = Array.from({ length: Math.min(500, count - from + 1) }, (_, i) => BigInt(from + i))
    const due = await client.multicall({ contracts: ids.map((id) => ({ address: spender, abi: RECURRING_ABI, functionName: 'isDue', args: [id] }) as const), allowFailure: true })
    const dueIds = ids.filter((_, i) => due[i].status === 'success' && due[i].result)
    // Owner and current period of each due plan, for the history log.
    const info = dueIds.length ? await client.multicall({ contracts: dueIds.map((id) => ({ address: spender, abi: RECURRING_ABI, functionName: 'plans', args: [id] }) as const), allowFailure: true }) : []
    dueIds.forEach((id, i) => {
      const r = info[i]
      let log: Job['log']
      try {
        if (r?.status === 'success') {
          const [owner, start, , , , period] = r.result
          log = { key: planKey(id), account: owner, periodStart: start + Math.floor((args.now - start) / period) * period }
        }
      } catch { /* no history for this one; the buy itself is unaffected */ }
      jobs.push({ kind: 'plan', id: String(id), functionName: 'buyPlan', args: [id, 0n], log })
    })
  }

  // Spend permissions: drop ended or revoked ones, then run those whose current period hasn't been spent.
  if (args.store) {
    const doc = (await args.store.read<Doc>(PERMISSIONS_KEY)) ?? { items: [] }
    report.permissions = doc.items.length
    const perms = doc.items.map((i) => permissionFromJson(i.permission))
    const reads = perms.length ? await client.multicall({
      contracts: perms.flatMap((p) => [
        { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'isRevoked', args: [p] },
        { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'getCurrentPeriod', args: [p] },
        { address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [p.account] },
      ] as const),
      allowFailure: true,
    }) : []
    // Wallets that are still not deployed a week after saving: a real user's first buy deploys the wallet.
    const old = perms.map((_, i) => args.now - Date.parse(doc.items[i].createdAt) / 1000 > UNDEPLOYED_TTL_S)
    const codes = await Promise.all(perms.map((p, i) => (old[i] ? client.getCode({ address: p.account }).catch(() => '0x1') : Promise.resolve('0x1'))))
    const keep: StoredPermission[] = []
    doc.items.forEach((item, i) => {
      const p = perms[i]
      const revoked = reads[3 * i]
      const undeployed = !codes[i] || codes[i] === '0x'
      if (p.end <= args.now || (revoked?.status === 'success' && revoked.result === true) || undeployed) { report.pruned++; return }
      keep.push(item)
      const period = reads[3 * i + 1]
      const balance = reads[3 * i + 2]
      if (p.start > args.now || period?.status !== 'success') return
      if (balance?.status === 'success' && (balance.result as bigint) < p.allowance) return // can't buy: no simulation
      const { spend: spent, start: periodStart } = period.result as { spend: bigint; start: number }
      if (spent < p.allowance && args.paused?.has(p.account.toLowerCase())) {
        report.skipped.push({ kind: 'permission', id: keyOf(item.permission), why: 'paused: a real buy from this wallet failed after its simulation passed' })
      } else if (spent < p.allowance) {
        jobs.push({
          kind: 'permission', id: keyOf(item.permission), functionName: 'buyWithPermission', args: [p, item.signature, 0n],
          log: { key: permissionKey(p), account: p.account, periodStart: Number(periodStart) },
        })
      }
    })
    if (report.pruned > 0) await args.store.write(PERMISSIONS_KEY, { items: keep } satisfies Doc)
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
