/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import type { Address, PublicClient } from 'viem'
import { DEFAULT_BUYS, RECURRING_BUY, RECURRING_KEEPER, RECURRING_RELAY, buildTimeline, defaultMaxCostBps, friendlyReason, planEnd, type RecurringHistory } from './recurring'
import {
  INDEX_CLONE_CODE, MAX_PER_ACCOUNT, configuredKeeper, impliedCostBps, memoryRegistrationStore, noPauseList, parseKeeperKey, REGISTER_READS, recurringAddress, registerPlan, relayAddress, runRecurring,
  type PlanView, type Registration,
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

/** A plan as `plans(id)` returns it: an open weekly MAG7 plan of WALLET naming the relay (cap 3%). */
const view = (over: Partial<PlanView> = {}): PlanView => ({
  owner: WALLET, start: NOW - 100, end: NOW + 1e7, maxCostBps: 300, index: MAG7, period: 604_800, nextWindow: 0, cancelled: false,
  amount: 25_000_000n, executor: RELAY, keeperFee: 0, remaining: 250_000_000n, ...over,
})

type Call = { functionName: string; args: unknown[] }
/** Answers for the chain reads the keeper makes; each may depend on the call's arguments. */
type Chain = {
  planCount?: bigint; plan?: (id: bigint) => PlanView | null; isDue?: (id: bigint) => boolean; balance?: (a: Address) => bigint
  allowance?: (a: Address) => bigint; committed?: (a: Address) => bigint
  buysPaused?: (index: Address) => boolean; navComplete?: (index: Address) => boolean; code?: (index: Address) => string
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
      case 'buysPaused': return { status: 'success', result: (chain.buysPaused ?? (() => false))(a as Address) }
      case 'navUsdE18': return { status: 'success', result: [1n, 1n, 2n * 10n ** 18n, (chain.navComplete ?? (() => true))(a as Address)] }
      default: return { status: 'failure' }
    }
  }
  return {
    readContract: ({ functionName, args }: Call) => Promise.resolve(
      functionName === 'planCount' ? chain.planCount ?? 0n
        : functionName === 'plans' ? (chain.plan ?? (() => view()))(args[0] as bigint)
          : functionName === 'balanceOf' ? (chain.balance ?? (() => 1_000_000_000n))(args[0] as Address) : 0n),
    multicall: ({ contracts }: { contracts: Call[] }) => Promise.resolve(contracts.map(answer)),
    getCode: ({ address }: { address: Address }) => Promise.resolve((chain.code ?? (() => INDEX_CLONE_CODE))(address)),
    simulateContract: () => Promise.resolve({ request: {} }),
    estimateContractGas: () => Promise.resolve(1_000_000n),
    ...over,
  } as unknown as PublicClient
}
const reg = (key: string): Registration => ({ key, account: WALLET.toLowerCase(), index: MAG7, createdAt: '' })
const regs = (n: number) => Array.from({ length: n }, (_, i) => reg(`plan:${i + 1}`))
const run = (c: PublicClient, over: Partial<Parameters<typeof runRecurring>[0]> = {}) =>
  runRecurring({ client: c, wallet: null, spender: RB, relay: RELAY, now: NOW + 10, registrations: [], operator: KEEPER, clock: () => 0, ...over })
const fakeWallet = (sent: unknown[]) => ({ account: { address: KEEPER }, chain: undefined, writeContract: (r: unknown) => { sent.push(r); return Promise.resolve('0xabc' as const) } })

describe('plan terms', () => {
  test('a plan ends after exactly its buys: 52 weekly, 12 monthly, 365 daily', () => {
    expect(DEFAULT_BUYS).toEqual({ daily: 365, weekly: 52, monthly: 12 })
    expect(planEnd(NOW, 604_800, 52) - NOW).toBe(52 * 604_800)
  })
  test('default cost cap is the fee plus 1.5%, rounded up to 0.5%', () => {
    expect(defaultMaxCostBps(50)).toBe(200)
    expect(defaultMaxCostBps(100)).toBe(250)
    expect(defaultMaxCostBps(60)).toBe(250)
  })
})

describe('registerPlan', () => {
  const go = (over: Partial<Parameters<typeof registerPlan>[0]> = {}, chain: Chain = {}) =>
    registerPlan({ store: memoryRegistrationStore(), client: client(chain), spender: RB, relay: RELAY, id: '7', allowedIndex: stockOnly, now: NOW, wait: () => Promise.resolve(), ...over })
  test('registers an open, funded plan that names the relay and buys a stock index (any wallet: an EOA or a smart wallet)', async () => {
    const store = memoryRegistrationStore()
    expect(await go({ store })).toEqual({ ok: true })
    expect(await go({ store })).toEqual({ ok: true })
    expect([...store.rows.values()]).toEqual([{ key: 'plan:7', account: WALLET.toLowerCase(), index: MAG7, createdAt: new Date(NOW * 1000).toISOString() }])
  })
  test('refuses blocked locations, bad ids, missing or closed plans, another executor, token indexes and empty wallets', async () => {
    expect(await go({ country: 'US' })).toMatchObject({ status: 403 })
    expect(await go({ id: '0' })).toMatchObject({ status: 400 })
    expect(await go({ id: 7 })).toMatchObject({ status: 400 })
    expect(await go({}, { plan: () => view({ owner: ZERO }) })).toMatchObject({ status: 404 })
    expect(await go({}, { plan: () => view({ cancelled: true }) })).toMatchObject({ error: 'This plan has ended.' })
    expect(await go({}, { plan: () => view({ executor: KEEPER }) })).toMatchObject({ status: 400 })
    // a keeper fee means it wasn't made in the app (security review, 12 Dec)
    expect(await go({}, { plan: () => view({ keeperFee: 100_000 }) })).toMatchObject({ status: 400, error: 'Only plans set up in the Inphinity app can be turned on.' })
    expect(await go({}, { plan: () => view({ index: TOKENS }) })).toMatchObject({ error: 'Recurring buys are for stock indexes only.' })
    // spam: a plan in a wallet that can't pay its first buy costs nothing to create, so it isn't registered
    expect(await go({}, { balance: () => 24_999_999n })).toMatchObject({ status: 400, error: "Add the first buy's USDC to your wallet, then try again." })
    // …unless the plan already bought: the app registers in the background, after or during the first buy (12 Dec)
    expect(await go({}, { balance: () => 0n, plan: () => view({ nextWindow: 1 }) })).toEqual({ ok: true })
    // an index that isn't Bankr's standard clone (a future implementation could call the owner's code)
    expect(await go({}, { code: () => '0x6001' })).toMatchObject({ status: 400 })
    // Bankr's API down: "try again", not "stock indexes only" (audit, 12 Dec)
    expect(await go({ allowedIndex: () => Promise.reject(new Error('502')) })).toMatchObject({ status: 503 })
  })
  test('a plan the server\'s node hasn\'t seen yet is read again; a failed read is "try again", not "no such plan"', async () => {
    let reads = 0
    const lagging = () => (++reads < 3 ? view({ owner: ZERO }) : view())
    expect(await go({}, { plan: lagging })).toEqual({ ok: true })
    expect(reads).toBe(3)
    reads = 0
    expect(await go({}, { plan: () => { reads++; return view({ owner: ZERO }) } })).toMatchObject({ status: 404 })
    expect(reads).toBe(1 + REGISTER_READS)
    const failing = client({}, { readContract: () => Promise.reject(new Error('rpc down')) })
    expect(await go({ client: failing })).toMatchObject({ status: 503 })
  })
  test('caps plans per wallet, but an edit at the limit clears the wallet\'s closed plans first', async () => {
    const store = memoryRegistrationStore(Array.from({ length: MAX_PER_ACCOUNT }, (_, i) => reg(`plan:${i + 1}`)))
    expect(await go({ store, id: '9' })).toMatchObject({ status: 429 })
    expect(await go({ store, id: '9' }, { plan: (id) => view({ cancelled: id === 2n }) })).toEqual({ ok: true })
    expect(store.rows.has('plan:2')).toBe(false)
    expect(store.rows.size).toBe(MAX_PER_ACCOUNT)
  })
})

describe('runRecurring', () => {
  test('runs only registered plans, through the relay, with our gas limit', async () => {
    const sims: { address: string; functionName: string; args: unknown[] }[] = []
    const sent: unknown[] = []
    const c = client({ planCount: 9n }, { simulateContract: (x: { address: string; functionName: string; args: unknown[] }) => { sims.push(x); return Promise.resolve({ request: {} }) } })
    const r = await run(c, { wallet: fakeWallet(sent) as never, registrations: [reg('plan:3')] })
    expect(sims.map((s) => [s.address, s.functionName, s.args[0]])).toEqual([[RELAY, 'buyPlan', 3n]]) // plan 3 only, though 9 exist
    expect(r.sent).toEqual([{ id: '3', hash: '0xabc', account: WALLET, key: 'plan:3', periodStart: NOW - 100 }])
    expect((sent[0] as { gas: bigint }).gas).toBe(1_350_000n) // our estimate + 35% (DECISIONS §40)
  })
  test('closed and ended plans are reported so their registrations are removed', async () => {
    const r = await run(client({ planCount: 9n, plan: (id) => view({ cancelled: id === 3n, end: id === 5n ? NOW - 1 : NOW + 1e7 }) }), { registrations: [reg('plan:3'), reg('plan:4'), reg('plan:5')] })
    expect(r.closed.sort()).toEqual(['plan:3', 'plan:5'])
  })
  test('unfunded and under-approved plans are logged for history without a buy; under-approved ones are closed onchain', async () => {
    const sims: string[] = []
    const c = client({
      planCount: 2n, isDue: () => false, balance: () => 1n, allowance: () => 50_000_000n, committed: () => 100_000_000n,
    }, { simulateContract: ({ functionName }: Call) => { sims.push(functionName); return Promise.resolve({ request: {} }) } })
    const r = await run(c, { registrations: [reg('plan:1')] })
    expect(sims).toEqual(['closeUnderApproved']) // no buy simulated
    expect(r.due).toBe(0)
    expect(r.attempts).toEqual([{ key: 'plan:1', account: WALLET, periodStart: NOW - 100, reason: 'UnderApproved' }])
    const r3 = await run(c, { registrations: [reg('plan:1')], wallet: fakeWallet([]) as never })
    expect(r3.closedOnchain).toEqual([{ owner: WALLET, hash: '0xabc' }])
    expect(r3.sent).toEqual([])
    const r2 = await run(client({ planCount: 2n, isDue: () => false, balance: () => 1n }), { registrations: [reg('plan:1')] })
    expect(r2.attempts.map((a) => a.reason)).toEqual(['not enough USDC in the wallet'])
    // logged once per period, not every 15 minutes
    const r4 = await run(client({ planCount: 2n, isDue: () => false, balance: () => 1n }), { registrations: [reg('plan:1')], tries: new Map([[`plan:1:${NOW - 100}`, 1]]) })
    expect(r4.attempts).toEqual([])
  })
  test('unfunded registrations are dropped: never bought, or two periods in a row without USDC (spam recycling $5)', async () => {
    const never = await run(client({ planCount: 1n, isDue: () => false, balance: () => 1n }), { registrations: [reg('plan:1')] })
    expect(never.closed).toEqual(['plan:1'])
    // bought before, one period missed: kept; two missed: dropped
    const W = 604_800
    const oneMissed = await run(client({ planCount: 1n, isDue: () => false, balance: () => 1n, plan: () => view({ start: NOW - 2 * W, nextWindow: 1 }) }), { registrations: [reg('plan:1')] })
    expect(oneMissed.closed).toEqual([])
    const twoMissed = await run(client({ planCount: 1n, isDue: () => false, balance: () => 1n, plan: () => view({ start: NOW - 3 * W, nextWindow: 1 }) }), { registrations: [reg('plan:1')] })
    expect(twoMissed.closed).toEqual(['plan:1'])
  })
  test('one check per index: paused buys, stale prices or a non-standard index skip all its plans without simulating', async () => {
    for (const [chain, why] of [
      [{ buysPaused: () => true }, 'Bankr has paused buys of this index'],
      [{ navComplete: () => false }, 'NavUnavailable: prices not fresh'],
      [{ code: () => '0x6001' }, 'this index is not a standard Bankr index'],
    ] as const) {
      let simulated = 0
      const r = await run(client({ planCount: 3n, ...chain }, { simulateContract: () => { simulated++; return Promise.resolve({ request: {} }) } }), { registrations: regs(3) })
      expect(simulated).toBe(0)
      expect(r.skipped.map((x) => x.why)).toEqual([why, why, why])
      expect(r.attempts).toHaveLength(3)
    }
  })
  test('a lowered approval closes the owner\'s plans even right after a buy this period', async () => {
    const r = await run(client({ planCount: 1n, plan: () => view({ nextWindow: 1 }), allowance: () => 0n, committed: () => 100n }), { registrations: [reg('plan:1')], wallet: fakeWallet([]) as never })
    expect(r.closedOnchain).toEqual([{ owner: WALLET, hash: '0xabc' }])
  })
  test('a plan already bought this period is left alone', async () => {
    const r = await run(client({ planCount: 1n, plan: () => view({ nextWindow: 1 }) }), { registrations: [reg('plan:1')] })
    expect(r.due).toBe(0)
    expect(r.attempts).toEqual([])
  })
  test('without the database: every plan id is a candidate (rotating), only those naming the relay run', async () => {
    const sims: string[] = []
    const c = client({ planCount: 3n, plan: (id) => view({ executor: id === 2n ? KEEPER : RELAY }) }, {
      simulateContract: ({ args }: Call) => { sims.push(String(args[0])); return Promise.resolve({ request: {} }) },
    })
    const r = await run(c, { registrations: null })
    expect(r.fallback).toBe(true)
    expect(sims.sort()).toEqual(['1', '3'])
  })
  test('token indexes are never run, even if registered', async () => {
    const r = await run(client({ planCount: 1n, plan: () => view({ index: TOKENS }) }), { registrations: [reg('plan:1')], allowedIndex: (i) => i.toLowerCase() === MAG7 })
    expect(r.due).toBe(0)
  })
  test('a price refusal is told to that plan only: every other plan on the index is still simulated', async () => {
    const refusal = Object.assign(new Error('x'), { data: { errorName: 'V4TooLittleReceived', args: [1_000n, 994n] } })
    expect(impliedCostBps(refusal, 0)).toBe(60)
    const sims: bigint[] = []
    const c = client({ planCount: 3n, plan: (id) => view({ maxCostBps: id === 3n ? 300 : 50 }) }, {
      simulateContract: ({ args }: Call) => { sims.push(args[0] as bigint); return Promise.reject(Object.assign(new Error('x'), { cause: refusal })) },
    })
    const r = await run(c, { registrations: regs(3), now: NOW - (NOW % 900) + 10 })
    expect(sims.sort()).toEqual([1n, 2n, 3n]) // no shortcut: each plan's own simulation (security review, 12 Dec)
    // 994 of a 1,000-share floor at a 0.5% cap means a cost of about 1.10% against NAV.
    expect(r.attempts.map((a) => friendlyReason(a.reason))).toEqual([
      "today's cost (about 1.10%) is above your 0.50% cost cap",
      "today's cost (about 1.10%) is above your 0.50% cost cap",
      "today's cost (about 3.58%) is above your 3.00% cost cap",
    ])
  })
  test('a plan built to be refused can\'t stall the other plans on its index (security review, 12 Dec, finding 2)', async () => {
    // The attacker's plan 1 (e.g. a much larger amount) is refused at an implied cost of about 2.5% (980 of a 1,000-share
    // floor at a 0.5% cap); the victims' plans 2 and 3 on the same index, with a 2% cap, fill. Before the fix the keeper
    // skipped them without simulating.
    const refusal = Object.assign(new Error('x'), { data: { errorName: 'V4TooLittleReceived', args: [1_000n, 980n] } })
    expect(impliedCostBps(refusal, 50)).toBe(249)
    const sims: bigint[] = []
    const sent: unknown[] = []
    const c = client({ planCount: 3n, plan: (id) => view({ maxCostBps: id === 1n ? 50 : 200, amount: id === 1n ? 10_000_000_000n : 25_000_000n }) }, {
      simulateContract: ({ args }: Call) => {
        sims.push(args[0] as bigint)
        return args[0] === 1n ? Promise.reject(Object.assign(new Error('x'), { cause: refusal })) : Promise.resolve({ request: {} })
      },
    })
    const r = await run(c, { registrations: regs(3), wallet: fakeWallet(sent) as never, now: NOW - (NOW % 900) + 10 })
    expect(sims.sort()).toEqual([1n, 2n, 3n])
    expect(r.sent.map((x) => x.id).sort()).toEqual(['2', '3'])
    expect(r.attempts.map((a) => a.key)).toEqual(['plan:1']) // only the refused plan gets a try
  })
  test('a plan with a keeper fee (not made in the app) is never run, and its registration is dropped', async () => {
    const sims: bigint[] = []
    const c = client({ planCount: 2n, plan: (id) => view({ keeperFee: id === 1n ? 100_000 : 0 }) }, {
      simulateContract: ({ args }: Call) => { sims.push(args[0] as bigint); return Promise.resolve({ request: {} }) },
    })
    const r = await run(c, { registrations: regs(2) })
    expect(sims).toEqual([2n])
    expect(r.closed).toEqual(['plan:1'])
  })
  test('skips a paused wallet', async () => {
    const r = await run(client({ planCount: 1n }), { registrations: [reg('plan:1')], paused: new Set([WALLET.toLowerCase()]) })
    expect(r.skipped.map((s) => s.why)).toEqual(['paused: a real buy from this wallet burned its gas after its simulation passed'])
  })
  test('does not simulate plans whose cap is below the index fee, and tries repeated failures hourly', async () => {
    const c = (seen: string[]) => client({ planCount: 3n, plan: (id) => view({ maxCostBps: id === 2n ? 0 : 300, start: NOW - 3 * 86_400 }) }, {
      simulateContract: ({ args }: Call) => { seen.push(String(args[0])); return Promise.resolve({ request: {} }) },
    })
    const tries = new Map([[`plan:3:${NOW - 3 * 86_400}`, 5]])
    const notHourly = NOW - (NOW % 900) + 900
    const t = Math.floor(notHourly / 900) % 4 === 0 ? notHourly + 900 : notHourly
    const seen: string[] = []
    const r = await run(c(seen), { registrations: regs(3), now: t, feeBps: () => 50, tries })
    expect(seen).toEqual(['1'])
    expect(r.skipped.find((x) => x.id === '2')?.why).toContain('below the index fee')
    expect(r.skipped.find((x) => x.id === '3')?.why).toBe('failed repeatedly this period: trying hourly')
    const again: string[] = []
    await run(c(again), { registrations: regs(3), now: t - (Math.floor(t / 900) % 4) * 900, feeBps: () => 50, tries })
    expect(again.sort()).toEqual(['1', '3'])
  })
  test('the plan scan counts against the time budget, and starts elsewhere each run, so spam cannot starve a plan', async () => {
    let t = 0
    const read: bigint[] = []
    const c = client({ planCount: 10_000n }, {
      multicall: ({ contracts }: { contracts: Call[] }) => {
        t += 10_000
        if (contracts[0]?.functionName === 'plans') read.push(contracts[0].args[0] as bigint)
        return Promise.resolve(contracts.map(() => ({ status: 'failure' })))
      },
    })
    const NOWX = NOW - (NOW % 900)
    const r = await run(c, { registrations: regs(10_000), now: NOWX, clock: () => t, budgetMs: 80_000 })
    expect(r.scanStopped).toBe(true)
    expect(t).toBeLessThanOrEqual(100_000)
    const first = read[0]
    read.length = 0; t = 0
    await run(c, { registrations: regs(10_000), now: NOWX + 900, clock: () => t, budgetMs: 80_000 })
    expect(read[0]).not.toBe(first) // the next run starts its scan somewhere else
  })
  test('buys whose period ends soonest go first, and each run starts a whole batch further on', async () => {
    const NOWX = NOW - (NOW % 900)
    const order = async (now: number) => {
      const seen: string[] = []
      // plan 300's period ends in 3 hours (urgent); the others' in 6 days
      const c = client({ planCount: 300n, plan: (id) => view({ start: id === 300n ? now - 604_800 + 3 * 3600 : now - 86_400, amount: 5_000_000n }) }, {
        simulateContract: ({ args }: Call) => { seen.push(String(args[0])); return Promise.reject(new Error('x')) },
      })
      await run(c, { now, registrations: regs(300) })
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
    const r = await run(client({ planCount: 1n }), { registrations: [reg('plan:1')] })
    expect(r.skipped).toEqual([{ id: '1', why: 'dry run: would buy' }])
    const r2 = await run(client({ planCount: 1n }), { registrations: [reg('plan:1')], operator: null })
    expect(r2.skipped).toEqual([{ id: '1', why: 'dry run: would simulate' }])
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
  test('the deployed addresses are in code and a Vercel variable can\'t override them (security review, 12 Dec)', () => {
    const other = '0x000000000000000000000000000000000000dEaD'
    expect(recurringAddress({ RECURRING_ADDRESS: other })).toBe(RECURRING_BUY)
    expect(relayAddress({ RECURRING_RELAY: other })).toBe(RECURRING_RELAY)
    expect(recurringAddress({})).toBe('0xBbdE50fB1Dc9D8Cd9A00093270359bFff868fb1b')
    expect(relayAddress({})).toBe('0xf2EC0e0b1c36d4bb7A77cB9877597A0E1B4EC4E4')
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
