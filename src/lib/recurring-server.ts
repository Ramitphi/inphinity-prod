/**
 * Server side of recurring buys (contracts/RecurringBuy.sol v2 and contracts/KeeperRelay.sol): registering plans made in
 * the app, and the keeper run that triggers every due buy. Used by api/recurring.ts and api/cron/recurring.ts. No
 * browser-only code.
 *
 * What the keeper runs (DECISIONS §50, v2):
 * - **Only plans made in the app.** The app registers each plan (approval plan id, or spend permission) through
 *   POST /api/recurring, which checks the visitor's location, the terms (stock indexes only, the relay as executor) and
 *   the wallet. Someone who goes to the contract directly can still run their own plan; Inphinity's keeper doesn't.
 * - **Signatures come from Coinbase, not our database.** Coinbase keeps every spend permission a Coinbase wallet signs
 *   (`coinbase_fetchPermissions`). Our database holds only which plans were registered and their public terms, never
 *   a signature, so a compromised database can't make the keeper do anything the users didn't sign.
 * - **One cheap chain read before any simulation**: revoked, used-up, unfunded or under-approved plans are dropped
 *   in one multicall, so junk entries cost a few reads, never a signature check or a simulation.
 * - **If the database is down** the keeper still runs, from the chain and Coinbase alone, limited to plans that name
 *   our relay as executor (only the app writes that).
 *
 * The keeper's key only pays gas, through the KeeperRelay (its owner can swap keys). RecurringBuy can only buy what
 * the user set up, for the amount they set, into their own wallet, above a NAV floor.
 */
import { Attribution } from 'ox/erc8021'
import { decodeAbiParameters, decodeFunctionData, erc20Abi, parseAbi, getAddress, isAddress, type Address, type Hex, type PublicClient, type WalletClient } from 'viem'
import { BANKR } from './bankr.js'
import { restriction } from './geo.js'
import { withGasBuffer } from './funding.js'
import {
  MAX_KEEPER_FEE, MAX_PLAN_USDC, MIN_PLAN_USDC, RECURRING_ABI, RECURRING_BUY, RECURRING_KEEPER, RECURRING_RELAY, RELAY_ABI, SPEND_PERMISSION_ABI,
  SPEND_PERMISSION_MANAGER, decodePlanExtra, frequencyOf, permissionFromJson, permissionKey, planKey, permissionToJson, spendPermissionTypedData,
  type SpendPermission,
} from './recurring.js'

/** Most registered plans per wallet (the contract allows 5 open approval plans; permissions follow the same rule). */
export const MAX_PER_ACCOUNT = 5
/** Most registrations in total (the keeper reads them all each run, a few reads each). */
export const MAX_TOTAL = 20_000
/** Longest signature accepted (hex characters): a Coinbase Smart Wallet passkey signature in an ERC-6492 wrapper fits. */
export const MAX_SIGNATURE_CHARS = 8_000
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
/** Stop starting new simulations after this long: the cron function may run 120 s (vercel.json) and then waits up to 20 s for receipts. */
export const RUN_BUDGET_MS = 80_000
/** Without the database, how many of the newest approval plans the keeper reads (it can't know which were registered). */
export const FALLBACK_PLAN_SCAN = 2_000
/** Most pages read from Coinbase's permission store per run (500 permissions each). */
export const COINBASE_MAX_PAGES = 40
export const COINBASE_PAGE_SIZE = 500
export const COINBASE_RPC = 'https://rpc.wallet.coinbase.com'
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

/**
 * A plan registered through the app (`rec_registrations`): an approval plan (`plan:<id>`) or a spend permission
 * (`perm:<hash>`, with its public terms). Never a signature. Losing or tampering with a row can at most stop or start
 * the keeper's service for a plan its owner set up; it can't change what any buy does (DECISIONS §50).
 */
export type Registration = {
  key: string; kind: 'plan' | 'permission'; account: string; index: string; permission: PermissionJson | null; createdAt: string
}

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

/** Why a permission can't be a plan Inphinity's keeper runs, or null. Mirrors the contract's checks plus the app's. */
export function checkPermission(p: SpendPermission, spender: Address, relay: Address | null, now: number): string | null {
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
  if (extra.keeperFee > MAX_KEEPER_FEE) return 'the keeper fee is above 0.10 USDC'
  if (relay && !same(extra.executor, relay)) return 'the plan must name Inphinity\'s keeper relay'
  return null
}

export type SaveResult = { ok: true } | { ok: false; status: number; error: string }

/** Whether an index may get recurring buys: stock-only indexes (Bankr API), checked when a plan is registered. */
export type IndexCheck = (index: Address) => Promise<boolean>

const blockedLocation = (country?: string | null, region?: string | null): SaveResult | null => {
  const blocked = restriction(country, region)
  return blocked ? { ok: false, status: 403, error: `Recurring buys are not available in ${blocked}.` } : null
}

/**
 * Removes the wallet's registrations that can never buy again (revoked or ended permissions, closed or ended plans),
 * so a wallet at the limit can still edit: an edit revokes the old plan, then registers the new one (audit, 11 Dec).
 */
async function pruneAccount(store: RegistrationStore, client: PublicClient, spender: Address, account: string, now: number) {
  const rows = await store.listFor(account)
  const dead: string[] = []
  const perms = rows.flatMap((r) => (r.kind === 'permission' && r.permission ? [{ r, p: permissionFromJson(r.permission) }] : []))
  const revoked = perms.length ? await client.multicall({
    contracts: perms.map(({ p }) => ({ address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'isRevoked', args: [p] }) as const), allowFailure: true,
  }) : []
  perms.forEach(({ r, p }, i) => { if (p.end <= now || (revoked[i]?.status === 'success' && revoked[i].result === true)) dead.push(r.key) })
  const plans = rows.filter((r) => r.kind === 'plan')
  const views = plans.length ? await client.multicall({
    contracts: plans.map((r) => ({ address: spender, abi: RECURRING_ABI, functionName: 'plans', args: [BigInt(r.key.slice(5))] }) as const), allowFailure: true,
  }) : []
  plans.forEach((r, i) => {
    const v: PlanView | null = views[i]?.status === 'success' ? views[i].result : null
    if (v && (v.cancelled || v.end <= now)) dead.push(r.key)
  })
  if (dead.length) await store.remove(dead)
}

const saveRow = async (store: RegistrationStore, item: Registration, prune?: () => Promise<void>): Promise<SaveResult> => {
  let r = await store.insert(item, MAX_PER_ACCOUNT, MAX_TOTAL)
  if (r === 'account-full' && prune) { await prune().catch(() => {}); r = await store.insert(item, MAX_PER_ACCOUNT, MAX_TOTAL) }
  if (r === 'account-full') return { ok: false, status: 429, error: `At most ${MAX_PER_ACCOUNT} recurring buys per wallet.` }
  if (r === 'full') return { ok: false, status: 503, error: 'Recurring buys are full for now. Try again later.' }
  return { ok: true }
}

/**
 * Registers a signed spend permission so the keeper runs it. Checks the location (Vercel's geo headers), the terms
 * (stock index, the relay as executor), that the account is a Coinbase Smart Wallet, that it holds the first buy, and
 * the signature. The signature itself is not stored: the keeper gets it from Coinbase.
 */
export async function registerPermission(args: {
  store: RegistrationStore; client: PublicClient; spender: Address; relay: Address | null; body: unknown; allowedIndex: IndexCheck
  country?: string | null; region?: string | null; now: number
}): Promise<SaveResult> {
  const blocked = blockedLocation(args.country, args.region)
  if (blocked) return blocked
  const b = args.body as { permission?: PermissionJson; signature?: Hex } | null
  if (!b?.permission || typeof b.signature !== 'string' || !/^0x[0-9a-fA-F]*$/.test(b.signature) || b.signature.length > MAX_SIGNATURE_CHARS) {
    return { ok: false, status: 400, error: 'Send { permission, signature }.' }
  }
  let p: SpendPermission
  try { p = permissionFromJson(b.permission) } catch { return { ok: false, status: 400, error: 'Bad permission.' } }
  const bad = checkPermission(p, args.spender, args.relay, args.now)
  if (bad) return { ok: false, status: 400, error: `Bad permission: ${bad}.` }
  const index = decodePlanExtra(p.extraData).index
  if (!(await args.allowedIndex(index).catch(() => false))) return { ok: false, status: 400, error: 'Recurring buys are for stock indexes only.' }

  if (await smartWalletProblem(args.client, p.account, b.signature)) {
    return { ok: false, status: 400, error: 'Spend permissions need a Coinbase Smart Wallet; other wallets use an approval plan.' }
  }
  // The wallet must hold the first buy now: an empty wallet can't buy, and free empty wallets would fill the list.
  const balance = await args.client.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [p.account] })
  if (balance < p.allowance) return { ok: false, status: 400, error: 'Add the first buy\'s USDC to your wallet, then try again.' }
  const valid = await args.client.verifyTypedData({ address: p.account, ...spendPermissionTypedData(p, 8453), signature: b.signature })
    .catch(() => false)
  if (!valid) return { ok: false, status: 400, error: 'The signature does not match this permission.' }
  return saveRow(args.store, {
    key: permissionKey(p), kind: 'permission', account: p.account.toLowerCase(), index: index.toLowerCase(),
    permission: permissionToJson(p), createdAt: new Date(args.now * 1000).toISOString(),
  }, () => pruneAccount(args.store, args.client, args.spender, p.account, args.now))
}

/** The fields of `plans(id)` the server uses. */
export type PlanView = { owner: Address; start: number; end: number; maxCostBps: number; index: Address; period: number; nextWindow: number; cancelled: boolean; amount: bigint; executor: Address; keeperFee: number; remaining: bigint }

/**
 * Registers an approval plan the app just created, so the keeper runs it. Checks the location, and onchain that the
 * plan is open, names the relay and buys a stock index. Anyone may register any plan (it only lets the keeper run what
 * its owner set up); the location check is on whoever registers it, which in the app is the owner.
 */
export async function registerPlan(args: {
  store: RegistrationStore; client: PublicClient; spender: Address; relay: Address | null; id: unknown; allowedIndex: IndexCheck
  country?: string | null; region?: string | null; now: number
}): Promise<SaveResult> {
  const blocked = blockedLocation(args.country, args.region)
  if (blocked) return blocked
  if (typeof args.id !== 'string' || !/^[1-9][0-9]{0,30}$/.test(args.id)) return { ok: false, status: 400, error: 'Send { plan: "<id>" }.' }
  const id = BigInt(args.id)
  const plan: PlanView | null = await args.client.readContract({ address: args.spender, abi: RECURRING_ABI, functionName: 'plans', args: [id] }).catch(() => null)
  if (!plan || /^0x0+$/.test(plan.owner)) return { ok: false, status: 404, error: 'No such plan.' }
  if (plan.cancelled || plan.end <= args.now) return { ok: false, status: 400, error: 'This plan has ended.' }
  if (args.relay && !same(plan.executor, args.relay)) return { ok: false, status: 400, error: 'This plan does not name Inphinity\'s keeper.' }
  if (!(await args.allowedIndex(plan.index).catch(() => false))) return { ok: false, status: 400, error: 'Recurring buys are for stock indexes only.' }
  return saveRow(args.store, {
    key: planKey(id), kind: 'plan', account: plan.owner.toLowerCase(), index: plan.index.toLowerCase(), permission: null,
    createdAt: new Date(args.now * 1000).toISOString(),
  }, () => pruneAccount(args.store, args.client, args.spender, plan.owner, args.now))
}

/** A permission from Coinbase's store, keyed by our own hash of its terms (so a wrong entry can't pose as another). */
export type CoinbasePermission = { permission: SpendPermission; signature: Hex }

/**
 * Every spend permission Coinbase keeps for `spender` (`coinbase_fetchPermissions` with no account: undocumented but
 * tested on Base, 11 Dec 2026; pages of 500 by cursor). Keyed `perm:<hash>` like the history. Throws if Coinbase can't
 * be reached, so the caller knows to run without it.
 */
export async function fetchCoinbasePermissions(spender: Address, opts: { fetch?: typeof fetch; maxPages?: number; url?: string } = {}): Promise<Map<string, CoinbasePermission>> {
  const f = opts.fetch ?? fetch
  const out = new Map<string, CoinbasePermission>()
  let cursor = ''
  for (let page = 0; page < (opts.maxPages ?? COINBASE_MAX_PAGES); page++) {
    const res = await f(opts.url ?? COINBASE_RPC, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'coinbase_fetchPermissions', params: [{ chainId: '0x2105', spender, pageOptions: { pageSize: COINBASE_PAGE_SIZE, ...(cursor ? { cursor } : {}) } }] }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`Coinbase permissions: HTTP ${res.status}`)
    const body = await res.json() as { result?: { permissions?: { signature?: string; permission?: Record<string, unknown> }[]; pageDescription?: { nextCursor?: string } }; error?: { message?: string } }
    if (!body.result) throw new Error(`Coinbase permissions: ${body.error?.message ?? 'no result'}`)
    for (const e of body.result.permissions ?? []) {
      try {
        const j = e.permission as Record<string, string | number>
        const p: SpendPermission = {
          account: getAddress(String(j.account)), spender: getAddress(String(j.spender)), token: getAddress(String(j.token)),
          allowance: BigInt(j.allowance), period: Number(j.period), start: Number(j.start), end: Number(j.end), salt: BigInt(j.salt),
          extraData: String(j.extraData) as Hex,
        }
        if (!same(p.spender, spender) || typeof e.signature !== 'string' || !/^0x[0-9a-fA-F]*$/.test(e.signature)) continue
        out.set(permissionKey(p), { permission: p, signature: e.signature as Hex })
      } catch { /* malformed entry: skip */ }
    }
    cursor = body.result.pageDescription?.nextCursor ?? ''
    if (!cursor) break
  }
  return out
}

/** One failed try (or an unfunded period) at a period's buy, for the history log (`server/recurring-log.ts`). */
export type Attempt = { key: string; account: Address; periodStart: number; reason: string }

export type RunReport = {
  plans: number; permissions: number; due: number; sent: { kind: 'plan' | 'permission'; id: string; hash: Hex; account?: Address }[]
  skipped: { kind: 'plan' | 'permission'; id: string; why: string }[]
  /** Failed simulations and unfunded periods, one per plan and run. */
  attempts: Attempt[]
  /** Registrations whose plan can never buy again (closed, ended, revoked): the cron removes them. */
  closed: string[]
  /** The time budget ran out during the plan scan; the rest is read next run. */
  scanStopped: boolean
  /** Ran without the database's registrations (fallback: plans naming the relay). */
  fallback: boolean
  /** Ran without Coinbase's permission store (first buys of new permissions wait). */
  noCoinbase: boolean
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
 * it simulates from `operator` when given). Missed periods are skipped by the contract and the wallet's manager,
 * never bought twice.
 *
 * Everything counts against one time budget. Buys that can never fill (a cost cap below the index fee, or below the
 * cost another plan on the same index just hit) are not simulated; buys that keep failing in a period are tried hourly.
 */
export async function runRecurring(args: {
  client: PublicClient; wallet: WalletClient | null; spender: Address; relay: Address; now: number
  /** Registrations from the database; null when it can't be read (then: plans that name the relay). */
  registrations: Registration[] | null
  /** Coinbase's permissions for `spender`; null when Coinbase can't be reached. */
  coinbase: Map<string, CoinbasePermission> | null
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
  const report: RunReport = {
    plans: 0, permissions: 0, due: 0, sent: [], skipped: [], attempts: [], closed: [], scanStopped: false,
    fallback: args.registrations === null, noCoinbase: args.coinbase === null, closedOnchain: [],
  }
  const keeper = wallet?.account?.address ?? args.operator ?? null
  const dataSuffix = args.builderCode ? Attribution.toDataSuffix({ codes: [args.builderCode] }) : undefined
  type Job = { kind: 'plan' | 'permission'; id: string; functionName: 'buyPlan' | 'buyWithPermission' | 'closeUnderApproved'; args: readonly unknown[]; log: Omit<Attempt, 'reason'>; index: Address; capBps: number; periodEnd: number }
  const jobs: Job[] = []
  /** Owners whose approval fell below their plans' needs: their plans are closed for good (one call each). */
  const closeFor = new Map<string, Job>()
  const hourly = Math.floor(args.now / 900) % 4 === 0
  const allowed = (index: Address) => args.allowedIndex?.(index) !== false
  /** Why a due buy isn't worth simulating now, or null. */
  const notNow = (key: string, periodStart: number, index: Address, capBps: number): string | null => {
    const fee = args.feeBps?.(index)
    if (fee !== undefined && capBps < fee) return `cost cap ${capBps} bps is below the index fee ${fee} bps: it can never fill`
    if ((args.tries?.get(`${key}:${periodStart}`) ?? 0) >= BACKOFF_AFTER_TRIES && !hourly) return 'failed repeatedly this period: trying hourly'
    return null
  }
  const registered = new Map((args.registrations ?? []).map((r) => [r.key, r]))

  // ── Approval plans: the registered ids (or, without the database, the newest ones), read in chunks with the owner's
  // balance, approval and commitment, so an unfunded or under-approved plan is reported without a simulation.
  const count = Number(await client.readContract({ address: spender, abi: RECURRING_ABI, functionName: 'planCount' }))
  report.plans = count
  const ids = args.registrations
    ? [...registered.values()].filter((r) => r.kind === 'plan').map((r) => BigInt(r.key.slice(5))).filter((id) => id >= 1n && id <= BigInt(count))
    : Array.from({ length: Math.min(count, FALLBACK_PLAN_SCAN) }, (_, i) => BigInt(count - i))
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
            kind: 'plan', id: `close ${plan.owner}`, functionName: 'closeUnderApproved', args: [plan.owner], log, index: plan.index, capBps: 1_000, periodEnd: 0,
          })
        } else if (balance?.status === 'success' && (balance.result as bigint) < plan.amount) {
          report.attempts.push({ ...log, reason: 'not enough USDC in the wallet' })
        }
        return
      }
      const skip = notNow(key, periodStart, plan.index, plan.maxCostBps)
      if (skip) { report.skipped.push({ kind: 'plan', id: String(id), why: skip }); return }
      jobs.push({ kind: 'plan', id: String(id), functionName: 'buyPlan', args: [id, 0n], log, index: plan.index, capBps: plan.maxCostBps, periodEnd: periodStart + plan.period })
    })
  }

  // ── Spend permissions: the registered ones (terms from our row, signature from Coinbase), or without the database
  // every permission Coinbase holds for this contract that names the relay. One multicall drops the rest.
  const perms = new Map<string, { p: SpendPermission; signature: Hex | null }>()
  if (args.registrations) {
    for (const r of registered.values()) {
      if (r.kind !== 'permission' || !r.permission) continue
      try {
        const p = permissionFromJson(r.permission)
        if (permissionKey(p) !== r.key) { report.closed.push(r.key); continue } // a row whose terms don't match its key
        perms.set(r.key, { p, signature: args.coinbase?.get(r.key)?.signature ?? null })
      } catch { report.closed.push(r.key) }
    }
  } else {
    for (const [key, c] of args.coinbase ?? []) perms.set(key, { p: c.permission, signature: c.signature })
  }
  const list = [...perms.entries()].filter(([key, { p }]) => {
    const bad = checkPermission(p, spender, relay, Math.min(args.now, p.end - 1))
    if (bad || !allowed(decodePlanExtra(p.extraData).index)) { if (registered.has(key)) report.closed.push(key); return false }
    return true
  })
  report.permissions = list.length
  const preads = list.length ? await client.multicall({
    contracts: list.flatMap(([, { p }]) => [
      { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'isRevoked', args: [p] },
      { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'isApproved', args: [p] },
      { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'getCurrentPeriod', args: [p] },
      { address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [p.account] },
    ] as const),
    allowFailure: true,
  }) : []
  for (const [i, [key, { p, signature }]] of list.entries()) {
    const [revoked, approved, period, balance] = [0, 1, 2, 3].map((k) => preads[4 * i + k])
    if (p.end <= args.now || (revoked?.status === 'success' && revoked.result === true)) { if (registered.has(key)) report.closed.push(key); continue }
    if (p.start > args.now || period?.status !== 'success') continue
    const { spend: spent, start: periodStart } = period.result as { spend: bigint; start: number }
    if (spent >= p.allowance) continue // bought this period
    const log = { key, account: p.account, periodStart: Number(periodStart) }
    if (balance?.status === 'success' && (balance.result as bigint) < p.allowance) { report.attempts.push({ ...log, reason: 'not enough USDC in the wallet' }); continue }
    if (args.paused?.has(p.account.toLowerCase())) {
      report.skipped.push({ kind: 'permission', id: key, why: 'paused: a real buy from this wallet burned its gas after its simulation passed' }); continue
    }
    const isApproved = approved?.status === 'success' && approved.result === true
    if (!isApproved && !signature) {
      report.skipped.push({ kind: 'permission', id: key, why: 'first buy waits for the signature from Coinbase' }); continue
    }
    const extra = decodePlanExtra(p.extraData)
    const skip = notNow(key, log.periodStart, extra.index, extra.maxCostBps)
    if (skip) { report.skipped.push({ kind: 'permission', id: key, why: skip }); continue }
    jobs.push({
      kind: 'permission', id: key, functionName: 'buyWithPermission', args: [p, isApproved ? '0x' : signature, 0n], log,
      index: extra.index, capBps: extra.maxCostBps, periodEnd: log.periodStart + p.period,
    })
  }

  // Closing under-approved plans is cheap and makes the user's revoke final onchain: done first, not counted as buys.
  jobs.unshift(...closeFor.values())
  report.due = jobs.length - closeFor.size
  // Order: buys whose period ends within six hours first (in its last two hours anyone may run them, and after it the
  // period is lost), then the rest. Within each group each 15-minute run starts a whole batch further on, so a long
  // queue (or spam that is due but never fills) is walked through in full.
  const urgent = (j: Job) => j.periodEnd - args.now < OPEN_WINDOW_S + 4 * 3600 // closes have periodEnd 0: first
  const rotate = (list: Job[]) => {
    const offset = list.length ? (Math.floor(args.now / 900) * MAX_SIMULATIONS_PER_RUN) % list.length : 0
    return [...list.slice(offset), ...list.slice(0, offset)]
  }
  const queue = [...rotate(jobs.filter(urgent)), ...rotate(jobs.filter((j) => !urgent(j)))]
  // Simulate at the real gas price, not 0, so a wallet can't tell the simulation from the real send that way.
  const fees = wallet ? await Promise.resolve().then(() => client.estimateFeesPerGas()).catch(() => undefined) : undefined
  const feeArgs = fees?.maxFeePerGas ? { maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas } : {}
  /** The lowest cost seen this run per index from a refused buy: a plan whose cap is below it is not simulated. */
  const seenCost = new Map<string, number>()
  let simulated = 0
  for (const job of queue) {
    if (report.sent.length >= MAX_SENDS_PER_RUN || simulated >= MAX_SIMULATIONS_PER_RUN || clock() > deadline) {
      report.skipped.push({ kind: job.kind, id: job.id, why: 'run limit; next run' }); continue
    }
    const cost = seenCost.get(job.index.toLowerCase())
    if (cost !== undefined && job.capBps < cost) {
      const reason = `price: cost about ${(cost / 100).toFixed(2)}% is above your cap ${(job.capBps / 100).toFixed(2)}%`
      report.skipped.push({ kind: job.kind, id: job.id, why: reason }); report.attempts.push({ ...job.log, reason }); continue
    }
    if (!keeper) { report.skipped.push({ kind: job.kind, id: job.id, why: 'dry run: would simulate' }); continue }
    simulated++
    try {
      if (job.kind === 'permission') {
        // A spend-permission buy runs the wallet's own code: check it is still a Coinbase Smart Wallet (owners can upgrade).
        const [p, signature] = job.args as [SpendPermission, Hex]
        const problem = await smartWalletProblem(client, p.account, signature === '0x' ? null : signature)
        if (problem) { report.skipped.push({ kind: job.kind, id: job.id, why: problem }); continue }
      }
      // Free check first: a paused stock, a stale price, a cost above the cap or a bad signature all revert here.
      const { request } = await client.simulateContract({
        account: keeper, address: relay, abi: RELAY_ABI, functionName: job.functionName, args: job.args as never, ...feeArgs,
      })
      if (!wallet) { report.skipped.push({ kind: job.kind, id: job.id, why: 'dry run: would buy' }); continue }
      // Our own limit, as for every app transaction (DECISIONS §40): the estimate with the Builder Code + 35%. A buy is
      // several calls deep (relay → RecurringBuy → router → pool manager → Bankr's hook → each stock) and each passes on
      // only 63/64 of its gas, so a tight limit can revert deep inside.
      const estimate = await client.estimateContractGas({
        account: keeper, address: relay, abi: RELAY_ABI, functionName: job.functionName, args: job.args as never, dataSuffix, ...feeArgs,
      })
      if (estimate > MAX_BUY_GAS) { report.skipped.push({ kind: job.kind, id: job.id, why: `gas ${estimate} above the cap` }); continue }
      const hash = await wallet.writeContract({ ...(request as object), account: wallet.account!, chain: wallet.chain, dataSuffix, gas: withGasBuffer(estimate) } as never)
      if (job.functionName === 'closeUnderApproved') { report.closedOnchain.push({ owner: job.log.account, hash }); continue }
      report.sent.push({ kind: job.kind, id: job.id, hash, account: job.log.account })
    } catch (e) {
      const implied = impliedCostBps(e, job.capBps)
      let reason = why(e)
      if (implied !== null) {
        const k = job.index.toLowerCase()
        seenCost.set(k, Math.min(seenCost.get(k) ?? Infinity, implied))
        reason = `price: cost about ${(implied / 100).toFixed(2)}% is above your cap ${(job.capBps / 100).toFixed(2)}%`
      }
      report.skipped.push({ kind: job.kind, id: job.id, why: reason })
      if (job.functionName !== 'closeUnderApproved') report.attempts.push({ ...job.log, reason })
    }
  }
  return report
}
