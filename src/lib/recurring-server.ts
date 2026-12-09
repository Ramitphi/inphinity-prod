/**
 * Server side of recurring buys (contracts/RecurringBuy.sol): storing Coinbase Smart Wallet spend permissions, and the
 * scheduler run that triggers every due buy. Used by api/recurring.ts and api/cron/recurring.ts. No browser-only code.
 *
 * The scheduler's key only pays gas. RecurringBuy has no owner and lets anyone trigger a due buy; it can only buy what
 * the user set up, for the amount they set, into their own wallet, above a NAV floor. A leaked key can trigger buys
 * that are due anyway, and spend the key's ETH.
 */
import { Attribution } from 'ox/erc8021'
import { getAddress, isAddress, type Address, type Hex, type PublicClient, type WalletClient } from 'viem'
import { BANKR } from './bankr.js'
import { restriction } from './geo.js'
import { withGasBuffer } from './funding.js'
import {
  MAX_PLAN_USDC, MIN_PLAN_USDC, RECURRING_ABI, RECURRING_BUY, SPEND_PERMISSION_ABI, SPEND_PERMISSION_MANAGER,
  decodePlanExtra, frequencyOf, permissionFromJson, permissionToJson, spendPermissionTypedData, type SpendPermission,
} from './recurring.js'
import type { Store } from './store.js'

export const PERMISSIONS_KEY = 'recurring/permissions.json'
/** Most stored permissions per wallet, and in total (the scheduler reads each one every run). */
export const MAX_PER_ACCOUNT = 10
export const MAX_TOTAL = 2_000
/** Most buys one scheduler run sends; the rest wait for the next run. */
export const MAX_SENDS_PER_RUN = 25
/** ERC-6492 suffix: a signature from a smart wallet that isn't deployed yet. */
const ERC6492_MAGIC = '6492649264926492649264926492649264926492649264926492649264926492'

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
  if (p.allowance < MIN_PLAN_USDC || p.allowance > MAX_PLAN_USDC) return 'each buy must be between 1 and 10,000 USDC'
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

  const code = await args.client.getCode({ address: p.account })
  if ((!code || code === '0x') && !b.signature.toLowerCase().endsWith(ERC6492_MAGIC)) {
    return { ok: false, status: 400, error: 'Spend permissions need a Coinbase Smart Wallet; other wallets use an approval plan.' }
  }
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

export type RunReport = {
  plans: number; permissions: number; due: number; sent: { kind: 'plan' | 'permission'; id: string; hash: Hex }[]
  skipped: { kind: 'plan' | 'permission'; id: string; why: string }[]; pruned: number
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
}): Promise<RunReport> {
  const { client, wallet, spender } = args
  const report: RunReport = { plans: 0, permissions: 0, due: 0, sent: [], skipped: [], pruned: 0 }
  const keeper = wallet?.account?.address ?? spender // a dry run simulates from the contract's own address
  const dataSuffix = args.builderCode ? Attribution.toDataSuffix({ codes: [args.builderCode] }) : undefined
  type Job = { kind: 'plan' | 'permission'; id: string; functionName: 'buyPlan' | 'buyWithPermission'; args: readonly unknown[] }
  const jobs: Job[] = []

  // Approval plans: every id, then isDue for each (one multicall).
  const count = Number(await client.readContract({ address: spender, abi: RECURRING_ABI, functionName: 'planCount' }))
  report.plans = count
  if (count > 0) {
    const ids = Array.from({ length: count }, (_, i) => BigInt(i + 1))
    const due = await client.multicall({ contracts: ids.map((id) => ({ address: spender, abi: RECURRING_ABI, functionName: 'isDue', args: [id] }) as const), allowFailure: true })
    ids.forEach((id, i) => { if (due[i].status === 'success' && due[i].result) jobs.push({ kind: 'plan', id: String(id), functionName: 'buyPlan', args: [id, 0n] }) })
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
      ] as const),
      allowFailure: true,
    }) : []
    const keep: StoredPermission[] = []
    doc.items.forEach((item, i) => {
      const p = perms[i]
      const revoked = reads[2 * i]
      if (p.end <= args.now || (revoked?.status === 'success' && revoked.result === true)) { report.pruned++; return }
      keep.push(item)
      const period = reads[2 * i + 1]
      if (p.start > args.now || period?.status !== 'success') return
      const spent = (period.result as { spend: bigint }).spend
      if (spent < p.allowance) jobs.push({ kind: 'permission', id: keyOf(item.permission), functionName: 'buyWithPermission', args: [p, item.signature, 0n] })
    })
    if (report.pruned > 0) await args.store.write(PERMISSIONS_KEY, { items: keep } satisfies Doc)
  }

  report.due = jobs.length
  for (const job of jobs) {
    if (report.sent.length >= MAX_SENDS_PER_RUN) { report.skipped.push({ kind: job.kind, id: job.id, why: 'run limit; next run' }); continue }
    try {
      // Free check first: a paused stock, a stale price, a missing approval or a cost above the cap all revert here.
      const { request } = await client.simulateContract({
        account: keeper, address: spender, abi: RECURRING_ABI, functionName: job.functionName, args: job.args as never,
      })
      if (!wallet) { report.skipped.push({ kind: job.kind, id: job.id, why: 'dry run: would buy' }); continue }
      // Our own limit, as for every app transaction (DECISIONS §40): the estimate with the Builder Code + 35%. A buy is
      // several calls deep (RecurringBuy → router → pool manager → Bankr's hook → each stock) and each passes on only
      // 63/64 of its gas, so a tight limit can revert deep inside.
      const estimate = await client.estimateContractGas({
        account: keeper, address: spender, abi: RECURRING_ABI, functionName: job.functionName, args: job.args as never, dataSuffix,
      })
      const hash = await wallet.writeContract({ ...(request as object), account: wallet.account!, chain: wallet.chain, dataSuffix, gas: withGasBuffer(estimate) } as never)
      report.sent.push({ kind: job.kind, id: job.id, hash })
    } catch (e) {
      report.skipped.push({ kind: job.kind, id: job.id, why: why(e) })
    }
  }
  return report
}
