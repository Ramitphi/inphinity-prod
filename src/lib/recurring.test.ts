/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { encodeAbiParameters, encodeFunctionData, parseAbi, type Address, type Hex, type PublicClient } from 'viem'
import { BANKR } from './bankr'
import {
  RECURRING_KEEPER, buildTimeline, decodePlanExtra, defaultMaxCostBps, encodePlanExtra, friendlyReason, newPermission, permissionKey, permissionToJson,
  type RecurringHistory, type SpendPermission,
} from './recurring'
import {
  MAX_PER_ACCOUNT, SMART_WALLET_FACTORIES, SMART_WALLET_IMPLEMENTATIONS, SMART_WALLET_PROXY_CODE, checkPermission, configuredKeeper, erc6492Factory,
  fetchCoinbasePermissions, impliedCostBps, memoryRegistrationStore, noPauseList, parseKeeperKey, registerPermission, registerPlan, runRecurring,
  smartWalletProblem, type CoinbasePermission, type PlanView, type Registration,
} from './recurring-server'

const RB = '0x00000000000000000000000000000000000c0de1' as Address
const RELAY = '0x000000000000000000000000000000000000e1a7' as Address
const KEEPER = '0x000000000000000000000000000000000000b0b0' as Address
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const TOKENS = '0x00000000000000000000000000000000000070c5' as Address // a token (not stock) index
const WALLET = '0x00000000000000000000000000000000000a11ce' as Address
const NOW = 1_800_000_000
const ZERO = '0x0000000000000000000000000000000000000000' as Address
const stockOnly = (i: Address) => Promise.resolve(i.toLowerCase() === MAG7)

const perm = (over: Partial<Parameters<typeof newPermission>[0]> = {}) =>
  newPermission({ account: WALLET, spender: RB, index: MAG7, amount: 25_000_000n, frequency: 'weekly', maxCostBps: 300, now: NOW, executor: RELAY, salt: 1n, ...over })

/** An approval plan as `plans(id)` returns it: an open weekly MAG7 plan of WALLET naming the relay (cap 3%). */
const view = (over: Partial<PlanView> = {}): PlanView => ({
  owner: WALLET, start: NOW - 100, end: NOW + 1e7, maxCostBps: 300, index: MAG7, period: 604_800, nextWindow: 0, cancelled: false,
  amount: 25_000_000n, executor: RELAY, keeperFee: 0, remaining: 250_000_000n, ...over,
})

type Call = { functionName: string; args: unknown[] }
/** Answers for the chain reads the keeper makes; each may depend on the call's arguments. */
type Chain = {
  planCount?: bigint; plan?: (id: bigint) => PlanView | null; isDue?: (id: bigint) => boolean; balance?: (a: Address) => bigint
  allowance?: (a: Address) => bigint; committed?: (a: Address) => bigint; revoked?: (p: SpendPermission) => boolean
  approved?: (p: SpendPermission) => boolean; spent?: (p: SpendPermission) => bigint
}
function client(chain: Chain = {}, over: Partial<Record<string, unknown>> = {}): PublicClient {
  const answer = (x: Call) => {
    const a = x.args[0]
    switch (x.functionName) {
      case 'plans': { const v = (chain.plan ?? (() => view()))(a as bigint); return v ? { status: 'success', result: v } : { status: 'failure' } }
      case 'isDue': return { status: 'success', result: (chain.isDue ?? (() => true))(a as bigint) }
      case 'balanceOf': return { status: 'success', result: (chain.balance ?? (() => 1_000_000_000n))(a as Address) }
      case 'allowance': return { status: 'success', result: (chain.allowance ?? (() => 10n ** 30n))(a as Address) }
      case 'committed': return { status: 'success', result: (chain.committed ?? (() => 0n))(a as Address) }
      case 'isRevoked': return { status: 'success', result: (chain.revoked ?? (() => false))(a as SpendPermission) }
      case 'isApproved': return { status: 'success', result: (chain.approved ?? (() => false))(a as SpendPermission) }
      case 'getCurrentPeriod': return { status: 'success', result: { start: NOW, end: NOW + 604_800, spend: (chain.spent ?? (() => 0n))(a as SpendPermission) } }
      default: return { status: 'failure' }
    }
  }
  return {
    getCode: () => Promise.resolve(SMART_WALLET_PROXY_CODE), // a deployed Coinbase Smart Wallet
    getStorageAt: () => Promise.resolve(`0x${'0'.repeat(24)}${SMART_WALLET_IMPLEMENTATIONS[0].slice(2).toLowerCase()}`),
    verifyTypedData: () => Promise.resolve(true),
    readContract: ({ functionName, args }: Call) => Promise.resolve(
      functionName === 'planCount' ? chain.planCount ?? 0n : functionName === 'plans' ? (chain.plan ?? (() => view()))(args[0] as bigint) : functionName === 'balanceOf' ? 1_000_000_000n : 0n),
    multicall: ({ contracts }: { contracts: Call[] }) => Promise.resolve(contracts.map(answer)),
    simulateContract: () => Promise.resolve({ request: {} }),
    estimateContractGas: () => Promise.resolve(1_000_000n),
    ...over,
  } as unknown as PublicClient
}
const reg = (key: string, kind: 'plan' | 'permission', p?: SpendPermission): Registration => ({
  key, kind, account: WALLET.toLowerCase(), index: MAG7, permission: p ? permissionToJson(p) : null, createdAt: '',
})
const run = (c: PublicClient, over: Partial<Parameters<typeof runRecurring>[0]> = {}) =>
  runRecurring({ client: c, wallet: null, spender: RB, relay: RELAY, now: NOW + 10, registrations: [], coinbase: new Map(), operator: KEEPER, clock: () => 0, ...over })
const fakeWallet = (sent: unknown[]) => ({ account: { address: KEEPER }, chain: undefined, writeContract: (r: unknown) => { sent.push(r); return Promise.resolve('0xabc' as Hex) } })

describe('plan terms', () => {
  test('extraData round-trips the index, the cap, the executor and the fee', () => {
    const x = decodePlanExtra(encodePlanExtra(MAG7, 300))
    expect([x.index.toLowerCase(), x.maxCostBps, x.executor, x.keeperFee]).toEqual([MAG7, 300, ZERO, 0])
    const y = decodePlanExtra(encodePlanExtra(MAG7, 250, RELAY, 50_000))
    expect([y.executor.toLowerCase(), y.keeperFee]).toEqual([RELAY, 50_000])
  })
  test('a new permission is USDC, one buy per period, exactly 52 weekly or 365 daily buys, with a random salt', () => {
    const w = newPermission({ account: WALLET, spender: RB, index: MAG7, amount: 25_000_000n, frequency: 'weekly', maxCostBps: 300, now: NOW })
    expect(w.token).toBe(BANKR.usdc)
    expect((w.end - w.start) / w.period).toBe(52)
    const d = newPermission({ account: WALLET, spender: RB, index: MAG7, amount: 25_000_000n, frequency: 'daily', maxCostBps: 300, now: NOW })
    expect((d.end - d.start) / d.period).toBe(365)
    expect(d.salt).not.toBe(w.salt) // two in the same second never collide (the edit-of-an-edit bug)
    expect(newPermission({ account: WALLET, spender: RB, index: MAG7, amount: 5_000_000n, frequency: 'monthly', maxCostBps: 300, now: NOW, start: NOW + 99 }).start).toBe(NOW + 99)
  })
  test('default cost cap is the fee plus 1.5%, rounded up to 0.5%', () => {
    expect(defaultMaxCostBps(50)).toBe(200)
    expect(defaultMaxCostBps(100)).toBe(250)
    expect(defaultMaxCostBps(60)).toBe(250)
  })
  test('checkPermission refuses what the contract or the app would', () => {
    expect(checkPermission(perm(), RB, RELAY, NOW)).toBeNull()
    expect(checkPermission({ ...perm(), spender: WALLET }, RB, RELAY, NOW)).toContain('another spender')
    expect(checkPermission({ ...perm(), token: MAG7 }, RB, RELAY, NOW)).toContain('USDC')
    expect(checkPermission(perm({ amount: 4_990_000n }), RB, RELAY, NOW)).toContain('between 5 and 10,000')
    expect(checkPermission(perm({ amount: 20_000_000_000n }), RB, RELAY, NOW)).toContain('between 5 and 10,000')
    expect(checkPermission({ ...perm(), period: 3_600 }, RB, RELAY, NOW)).toContain('daily, weekly or monthly')
    expect(checkPermission(perm({ maxCostBps: 1_500 }), RB, RELAY, NOW)).toContain('above 10%')
    expect(checkPermission(perm({ keeperFee: 100_001 }), RB, RELAY, NOW)).toContain('fee')
    expect(checkPermission(perm({ executor: KEEPER }), RB, RELAY, NOW)).toContain('relay')
    expect(checkPermission(perm(), RB, RELAY, NOW + 400 * 86_400)).toContain('start or end')
  })
})

describe('registerPermission', () => {
  const body = (p = perm()) => ({ permission: permissionToJson(p), signature: '0x1234' as Hex })
  const go = (over: Partial<Parameters<typeof registerPermission>[0]> = {}) =>
    registerPermission({ store: memoryRegistrationStore(), client: client(), spender: RB, relay: RELAY, body: body(), allowedIndex: stockOnly, now: NOW, ...over })

  test('registers a valid permission once, with its terms and never its signature', async () => {
    const store = memoryRegistrationStore()
    expect(await go({ store })).toEqual({ ok: true })
    expect(await go({ store })).toEqual({ ok: true })
    expect(store.rows.size).toBe(1)
    const row = [...store.rows.values()][0]
    expect(row.key).toBe(permissionKey(perm()))
    expect(JSON.stringify(row)).not.toContain('0x1234')
  })
  test('refuses blocked locations, plain wallets, bad signatures, token indexes and another executor', async () => {
    expect(await go({ country: 'US' })).toMatchObject({ ok: false, status: 403 })
    expect(await go({ client: client({}, { getCode: () => Promise.resolve(undefined) }) })).toMatchObject({ ok: false, status: 400 })
    expect(await go({ client: client({}, { verifyTypedData: () => Promise.resolve(false) }) })).toMatchObject({ ok: false, status: 400 })
    expect(await go({ body: body(perm({ index: TOKENS })) })).toMatchObject({ ok: false, error: 'Recurring buys are for stock indexes only.' })
    expect(await go({ body: body(perm({ executor: KEEPER })) })).toMatchObject({ ok: false, status: 400 })
  })
  const createCall = encodeFunctionData({ abi: parseAbi(['function createAccount(bytes[] owners, uint256 nonce)']), args: [['0x1234'], 0n] })
  const sig6492 = (factory: Address) =>
    `${encodeAbiParameters([{ type: 'address' }, { type: 'bytes' }, { type: 'bytes' }], [factory, createCall, '0x5678'])}${'6492'.repeat(16)}` as Hex
  // getAddress(owners, nonce) on the factory gives this wallet; balanceOf gives 1,000 USDC.
  const undeployed = (predicted: Address = WALLET) => client({}, {
    getCode: () => Promise.resolve(undefined),
    readContract: ({ functionName }: Call) => Promise.resolve(functionName === 'getAddress' ? predicted : 1_000_000_000n),
  })
  test('accepts an undeployed Coinbase Smart Wallet with an ERC-6492 signature, and nothing from another factory', async () => {
    const sig = sig6492(SMART_WALLET_FACTORIES[0] as Address)
    expect(erc6492Factory(sig)?.toLowerCase()).toBe(SMART_WALLET_FACTORIES[0].toLowerCase())
    expect(await go({ client: undeployed(), body: { ...body(), signature: sig } })).toEqual({ ok: true })
    expect(await go({ client: undeployed('0x0000000000000000000000000000000000000bad'), body: { ...body(), signature: sig } })).toMatchObject({ ok: false })
    expect(await go({ client: undeployed(), body: { ...body(), signature: sig6492('0x00000000000000000000000000000000deadbeef') } })).toMatchObject({ ok: false })
  })
  test('refuses a deployed contract that is not a Coinbase Smart Wallet, or an unknown version of one', async () => {
    expect(await smartWalletProblem(client({}, { getCode: () => Promise.resolve('0x6001') }), WALLET, null)).toBe('not a Coinbase Smart Wallet')
    expect(await smartWalletProblem(client({}, { getStorageAt: () => Promise.resolve(`0x${'0'.repeat(63)}1`) }), WALLET, null)).toBe('an unknown Coinbase Smart Wallet version')
    expect(await smartWalletProblem(client(), WALLET, null)).toBeNull()
  })
  test('refuses a wallet that cannot pay the first buy, and caps plans per wallet', async () => {
    expect(await go({ client: client({}, { readContract: () => Promise.resolve(24_999_999n) }) })).toMatchObject({ ok: false, status: 400 })
    const store = memoryRegistrationStore()
    for (let i = 0; i < MAX_PER_ACCOUNT; i++) await go({ store, body: body(perm({ salt: BigInt(i) })) })
    expect(await go({ store, body: body(perm({ salt: 99n })) })).toMatchObject({ ok: false, status: 429 })
    // An edit at the limit: the old permission was just revoked, so it is cleared and the new one fits.
    const revokedOne = perm({ salt: 0n })
    const c = client({ revoked: (p) => p.salt === revokedOne.salt })
    expect(await go({ store, client: c, body: body(perm({ salt: 99n })) })).toEqual({ ok: true })
    expect(store.rows.has(permissionKey(revokedOne))).toBe(false)
    expect(store.rows.size).toBe(MAX_PER_ACCOUNT)
  })
})

describe('registerPlan', () => {
  const go = (over: Partial<Parameters<typeof registerPlan>[0]> = {}, chain: Chain = {}) =>
    registerPlan({ store: memoryRegistrationStore(), client: client(chain), spender: RB, relay: RELAY, id: '7', allowedIndex: stockOnly, now: NOW, ...over })
  test('registers an open plan that names the relay and buys a stock index', async () => {
    const store = memoryRegistrationStore()
    expect(await go({ store })).toEqual({ ok: true })
    expect([...store.rows.values()][0]).toMatchObject({ key: 'plan:7', kind: 'plan', account: WALLET.toLowerCase(), permission: null })
  })
  test('refuses blocked locations, bad ids, missing or closed plans, another executor and token indexes', async () => {
    expect(await go({ country: 'US' })).toMatchObject({ status: 403 })
    expect(await go({ id: '0' })).toMatchObject({ status: 400 })
    expect(await go({ id: 7 })).toMatchObject({ status: 400 })
    expect(await go({}, { plan: () => view({ owner: ZERO }) })).toMatchObject({ status: 404 })
    expect(await go({}, { plan: () => view({ cancelled: true }) })).toMatchObject({ error: 'This plan has ended.' })
    expect(await go({}, { plan: () => view({ executor: KEEPER }) })).toMatchObject({ status: 400 })
    expect(await go({}, { plan: () => view({ index: TOKENS }) })).toMatchObject({ error: 'Recurring buys are for stock indexes only.' })
  })
})

describe('Coinbase permission store', () => {
  const entry = (p: SpendPermission) => ({ signature: '0xfeed', permission: { ...permissionToJson(p), allowance: p.allowance.toString() } })
  test('reads every page by cursor, keys by our own hash, skips other spenders and broken entries', async () => {
    const a = perm({ salt: 1n }), b = perm({ salt: 2n }), other = { ...perm({ salt: 3n }), spender: WALLET }
    const pages = [
      { permissions: [entry(a), { signature: '0x1', permission: { account: 'nope' } }], pageDescription: { nextCursor: 'c1' } },
      { permissions: [entry(b), entry(other)], pageDescription: { nextCursor: '' } },
    ]
    const bodies: unknown[] = []
    const f = (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body))
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ result: pages[bodies.length - 1] }) })
    }
    const got = await fetchCoinbasePermissions(RB, { fetch: f as never })
    expect([...got.keys()].sort()).toEqual([permissionKey(a), permissionKey(b)].sort())
    expect(got.get(permissionKey(a))?.signature).toBe('0xfeed')
    expect((bodies[1] as { params: { pageOptions: { cursor: string } }[] }).params[0].pageOptions.cursor).toBe('c1')
    expect((bodies[0] as { params: { account?: string }[] }).params[0].account).toBeUndefined() // spender only
  })
  test('throws when Coinbase cannot be reached, so the run goes on without it', async () => {
    const f = () => Promise.resolve({ ok: false, status: 503 })
    const err = await fetchCoinbasePermissions(RB, { fetch: f as never }).then(() => null, (e: unknown) => e)
    expect(String(err)).toContain('503')
  })
})

describe('runRecurring', () => {
  test('runs only registered plans and permissions, through the relay, with the signature from Coinbase', async () => {
    const p = perm({ salt: 1n })
    const unregistered = perm({ salt: 2n })
    const coinbase = new Map<string, CoinbasePermission>([[permissionKey(p), { permission: p, signature: '0x5151' }], [permissionKey(unregistered), { permission: unregistered, signature: '0x5252' }]])
    const sims: { address: string; functionName: string; args: unknown[] }[] = []
    const sent: unknown[] = []
    const c = client({ planCount: 9n }, { simulateContract: (x: { address: string; functionName: string; args: unknown[] }) => { sims.push(x); return Promise.resolve({ request: { functionName: x.functionName } }) } })
    const r = await run(c, { wallet: fakeWallet(sent) as never, registrations: [reg('plan:3', 'plan'), reg(permissionKey(p), 'permission', p)], coinbase })
    expect(sims.map((s) => [s.address, s.functionName])).toEqual([[RELAY, 'buyPlan'], [RELAY, 'buyWithPermission']])
    expect(sims[0].args[0]).toBe(3n) // plan 3 only, though 9 exist
    expect(sims[1].args[1]).toBe('0x5151') // not yet approved onchain: the signature from Coinbase
    expect(r.sent).toHaveLength(2)
    expect((sent[0] as { gas: bigint }).gas).toBe(1_350_000n) // our estimate + 35% (DECISIONS §40)
  })
  test('closed, ended and revoked plans are reported so their registrations are removed', async () => {
    const p = perm({ salt: 1n })
    const r = await run(client({ planCount: 9n, plan: (id) => view({ cancelled: id === 3n }), revoked: () => true }), {
      registrations: [reg('plan:3', 'plan'), reg('plan:4', 'plan'), reg(permissionKey(p), 'permission', p)],
    })
    expect(r.closed.sort()).toEqual([permissionKey(p), 'plan:3'].sort())
  })
  test('unfunded and under-approved plans are logged for history without a simulation', async () => {
    let simulated = 0
    const c = client({
      planCount: 2n, isDue: () => false, balance: () => 1n,
      allowance: () => 50_000_000n, committed: (a) => (a.toLowerCase() === WALLET ? 100_000_000n : 0n),
    }, { simulateContract: () => { simulated++; return Promise.resolve({ request: {} }) } })
    const r = await run(c, { registrations: [reg('plan:1', 'plan')] })
    expect(simulated).toBe(1) // no buy simulated: only the close of the under-approved owner's plans
    expect(r.due).toBe(0)
    expect(r.attempts).toEqual([{ key: 'plan:1', account: WALLET, periodStart: NOW - 100, reason: 'UnderApproved' }])
    const sent: unknown[] = []
    const r3 = await run(c, { registrations: [reg('plan:1', 'plan')], wallet: fakeWallet(sent) as never })
    expect(r3.closedOnchain).toEqual([{ owner: WALLET, hash: '0xabc' }])
    expect(r3.sent).toEqual([])
    const r2 = await run(client({ planCount: 2n, isDue: () => false, balance: () => 1n }), { registrations: [reg('plan:1', 'plan')] })
    expect(r2.attempts.map((a) => a.reason)).toEqual(['not enough USDC in the wallet'])
  })
  test('a plan already bought this period is left alone', async () => {
    const r = await run(client({ planCount: 1n, plan: () => view({ nextWindow: 1 }) }), { registrations: [reg('plan:1', 'plan')] })
    expect(r.due).toBe(0)
    expect(r.attempts).toEqual([])
  })
  test('a first buy without Coinbase\'s signature waits; an approved permission runs with no signature at all', async () => {
    const p = perm({ salt: 1n })
    const regs = [reg(permissionKey(p), 'permission', p)]
    const waiting = await run(client(), { registrations: regs, coinbase: null })
    expect(waiting.skipped.map((s) => s.why)).toEqual(['first buy waits for the signature from Coinbase'])
    expect(waiting.noCoinbase).toBe(true)
    const sims: unknown[][] = []
    await run(client({ approved: () => true }, { simulateContract: ({ args }: Call) => { sims.push(args); return Promise.resolve({ request: {} }) } }), { registrations: regs, coinbase: null })
    expect(sims[0][1]).toBe('0x')
  })
  test('without the database: the newest plans and Coinbase\'s permissions, only those naming the relay', async () => {
    const mine = perm({ salt: 1n }), foreign = perm({ salt: 2n, executor: KEEPER })
    const coinbase = new Map<string, CoinbasePermission>([mine, foreign].map((p) => [permissionKey(p), { permission: p, signature: '0x51' }]))
    const sims: string[] = []
    const c = client({ planCount: 3n, plan: (id) => view({ executor: id === 2n ? KEEPER : RELAY }) }, {
      simulateContract: ({ functionName, args }: Call) => { sims.push(functionName === 'buyPlan' ? `plan ${String(args[0])}` : `perm ${String((args[0] as SpendPermission).salt)}`); return Promise.resolve({ request: {} }) },
    })
    const r = await run(c, { registrations: null, coinbase })
    expect(r.fallback).toBe(true)
    expect(sims.sort()).toEqual(['perm 1', 'plan 1', 'plan 3'])
  })
  test('token indexes are never run, even if registered', async () => {
    const r = await run(client({ planCount: 1n, plan: () => view({ index: TOKENS }) }), { registrations: [reg('plan:1', 'plan')], allowedIndex: (i) => i.toLowerCase() === MAG7 })
    expect(r.due).toBe(0)
  })
  test('a registration whose terms were changed in the database is dropped, never simulated', async () => {
    const p = perm({ salt: 1n })
    const tampered: Registration = { ...reg(permissionKey(p), 'permission', p), permission: { ...permissionToJson(p), allowance: '9000000000' } }
    let simulated = 0
    const r = await run(client({}, { simulateContract: () => { simulated++; return Promise.resolve({ request: {} }) } }), { registrations: [tampered] })
    expect(simulated).toBe(0)
    expect(r.closed).toEqual([permissionKey(p)])
  })
  test('a price refusal measures today\'s cost: other plans on that index with a lower cap are skipped and told why', async () => {
    const refusal = Object.assign(new Error('x'), { data: { errorName: 'V4TooLittleReceived', args: [1_000n, 994n] } })
    expect(impliedCostBps(refusal, 0)).toBe(60)
    const sims: bigint[] = []
    const c = client({ planCount: 3n, plan: (id) => view({ maxCostBps: id === 3n ? 300 : 50 }) }, {
      simulateContract: ({ args }: Call) => { sims.push(args[0] as bigint); return Promise.reject(Object.assign(new Error('x'), { cause: refusal })) },
    })
    const r = await run(c, { registrations: ['plan:1', 'plan:2', 'plan:3'].map((k) => reg(k, 'plan')), now: NOW - (NOW % 900) + 10 })
    expect(sims).toHaveLength(2) // the first 0.5% plan, and the 3% one; the second 0.5% plan is skipped
    // Every plan's history says why (the mock refuses all three on price), but only two cost a simulation.
    // 994 of a 1,000-share floor at a 0.5% cap means a cost of about 1.10% against NAV.
    expect(r.attempts.map((a) => friendlyReason(a.reason))).toEqual([
      "today's cost (about 1.10%) is above your 0.50% cost cap",
      "today's cost (about 1.10%) is above your 0.50% cost cap",
      "today's cost (about 3.58%) is above your 3.00% cost cap",
    ])
    expect(r.skipped.find((x) => x.id === '2')?.why).toContain('cost about 1.10%')
  })
  test('skips paused wallets, and permissions whose wallet is no longer a Coinbase Smart Wallet', async () => {
    const ok = perm({ salt: 1n, account: '0x0000000000000000000000000000000000000001' })
    const paused = perm({ salt: 2n, account: '0x0000000000000000000000000000000000000002' })
    const upgraded = perm({ salt: 3n, account: '0x0000000000000000000000000000000000000003' })
    const regs = [ok, paused, upgraded].map((p) => reg(permissionKey(p), 'permission', p))
    const sims: string[] = []
    const c = client({ approved: () => true }, {
      getStorageAt: ({ address }: { address: Address }) => Promise.resolve(address === upgraded.account ? `0x${'0'.repeat(63)}9` : `0x${'0'.repeat(24)}${SMART_WALLET_IMPLEMENTATIONS[0].slice(2).toLowerCase()}`),
      simulateContract: ({ args }: Call) => { sims.push((args[0] as SpendPermission).account); return Promise.resolve({ request: {} }) },
    })
    const r = await run(c, { registrations: regs, paused: new Set([paused.account.toLowerCase()]) })
    expect(sims).toEqual([ok.account])
    const whys = r.skipped.map((x) => x.why)
    expect(whys.some((w) => w.startsWith('paused'))).toBe(true)
    expect(whys).toContain('an unknown Coinbase Smart Wallet version')
  })
  test('does not simulate plans whose cap is below the index fee, and tries repeated failures hourly', async () => {
    const regs = ['plan:1', 'plan:2', 'plan:3'].map((k) => reg(k, 'plan'))
    const c = (seen: string[]) => client({ planCount: 3n, plan: (id) => view({ maxCostBps: id === 2n ? 0 : 300, start: NOW - 3 * 86_400 }) }, {
      simulateContract: ({ args }: Call) => { seen.push(String(args[0])); return Promise.resolve({ request: {} }) },
    })
    const tries = new Map([[`plan:3:${NOW - 3 * 86_400}`, 5]])
    const notHourly = NOW - (NOW % 900) + 900
    const t = Math.floor(notHourly / 900) % 4 === 0 ? notHourly + 900 : notHourly
    const seen: string[] = []
    const r = await run(c(seen), { registrations: regs, now: t, feeBps: () => 50, tries })
    expect(seen).toEqual(['1'])
    expect(r.skipped.find((x) => x.id === '2')?.why).toContain('below the index fee')
    expect(r.skipped.find((x) => x.id === '3')?.why).toBe('failed repeatedly this period: trying hourly')
    const again: string[] = []
    await run(c(again), { registrations: regs, now: t - (Math.floor(t / 900) % 4) * 900, feeBps: () => 50, tries })
    expect(again).toEqual(['1', '3'])
  })
  test('the plan scan counts against the time budget: a huge plan list cannot stop a run', async () => {
    let t = 0
    const c = client({ planCount: 1_000_000n }, { multicall: ({ contracts }: { contracts: unknown[] }) => { t += 10_000; return Promise.resolve(contracts.map(() => ({ status: 'failure' }))) } })
    const r = await run(c, { registrations: null, coinbase: null, clock: () => t, budgetMs: 80_000 })
    expect(r.scanStopped).toBe(true)
    expect(t).toBeLessThanOrEqual(100_000)
  })
  test('buys whose period ends soonest go first, and each run starts a whole batch further on', async () => {
    const NOWX = NOW - (NOW % 900)
    const order = async (now: number) => {
      const seen: string[] = []
      // plan 300's period ends in 3 hours (urgent); the others' in 6 days
      const c = client({ planCount: 300n, plan: (id) => view({ start: id === 300n ? now - 604_800 + 3 * 3600 : now - 86_400, amount: 5_000_000n }) }, {
        simulateContract: ({ args }: Call) => { seen.push(String(args[0])); return Promise.reject(new Error('x')) },
      })
      await run(c, { now, registrations: Array.from({ length: 300 }, (_, i) => reg(`plan:${i + 1}`, 'plan')) })
      return seen
    }
    const a = await order(NOWX)
    expect(a[0]).toBe('300')
    expect(a).toHaveLength(120)
    const b = await order(NOWX + 900)
    const idx = (s: string) => Number(s) - 1
    expect((idx(b[1]) - idx(a[1]) + 299) % 299).toBe(120)
  })
  test('a dry run sends nothing, and without an operator does not even simulate', async () => {
    const r = await run(client({ planCount: 1n }), { registrations: [reg('plan:1', 'plan')] })
    expect(r.skipped).toEqual([{ kind: 'plan', id: '1', why: 'dry run: would buy' }])
    const r2 = await run(client({ planCount: 1n }), { registrations: [reg('plan:1', 'plan')], operator: null })
    expect(r2.skipped).toEqual([{ kind: 'plan', id: '1', why: 'dry run: would simulate' }])
  })
})

describe('history timeline', () => {
  const DAY = 86_400
  const T0 = 1_800_000_000 // period starts: T0, T0 + DAY, T0 + 2 DAY
  const h: RecurringHistory = {
    buys: [
      { key: 'plan:1', txHash: '0xa', index: MAG7, usdcRaw: '25000000', sharesRaw: '12000000000000000000', at: T0 + 60 },
      { key: 'plan:1', txHash: '0xb', index: MAG7, usdcRaw: '25000000', sharesRaw: '12100000000000000000', at: T0 + 2 * DAY + 3_600 },
      { key: 'plan:2', txHash: '0xc', index: MAG7, usdcRaw: '5000000', sharesRaw: '1', at: T0 + 10 },
    ],
    attempts: [
      { key: 'plan:1', periodStart: T0 + DAY, tries: 96, reason: 'NavUnavailable()', at: T0 + 2 * DAY - 300 },
      { key: 'plan:1', periodStart: T0 + 2 * DAY, tries: 4, reason: 'NavUnavailable()', at: T0 + 2 * DAY + 2_700 },
      { key: 'plan:1', periodStart: T0 + 3 * DAY, tries: 2, reason: 'TooLittleOut(1, 2)', at: T0 + 3 * DAY + 900 },
    ],
  }
  test('buys, retries before a buy, a skipped period and the current retrying one, newest first', () => {
    const t = buildTimeline('plan:1', DAY, h, T0 + 3 * DAY + 1_000)
    expect(t.map((e) => e.kind)).toEqual(['retrying', 'bought', 'skipped', 'bought'])
    expect(t[0]).toMatchObject({ tries: 2, reason: 'price above your cost cap' })
    expect(t[1]).toMatchObject({ txHash: '0xb', retries: 4 })
    expect(t[2]).toMatchObject({ at: T0 + DAY, tries: 96, reason: 'prices not fresh (market closed)' })
    expect(t[3]).toMatchObject({ txHash: '0xa', retries: 0 })
  })
  test('friendly reasons', () => {
    expect(friendlyReason('ERC20: transfer amount exceeds balance')).toBe('not enough USDC or approval')
    expect(friendlyReason('not enough USDC in the wallet')).toBe('not enough USDC or approval')
    expect(friendlyReason('UnderApproved')).toBe('the USDC approval was lowered, so the plan stopped')
    expect(friendlyReason('price: cost about 0.60% is above your cap 0.50%')).toBe("today's cost (about 0.60%) is above your 0.50% cost cap")
    expect(friendlyReason('something else')).toBe('the buy could not run')
  })
})


describe('keeper settings', () => {
  const hex = 'ab'.repeat(32)
  test('the key is accepted with or without 0x, spaces or quotes; anything else is a loud problem, not a quiet dry run', () => {
    for (const raw of [`0x${hex}`, hex, `  0x${hex}\n`, `"0x${hex}"`]) expect(parseKeeperKey(raw)).toEqual({ key: `0x${hex}`, problem: null })
    expect(parseKeeperKey(undefined)).toEqual({ key: null, problem: null })
    expect(parseKeeperKey('0x1234').problem).toContain('not a private key')
    expect(parseKeeperKey(`0x${hex}00`).problem).toContain('not a private key')
  })
  test('the keeper address comes from RECURRING_KEEPER, then VITE_RECURRING_KEEPER', () => {
    expect(configuredKeeper({ RECURRING_KEEPER: ' 0x000000000000000000000000000000000000b0b0 ', VITE_RECURRING_KEEPER: '0x000000000000000000000000000000000000c0c0' })?.toLowerCase())
      .toBe('0x000000000000000000000000000000000000b0b0')
    expect(configuredKeeper({ VITE_RECURRING_KEEPER: '0x000000000000000000000000000000000000c0c0' })?.toLowerCase()).toBe('0x000000000000000000000000000000000000c0c0')
    expect(configuredKeeper({ RECURRING_KEEPER: 'nope' })).toBe(RECURRING_KEEPER) // invalid env: falls back to the address in code
  })
  test('the no-pause list takes addresses separated by commas or spaces and ignores anything else', () => {
    expect([...noPauseList({ RECURRING_NO_PAUSE: ` ${WALLET}, nope ${KEEPER.toUpperCase().replace('0X', '0x')}` })].sort()).toEqual([KEEPER, WALLET].sort())
    expect(noPauseList({}).size).toBe(0)
  })
})
