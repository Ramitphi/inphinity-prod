/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import type { Address, Hex, PublicClient } from 'viem'
import { BANKR } from './bankr'
import { decodePlanExtra, defaultMaxCostBps, encodePlanExtra, newPermission, permissionFromJson, permissionToJson } from './recurring'
import { MAX_PER_ACCOUNT, PERMISSIONS_KEY, checkPermission, runRecurring, savePermission } from './recurring-server'
import { memoryStore } from './store'

const RB = '0x00000000000000000000000000000000000c0de1' as Address
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const WALLET = '0x00000000000000000000000000000000000a11ce' as Address
const NOW = 1_800_000_000

const perm = (over: Partial<Parameters<typeof newPermission>[0]> = {}) =>
  newPermission({ account: WALLET, spender: RB, index: MAG7, amount: 25_000_000n, frequency: 'weekly', maxCostBps: 300, now: NOW, ...over })

/** A client stub: smart-wallet code, a signature check and the reads the scheduler makes. */
function client(over: Partial<Record<string, unknown>> = {}): PublicClient {
  return {
    getCode: () => Promise.resolve('0x6001'),
    verifyTypedData: () => Promise.resolve(true),
    readContract: () => Promise.resolve(0n),
    multicall: () => Promise.resolve([]),
    simulateContract: () => Promise.resolve({ request: {} }),
    ...over,
  } as unknown as PublicClient
}

describe('plan terms', () => {
  test('extraData round-trips the index and the cap', () => {
    const x = decodePlanExtra(encodePlanExtra(MAG7, 300))
    expect([x.index.toLowerCase(), x.maxCostBps]).toEqual([MAG7, 300])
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
    const store = memoryStore()
    expect(await savePermission({ store, client: client(), spender: RB, body: body(), now: NOW })).toEqual({ ok: true })
    expect(await savePermission({ store, client: client(), spender: RB, body: body(), now: NOW })).toEqual({ ok: true })
    expect((store.data[PERMISSIONS_KEY] as { items: unknown[] }).items).toHaveLength(1)
  })
  test('refuses blocked locations, plain wallets and bad signatures', async () => {
    const store = memoryStore()
    expect(await savePermission({ store, client: client(), spender: RB, body: body(), now: NOW, country: 'US' })).toMatchObject({ ok: false, status: 403 })
    expect(await savePermission({ store, client: client({ getCode: () => Promise.resolve(undefined) }), spender: RB, body: body(), now: NOW })).toMatchObject({ ok: false, status: 400 })
    expect(await savePermission({ store, client: client({ verifyTypedData: () => Promise.resolve(false) }), spender: RB, body: body(), now: NOW })).toMatchObject({ ok: false, status: 400 })
    expect(store.data[PERMISSIONS_KEY]).toBeUndefined()
  })
  test('accepts an undeployed smart wallet with an ERC-6492 signature', async () => {
    const sig = `0x00${'6492'.repeat(16)}` as Hex
    const r = await savePermission({ store: memoryStore(), client: client({ getCode: () => Promise.resolve(undefined) }), spender: RB, body: { ...body(), signature: sig }, now: NOW })
    expect(r).toEqual({ ok: true })
  })
  test('caps plans per wallet', async () => {
    const store = memoryStore()
    for (let i = 0; i < MAX_PER_ACCOUNT; i++) await savePermission({ store, client: client(), spender: RB, body: body(perm({ salt: BigInt(i) })), now: NOW })
    expect(await savePermission({ store, client: client(), spender: RB, body: body(perm({ salt: 99n })), now: NOW })).toMatchObject({ ok: false, status: 429 })
  })
})

describe('runRecurring', () => {
  test('sends due plans and unspent permissions, prunes revoked ones, skips failing simulations', async () => {
    const live = perm({ salt: 1n })
    const revoked = perm({ salt: 2n })
    const store = memoryStore({ [PERMISSIONS_KEY]: { items: [live, revoked].map((p) => ({ permission: permissionToJson(p), signature: '0x12', createdAt: '' })) } })
    const sent: unknown[] = []
    const c = client({
      readContract: () => Promise.resolve(2n), // planCount
      multicall: ({ contracts }: { contracts: { functionName: string; args: unknown[] }[] }) => Promise.resolve(contracts.map((x) => {
        if (x.functionName === 'isDue') return { status: 'success', result: x.args[0] === 1n }
        if (x.functionName === 'isRevoked') return { status: 'success', result: (x.args[0] as { salt: bigint }).salt === 2n }
        return { status: 'success', result: { start: NOW, end: NOW + 604_800, spend: 0n } }
      })),
      simulateContract: ({ functionName }: { functionName: string }) => functionName === 'buyPlan'
        ? Promise.reject(Object.assign(new Error('x'), { shortMessage: 'NavUnavailable' }))
        : Promise.resolve({ request: { functionName } }),
      estimateContractGas: () => Promise.resolve(1_000_000n),
    })
    const wallet = { account: { address: WALLET }, chain: undefined, writeContract: (r: unknown) => { sent.push(r); return Promise.resolve('0xabc' as Hex) } }
    const report = await runRecurring({ client: c, wallet: wallet as never, store, spender: RB, now: NOW + 10 })
    expect(report.due).toBe(2) // plan 1 and the live permission
    expect(report.pruned).toBe(1)
    expect(report.sent.map((x) => [x.kind, x.hash])).toEqual([['permission', '0xabc']])
    expect((sent[0] as { gas: bigint }).gas).toBe(1_350_000n) // our estimate + 35% (DECISIONS §40), not the wallet's
    expect(report.skipped).toEqual([{ kind: 'plan', id: '1', why: 'NavUnavailable' }])
    expect((store.data[PERMISSIONS_KEY] as { items: unknown[] }).items).toHaveLength(1)
  })
  test('a dry run sends nothing', async () => {
    const report = await runRecurring({
      client: client({ readContract: () => Promise.resolve(1n), multicall: () => Promise.resolve([{ status: 'success', result: true }]) }),
      wallet: null, store: null, spender: RB, now: NOW,
    })
    expect(report.sent).toEqual([])
    expect(report.skipped).toEqual([{ kind: 'plan', id: '1', why: 'dry run: would buy' }])
  })
})
