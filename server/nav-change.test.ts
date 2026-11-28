/// <reference types="bun" />
/**
 * /api/nav-change reads the chain only for Bankr stock indexes (security note on PR #50): made-up addresses cost no
 * RPC calls and can't create cache entries.
 */
import { beforeEach, describe, expect, test } from 'bun:test'
import type { Address } from 'viem'
import { handle, KNOWN_RELOAD_MS, resetNavChangeForTests, type Deps } from '../api/nav-change'
import type { NavReads } from '../src/lib/nav'

const A = '0x0bf9b1d2de9215d8777aa87fc4071079f0f87129'
const B = '0x1111111111111111111111111111111111111111'
const JUNK = '0x2222222222222222222222222222222222222222'

/** A fake chain and Bankr list that count every call. */
function fakes(stocks: string[] = [A, B]) {
  const count = { reads: 0, lists: 0, vaults: [] as string[] }
  let t = 1_000_000
  const reads: NavReads = {
    head: () => { count.reads++; return Promise.resolve(100_000n) },
    navUsdE18: (vault: Address, block: bigint) => {
      count.reads++
      count.vaults.push(vault.toLowerCase())
      const perShare = block === 100_000n ? 1_010_000_000_000_000_000n : 1_000_000_000_000_000_000n
      return Promise.resolve([0n, 0n, perShare, true] as const)
    },
  }
  const deps: Deps = {
    listStockIndexes: () => { count.lists++; return Promise.resolve(stocks) },
    reads: () => reads,
    now: () => t,
  }
  return { deps, count, advance: (ms: number) => { t += ms }, setStocks: (s: string[]) => { stocks = s } }
}

const ask = (addresses: string, ip = '7.7.7.7') =>
  new Request(`https://www.inphinity.trade/api/nav-change?addresses=${addresses}`, { headers: { 'x-real-ip': ip } })

beforeEach(() => resetNavChangeForTests())

describe('/api/nav-change', () => {
  test('a known index is read and answered', async () => {
    const f = fakes()
    const res = await handle(ask(A), f.deps)
    expect(res.status).toBe(200)
    const body = await res.json() as { change: Record<string, number> }
    expect(body.change[A]).toBeCloseTo(1, 6)
    expect(f.count.vaults.every((v) => v === A)).toBe(true)
  })

  test('only made-up addresses: no chain read, an empty answer', async () => {
    const f = fakes()
    const junk = Array.from({ length: 40 }, (_, i) => `0x${(i + 1).toString(16).padStart(40, '3')}`).join(',')
    const res = await handle(ask(junk), f.deps)
    expect(res.status).toBe(200)
    expect((await res.json() as { change: object }).change).toEqual({})
    expect(f.count.reads).toBe(0)
  })

  test('junk mixed into a real list is dropped and shares the real list\'s cache entry', async () => {
    const f = fakes()
    await handle(ask(`${A},${B}`), f.deps)
    const before = f.count.reads
    const res = await handle(ask(`${A},${JUNK},${B}`), f.deps)
    const body = await res.json() as { change: Record<string, number> }
    expect(Object.keys(body.change).sort()).toEqual([A, B])
    expect(f.count.reads).toBe(before) // served from the same entry
    expect(f.count.vaults).not.toContain(JUNK)
  })

  test('an unknown address reloads Bankr\'s list at most once a minute, so a new index shows up', async () => {
    const f = fakes([A])
    await handle(ask(B), f.deps)
    expect(f.count.lists).toBe(1)
    await handle(ask(B), f.deps) // within the minute: no reload
    expect(f.count.lists).toBe(1)
    f.setStocks([A, B]) // B is created
    f.advance(KNOWN_RELOAD_MS)
    const body = await (await handle(ask(B), f.deps)).json() as { change: Record<string, number> }
    expect(f.count.lists).toBe(2)
    expect(body.change[B]).toBeCloseTo(1, 6)
  })

  test('Bankr down: 503 (the browser falls back to its own reads), and the failure is not kept', async () => {
    const f = fakes()
    const down = { ...f.deps, listStockIndexes: () => Promise.reject(new Error('bankr 502')) }
    expect((await handle(ask(A), down)).status).toBe(503)
    expect(f.count.reads).toBe(0)
    expect((await handle(ask(A), f.deps)).status).toBe(200)
  })

  test('bad input still gets 400', async () => {
    const f = fakes()
    expect((await handle(ask('nope'), f.deps)).status).toBe(400)
    expect(f.count.lists).toBe(0)
  })
})
