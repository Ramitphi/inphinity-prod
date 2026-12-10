/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { encodeAbiParameters, encodeFunctionData, parseAbi, type Address, type Hex, type PublicClient } from 'viem'
import { BANKR } from './bankr'
import { RECURRING_KEEPER, buildTimeline, decodePlanExtra, defaultMaxCostBps, encodePlanExtra, friendlyReason, newPermission, permissionFromJson, permissionToJson, type RecurringHistory } from './recurring'
import { MAX_PER_ACCOUNT, SMART_WALLET_FACTORIES, memoryPermissionStore, SMART_WALLET_IMPLEMENTATIONS, SMART_WALLET_PROXY_CODE, UNDEPLOYED_TTL_S, checkPermission, configuredKeeper, erc6492Factory, parseKeeperKey, runRecurring, savePermission, smartWalletProblem } from './recurring-server'

const RB = '0x00000000000000000000000000000000000c0de1' as Address
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const WALLET = '0x00000000000000000000000000000000000a11ce' as Address
const NOW = 1_800_000_000

const perm = (over: Partial<Parameters<typeof newPermission>[0]> = {}) =>
  newPermission({ account: WALLET, spender: RB, index: MAG7, amount: 25_000_000n, frequency: 'weekly', maxCostBps: 300, now: NOW, ...over })

/** A client stub: smart-wallet code, a signature check and the reads the scheduler makes. */
function client(over: Partial<Record<string, unknown>> = {}): PublicClient {
  return {
    getCode: () => Promise.resolve(SMART_WALLET_PROXY_CODE), // a deployed Coinbase Smart Wallet
    getStorageAt: () => Promise.resolve(`0x${'0'.repeat(24)}${SMART_WALLET_IMPLEMENTATIONS[0].slice(2).toLowerCase()}`),
    verifyTypedData: () => Promise.resolve(true),
    readContract: ({ functionName }: { functionName: string }) => Promise.resolve(functionName === 'balanceOf' ? 1_000_000_000n : 0n),
    multicall: () => Promise.resolve([]),
    simulateContract: () => Promise.resolve({ request: {} }),
    ...over,
  } as unknown as PublicClient
}

/** A `plans(id)` result: an active weekly MAG7 plan of WALLET (cap 3%, no executor). */
const planTuple = (start = NOW - 100) => ({ status: 'success', result: [WALLET, start, NOW + 1e7, 300, MAG7, 604_800, 0, false, 25_000_000n, '0x0000000000000000000000000000000000000000'] })

describe('plan terms', () => {
  test('extraData round-trips the index, the cap and the executor', () => {
    const x = decodePlanExtra(encodePlanExtra(MAG7, 300))
    expect([x.index.toLowerCase(), x.maxCostBps, x.executor]).toEqual([MAG7, 300, '0x0000000000000000000000000000000000000000'])
    const keeper = '0x000000000000000000000000000000000000b0b0'
    expect(decodePlanExtra(encodePlanExtra(MAG7, 250, keeper)).executor.toLowerCase()).toBe(keeper)
  })
  test('a new permission is USDC, one buy per period, for a year', () => {
    const p = perm({ frequency: 'daily' })
    expect(p.token).toBe(BANKR.usdc)
    expect(p.period).toBe(86_400)
    expect(p.end - p.start).toBe(365 * 86_400)
    expect(permissionFromJson(permissionToJson(p))).toEqual(p)
  })
  test('default cost cap is the fee plus 1.5%, rounded up to 0.5%', () => {
    expect(defaultMaxCostBps(50)).toBe(200)
    expect(defaultMaxCostBps(100)).toBe(250)
    expect(defaultMaxCostBps(60)).toBe(250)
  })
  test('checkPermission refuses what the contract or the app would', () => {
    expect(checkPermission(perm(), RB, NOW)).toBeNull()
    expect(checkPermission({ ...perm(), spender: WALLET }, RB, NOW)).toContain('another spender')
    expect(checkPermission({ ...perm(), token: MAG7 }, RB, NOW)).toContain('USDC')
    expect(checkPermission(perm({ amount: 4_990_000n }), RB, NOW)).toContain('between 5 and 10,000')
    expect(checkPermission(perm({ amount: 20_000_000_000n }), RB, NOW)).toContain('between 5 and 10,000')
    expect(checkPermission({ ...perm(), period: 3_600 }, RB, NOW)).toContain('daily, weekly or monthly')
    expect(checkPermission(perm({ maxCostBps: 1_500 }), RB, NOW)).toContain('above 10%')
    expect(checkPermission(perm(), RB, NOW + 400 * 86_400)).toContain('start or end')
  })
})

describe('savePermission', () => {
  const body = (p = perm()) => ({ permission: permissionToJson(p), signature: '0x1234' as Hex })

  test('stores a valid permission once', async () => {
    const store = memoryPermissionStore()
    expect(await savePermission({ store, client: client(), spender: RB, body: body(), now: NOW })).toEqual({ ok: true })
    expect(await savePermission({ store, client: client(), spender: RB, body: body(), now: NOW })).toEqual({ ok: true })
    expect(store.rows.size).toBe(1)
  })
  test('refuses blocked locations, plain wallets and bad signatures', async () => {
    const store = memoryPermissionStore()
    expect(await savePermission({ store, client: client(), spender: RB, body: body(), now: NOW, country: 'US' })).toMatchObject({ ok: false, status: 403 })
    expect(await savePermission({ store, client: client({ getCode: () => Promise.resolve(undefined) }), spender: RB, body: body(), now: NOW })).toMatchObject({ ok: false, status: 400 })
    expect(await savePermission({ store, client: client({ verifyTypedData: () => Promise.resolve(false) }), spender: RB, body: body(), now: NOW })).toMatchObject({ ok: false, status: 400 })
    expect(store.rows.size).toBe(0)
  })
  const createCall = encodeFunctionData({ abi: parseAbi(['function createAccount(bytes[] owners, uint256 nonce)']), args: [['0x1234'], 0n] })
  const sig6492 = (factory: Address) =>
    `${encodeAbiParameters([{ type: 'address' }, { type: 'bytes' }, { type: 'bytes' }], [factory, createCall, '0x5678'])}${'6492'.repeat(16)}` as Hex
  // getAddress(owners, nonce) on the factory gives this wallet; balanceOf gives 1,000 USDC.
  const undeployed = (predicted: Address = WALLET) => client({
    getCode: () => Promise.resolve(undefined),
    readContract: ({ functionName }: { functionName: string }) => Promise.resolve(functionName === 'getAddress' ? predicted : 1_000_000_000n),
  })
  test('accepts an undeployed Coinbase Smart Wallet with an ERC-6492 signature', async () => {
    const sig = sig6492(SMART_WALLET_FACTORIES[0] as Address)
    expect(erc6492Factory(sig)?.toLowerCase()).toBe(SMART_WALLET_FACTORIES[0].toLowerCase())
    const r = await savePermission({ store: memoryPermissionStore(), client: undeployed(), spender: RB, body: { ...body(), signature: sig }, now: NOW })
    expect(r).toEqual({ ok: true })
  })
  test('refuses an undeployed wallet whose factory call gives another address', async () => {
    const r = await savePermission({ store: memoryPermissionStore(), client: undeployed('0x0000000000000000000000000000000000000bad'), spender: RB, body: { ...body(), signature: sig6492(SMART_WALLET_FACTORIES[0] as Address) }, now: NOW })
    expect(r).toMatchObject({ ok: false, status: 400 })
  })
  test('refuses a deployed contract that is not a Coinbase Smart Wallet, or an unknown version of one', async () => {
    expect(await smartWalletProblem(client({ getCode: () => Promise.resolve('0x6001') }), WALLET, null)).toBe('not a Coinbase Smart Wallet')
    expect(await smartWalletProblem(client({ getStorageAt: () => Promise.resolve(`0x${'0'.repeat(63)}1`) }), WALLET, null)).toBe('an unknown Coinbase Smart Wallet version')
    expect(await smartWalletProblem(client(), WALLET, null)).toBeNull()
    const r = await savePermission({ store: memoryPermissionStore(), client: client({ getCode: () => Promise.resolve('0x6001') }), spender: RB, body: body(), now: NOW })
    expect(r).toMatchObject({ ok: false, status: 400 })
  })
  test('refuses an undeployed wallet from any other factory (free spam wallets)', async () => {
    const sig = sig6492('0x00000000000000000000000000000000deadbeef')
    const r = await savePermission({ store: memoryPermissionStore(), client: undeployed(), spender: RB, body: { ...body(), signature: sig }, now: NOW })
    expect(r).toMatchObject({ ok: false, status: 400 })
  })
  test('refuses a wallet that cannot pay the first buy', async () => {
    const r = await savePermission({ store: memoryPermissionStore(), client: client({ readContract: () => Promise.resolve(24_999_999n) }), spender: RB, body: body(), now: NOW })
    expect(r).toMatchObject({ ok: false, status: 400 })
  })
  test('caps plans per wallet', async () => {
    const store = memoryPermissionStore()
    for (let i = 0; i < MAX_PER_ACCOUNT; i++) await savePermission({ store, client: client(), spender: RB, body: body(perm({ salt: BigInt(i) })), now: NOW })
    expect(await savePermission({ store, client: client(), spender: RB, body: body(perm({ salt: 99n })), now: NOW })).toMatchObject({ ok: false, status: 429 })
  })
})

describe('runRecurring', () => {
  test('sends due plans and unspent permissions, prunes revoked ones, skips failing simulations', async () => {
    const live = perm({ salt: 1n })
    const revoked = perm({ salt: 2n })
    const store = memoryPermissionStore([live, revoked].map((p) => ({ permission: permissionToJson(p), signature: '0x12' as Hex, createdAt: '' })))
    const sent: unknown[] = []
    const c = client({
      readContract: () => Promise.resolve(2n), // planCount
      multicall: ({ contracts }: { contracts: { functionName: string; args: unknown[] }[] }) => Promise.resolve(contracts.map((x) => {
        if (x.functionName === 'isDue') return { status: 'success', result: x.args[0] === 1n }
        if (x.functionName === 'plans') return { status: 'success', result: [WALLET, NOW - 100, NOW + 1e7, 300, MAG7, 604_800, 0, false, 25_000_000n, WALLET] }
        if (x.functionName === 'isRevoked') return { status: 'success', result: (x.args[0] as { salt: bigint }).salt === 2n }
        if (x.functionName === 'balanceOf') return { status: 'success', result: 1_000_000_000n }
        return { status: 'success', result: { start: NOW, end: NOW + 604_800, spend: 0n } }
      })),
      simulateContract: ({ functionName }: { functionName: string }) => functionName === 'buyPlan'
        ? Promise.reject(Object.assign(new Error('x'), { shortMessage: 'NavUnavailable' }))
        : Promise.resolve({ request: { functionName } }),
      estimateContractGas: () => Promise.resolve(1_000_000n),
    })
    const wallet = { account: { address: WALLET }, chain: undefined, writeContract: (r: unknown) => { sent.push(r); return Promise.resolve('0xabc' as Hex) } }
    const report = await runRecurring({ client: c, wallet: wallet as never, permissions: store, spender: RB, now: NOW + 10 })
    expect(report.due).toBe(2) // plan 1 and the live permission
    expect(report.pruned).toBe(1)
    expect(report.sent.map((x) => [x.kind, x.hash])).toEqual([['permission', '0xabc']])
    expect((sent[0] as { gas: bigint }).gas).toBe(1_350_000n) // our estimate + 35% (DECISIONS §40), not the wallet's
    expect(report.skipped).toEqual([{ kind: 'plan', id: '1', why: 'NavUnavailable' }])
    // The failed try is filed for Portfolio's history under the plan and its current period.
    expect(report.attempts).toEqual([{ key: 'plan:1', account: WALLET, periodStart: NOW - 100, reason: 'NavUnavailable' }])
    expect(store.rows.size).toBe(1)
  })
  test('a dry run sends nothing', async () => {
    const report = await runRecurring({
      client: client({
        readContract: () => Promise.resolve(1n),
        multicall: ({ contracts }: { contracts: { functionName: string }[] }) => Promise.resolve(contracts.map((x) => (x.functionName === 'plans' ? planTuple() : { status: 'success', result: true }))),
      }),
      wallet: null, permissions: null, spender: RB, now: NOW,
    })
    expect(report.sent).toEqual([])
    expect(report.skipped).toEqual([{ kind: 'plan', id: '1', why: 'dry run: would buy' }])
  })
  test('skips unfunded permissions, prunes week-old undeployed wallets, keeps a time budget and rotates', async () => {
    const funded = perm({ salt: 1n, account: '0x0000000000000000000000000000000000000001' })
    const empty = perm({ salt: 2n, account: '0x0000000000000000000000000000000000000002' })
    const ghost = perm({ salt: 3n, account: '0x0000000000000000000000000000000000000003' })
    const at = (p: typeof funded, created: number) => ({ permission: permissionToJson(p), signature: '0x12' as Hex, createdAt: new Date(created * 1000).toISOString() })
    const store = memoryPermissionStore([at(funded, NOW), at(empty, NOW), at(ghost, NOW - UNDEPLOYED_TTL_S - 1)])
    const simulated: string[] = []
    let t = 0
    const c = client({
      readContract: () => Promise.resolve(4n), // planCount
      getCode: ({ address }: { address: Address }) => Promise.resolve(address === ghost.account ? undefined : SMART_WALLET_PROXY_CODE),
      multicall: ({ contracts }: { contracts: { functionName: string; args: unknown[] }[] }) => Promise.resolve(contracts.map((x) => {
        if (x.functionName === 'isDue') return { status: 'success', result: true }
        if (x.functionName === 'plans') return planTuple(NOW - 3 * 86_400) // its period began 3 days ago: outside the executor window
        if (x.functionName === 'isRevoked') return { status: 'success', result: false }
        if (x.functionName === 'balanceOf') return { status: 'success', result: x.args[0] === empty.account ? 0n : 1_000_000_000n }
        return { status: 'success', result: { start: NOW, end: NOW + 604_800, spend: 0n } }
      })),
      simulateContract: ({ functionName, args }: { functionName: string; args: unknown[] }) => {
        simulated.push(functionName === 'buyPlan' ? `plan ${String(args[0])}` : 'permission'); t += 40_000
        return Promise.reject(new Error('x'))
      },
    })
    const report = await runRecurring({ client: c, wallet: null, permissions: store, spender: RB, now: NOW + 900, budgetMs: 90_000, clock: () => t })
    expect(report.pruned).toBe(1) // the week-old undeployed wallet
    expect(report.due).toBe(5) // 4 plans and the funded permission; the empty wallet is never simulated
    expect(simulated).toHaveLength(3) // 40 s each against a 90 s budget
    expect(simulated[0]).toBe('permission') // its period started 15 minutes ago: inside the executor window, so first
    expect(report.skipped.filter((x) => x.why === 'run limit; next run')).toHaveLength(2)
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
    expect(friendlyReason('something else')).toBe('the buy could not run')
  })
})

describe('runRecurring order', () => {
  test('plans inside their executor window go first, and each run starts a whole batch further on', async () => {
    const NOWX = 1_800_000_000 - (1_800_000_000 % 900) // a run boundary
    const order = async (now: number) => {
      const seen: string[] = []
      const c = client({
        readContract: () => Promise.resolve(300n), // planCount
        multicall: ({ contracts }: { contracts: { functionName: string; args: unknown[] }[] }) => Promise.resolve(contracts.map((x) => {
          if (x.functionName === 'isDue') return { status: 'success', result: true }
          // plan 300 started its period 10 minutes ago (inside the window); the others a day ago
          const id = x.args[0] as bigint
          return { status: 'success', result: [WALLET, id === 300n ? now - 600 : now - 86_400 - 1, now + 1e7, 300, MAG7, 604_800, 0, false, 5_000_000n, WALLET] }
        })),
        simulateContract: ({ args }: { args: unknown[] }) => { seen.push(String(args[0])); return Promise.reject(new Error('x')) },
      })
      await runRecurring({ client: c, wallet: null, permissions: null, spender: RB, now, clock: () => 0 })
      return seen
    }
    const a = await order(NOWX)
    expect(a[0]).toBe('300') // in its window: first
    expect(a).toHaveLength(120)
    const b = await order(NOWX + 900)
    // the next run starts 120 jobs further on among the other 299
    const idx = (s: string) => Number(s) - 1
    expect((idx(b[1]) - idx(a[1]) + 299) % 299).toBe(120)
  })
})

describe('runRecurring safety', () => {
  test('skips paused wallets, and permissions whose wallet is no longer a Coinbase Smart Wallet', async () => {
    const ok = perm({ salt: 1n, account: '0x0000000000000000000000000000000000000001' })
    const paused = perm({ salt: 2n, account: '0x0000000000000000000000000000000000000002' })
    const upgraded = perm({ salt: 3n, account: '0x0000000000000000000000000000000000000003' })
    const store = memoryPermissionStore([ok, paused, upgraded].map((p) => ({ permission: permissionToJson(p), signature: '0x12' as Hex, createdAt: '' })))
    const simulated: string[] = []
    const c = client({
      readContract: () => Promise.resolve(0n), // no approval plans
      getStorageAt: ({ address }: { address: Address }) => Promise.resolve(address === upgraded.account ? `0x${'0'.repeat(63)}9` : `0x${'0'.repeat(24)}${SMART_WALLET_IMPLEMENTATIONS[0].slice(2).toLowerCase()}`),
      multicall: ({ contracts }: { contracts: { functionName: string }[] }) => Promise.resolve(contracts.map((x) => {
        if (x.functionName === 'isRevoked') return { status: 'success', result: false }
        if (x.functionName === 'balanceOf') return { status: 'success', result: 1_000_000_000n }
        return { status: 'success', result: { start: NOW, end: NOW + 604_800, spend: 0n } }
      })),
      simulateContract: ({ args }: { args: unknown[] }) => { simulated.push((args[0] as { account: string }).account); return Promise.resolve({ request: {} }) },
    })
    const report = await runRecurring({ client: c, wallet: null, permissions: store, spender: RB, now: NOW + 10, paused: new Set([paused.account.toLowerCase()]) })
    expect(simulated).toEqual([ok.account])
    const whys = report.skipped.map((x) => x.why)
    expect(whys).toContain('paused: a real buy from this wallet failed after its simulation passed')
    expect(whys).toContain('an unknown Coinbase Smart Wallet version')
  })
})

describe('runRecurring hardening', () => {
  const plansClient = (over: Partial<Record<string, unknown>> = {}, simulated: string[] = []) => client({
    readContract: () => Promise.resolve(3n), // planCount
    multicall: ({ contracts }: { contracts: { functionName: string; args: unknown[] }[] }) => Promise.resolve(contracts.map((x) => {
      if (x.functionName === 'isDue') return { status: 'success', result: true }
      const id = x.args[0] as bigint
      // plan 1: cap 3% (fine), plan 2: cap 0% (can never fill), plan 3: cap 3% but failed 5 times this period
      return { status: 'success', result: [WALLET, NOW - 3 * 86_400, NOW + 1e7, id === 2n ? 0 : 300, MAG7, 604_800, 0, false, 25_000_000n, WALLET] }
    })),
    simulateContract: ({ args }: { args: unknown[] }) => { simulated.push(String(args[0])); return Promise.resolve({ request: {} }) },
    ...over,
  })
  test('does not simulate plans whose cap is below the index fee, and tries repeated failures hourly', async () => {
    const simulated: string[] = []
    const tries = new Map([[`plan:3:${NOW - 3 * 86_400}`, 5]])
    const notHourly = NOW - (NOW % 900) + 900 // a run whose index isn't a multiple of 4…
    const t = Math.floor(notHourly / 900) % 4 === 0 ? notHourly + 900 : notHourly
    const r = await runRecurring({ client: plansClient({}, simulated), wallet: null, permissions: null, spender: RB, now: t, feeBps: () => 50, tries })
    expect(simulated).toEqual(['1'])
    expect(r.skipped.find((x) => x.id === '2')?.why).toContain('below the index fee')
    expect(r.skipped.find((x) => x.id === '3')?.why).toBe('failed repeatedly this period: trying hourly')
    const hourly = t - (Math.floor(t / 900) % 4) * 900 // …and one that is: plan 3 is tried again
    const again: string[] = []
    await runRecurring({ client: plansClient({}, again), wallet: null, permissions: null, spender: RB, now: hourly, feeBps: () => 50, tries })
    expect(again).toEqual(['1', '3'])
  })
  test('the plan scan counts against the time budget: a huge plan list cannot stop a run', async () => {
    let t = 0
    const c = plansClient({
      readContract: () => Promise.resolve(1_000_000n), // a million plans
      multicall: ({ contracts }: { contracts: unknown[] }) => { t += 10_000; return Promise.resolve(contracts.map(() => ({ status: 'failure' }))) },
    })
    const r = await runRecurring({ client: c, wallet: null, permissions: null, spender: RB, now: NOW, clock: () => t, budgetMs: 80_000 })
    expect(r.scanStopped).toBe(true)
    expect(t).toBeLessThanOrEqual(90_000) // stopped after ~8 round trips, not 4,000
  })
  test('reads only the plan ids it is given', async () => {
    const asked: bigint[] = []
    const c = plansClient({ multicall: ({ contracts }: { contracts: { args: unknown[] }[] }) => { contracts.forEach((x) => asked.push(x.args[0] as bigint)); return Promise.resolve([]) } })
    await runRecurring({ client: c, wallet: null, permissions: null, spender: RB, now: NOW, planIds: () => [7n, 9n] })
    expect([...new Set(asked)]).toEqual([7n, 9n])
  })
  test('a tampered stored permission is dropped, never simulated or sent', async () => {
    const real = perm({ salt: 1n })
    const tampered = { ...permissionToJson(perm({ salt: 2n })), allowance: '9000000000' } // someone raised the amount in the database
    const foreign = { ...permissionToJson(perm({ salt: 3n })), spender: '0x0000000000000000000000000000000000000bad' as Address }
    const store = memoryPermissionStore([real, null, null].map((p, i) => ({
      permission: p ? permissionToJson(p) : i === 1 ? tampered : foreign, signature: '0x12' as Hex, createdAt: '',
    })))
    const simulated: string[] = []
    const c = client({
      readContract: () => Promise.resolve(0n),
      // the real one's signature checks out; the tampered one's doesn't (its terms no longer match what was signed)
      verifyTypedData: ({ message }: { message: { salt: bigint } }) => Promise.resolve(message.salt === 1n),
      multicall: ({ contracts }: { contracts: { functionName: string }[] }) => Promise.resolve(contracts.map((x) => {
        if (x.functionName === 'isRevoked' || x.functionName === 'isApproved') return { status: 'success', result: false }
        if (x.functionName === 'balanceOf') return { status: 'success', result: 1_000_000_000_000n }
        return { status: 'success', result: { start: NOW, end: NOW + 604_800, spend: 0n } }
      })),
      simulateContract: ({ args }: { args: unknown[] }) => { simulated.push(String((args[0] as { salt: bigint }).salt)); return Promise.resolve({ request: {} }) },
    })
    const r = await runRecurring({ client: c, wallet: null, permissions: store, spender: RB, now: NOW + 10 })
    expect(simulated).toEqual(['1'])
    expect(r.pruned).toBe(2)
    expect(store.rows.size).toBe(1)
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
})

