/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { BLOCK_SECONDS, isAddressText, isNavRange, readNavChange24h, readNavHistory, type NavReads } from './nav'
import { memoBy } from './ratelimit'

const V = '0x0bf9b1d2de9215d8777aa87fc4071079f0f87129' as const
const HEAD = 10_000_000n
const NOW = Date.UTC(2026, 10, 28)
/** A lens whose NAV per token is 1 + (blocks back / 1e6); `gaps` are blocks it cannot price, `fail` blocks that revert. */
const reads = (opts: { gaps?: bigint[]; fail?: bigint[]; asked?: bigint[] } = {}): NavReads => ({
  head: async () => HEAD,
  navUsdE18: async (_v, block) => {
    opts.asked?.push(block)
    if (opts.fail?.includes(block)) throw new Error('missing trie node')
    const per = BigInt(Math.round((1 + Number(HEAD - block) / 1e6) * 1e18))
    return [0n, 0n, per, !opts.gaps?.includes(block)] as const
  },
})

describe('readNavHistory', () => {
  test('hours: 49 points, oldest first, an hour of blocks apart, ending now', async () => {
    const asked: bigint[] = []
    const pts = await readNavHistory(reads({ asked }), V, 'hours', undefined, NOW)
    expect(pts).toHaveLength(49)
    expect(pts[48]).toEqual({ t: NOW, nav: 1 })
    expect(pts[0].t).toBe(NOW - 48 * 3_600_000)
    expect(pts[0].nav).toBeCloseTo(1 + (48 * 3600 / BLOCK_SECONDS) / 1e6, 9)
    expect([...asked].sort((a, b) => Number(a - b))[0]).toBe(HEAD - BigInt(48 * 3600 / BLOCK_SECONDS))
  })
  test('never asks for a block before the index was created', async () => {
    const asked: bigint[] = []
    const pts = await readNavHistory(reads({ asked }), V, 'days', NOW - 15.4 * 86_400_000, NOW)
    expect(pts).toHaveLength(16)
    expect(asked).toHaveLength(16)
    expect(await readNavHistory(reads(), V, 'weeks', NOW - 15.4 * 86_400_000, NOW)).toHaveLength(3)
  })
  test('drops a point the lens could not price, and one whose call fails', async () => {
    const hourAgo = HEAD - BigInt(3600 / BLOCK_SECONDS)
    const twoAgo = HEAD - BigInt(7200 / BLOCK_SECONDS)
    const pts = await readNavHistory(reads({ gaps: [hourAgo], fail: [twoAgo] }), V, 'hours', undefined, NOW)
    expect(pts).toHaveLength(47)
    expect(pts.some((p) => p.t === NOW - 3_600_000 || p.t === NOW - 7_200_000)).toBe(false)
  })
})

describe('readNavChange24h', () => {
  test('percent change between the block 24 hours ago and now, keyed by lowercase address', async () => {
    const out = await readNavChange24h(reads(), [V.toUpperCase().replace('0X', '0x') as typeof V])
    // then = 1 + 43200/1e6 = 1.0432, now = 1 → −4.14%
    expect(out[V]).toBeCloseTo(((1 - 1.0432) / 1.0432) * 100, 6)
  })
  test('no entry when either end is missing', async () => {
    expect(await readNavChange24h(reads({ gaps: [HEAD - 43_200n] }), [V])).toEqual({})
  })
})

test('parameter checks', () => {
  expect(isNavRange('hours') && isNavRange('days') && isNavRange('weeks')).toBe(true)
  expect(isNavRange('minutes')).toBe(false)
  expect(isAddressText(V)).toBe(true)
  expect(isAddressText('0x123')).toBe(false)
  expect(isAddressText(null)).toBe(false)
})

describe('memoBy', () => {
  test('one load per key within the ttl; a failure is not kept; the oldest key is dropped past max', async () => {
    const m = memoBy<number>(1000, 2)
    let n = 0
    expect(await m.get('a', async () => ++n, 0)).toBe(1)
    expect(await m.get('a', async () => ++n, 500)).toBe(1)
    expect(await m.get('a', async () => ++n, 1500)).toBe(2)
    await expect(m.get('b', async () => { throw new Error('x') }, 0)).rejects.toThrow('x')
    await Promise.resolve()
    expect(await m.get('b', async () => 7, 1)).toBe(7)
    await m.get('c', async () => 9, 2)
    expect(await m.get('a', async () => 42, 1600)).toBe(42) // 'a' was the oldest of three and was dropped
  })
})
