/// <reference types="bun" />
/**
 * User-flow fixes of 23 Nov 2026: Bankr's object-shaped block reasons, the PriceStale revert, Portfolio NAV fallback,
 * Feed ordering and call-to-action strength, the gas threshold and the header's market text. No network.
 */
import { describe, expect, test } from 'bun:test'
import { ContractFunctionRevertedError, encodeErrorResult, type Address } from 'viem'
import { BANKR, blockedText, decodeRevert, normaliseStatus, revertAbi } from './bankr.ts'
import { describeRevert, friendlyError, isPriceStale } from './errors.ts'
import { KNOWN_STOCK_INDEXES, mergeIndexes, portfolioTotals, readCachedIndexes, readNavCache, resolveNav, writeCachedIndexes, type LensNav } from './portfolio.ts'
import { capDominant, ctaPlan, diversify, feedFreshness, openTab, storyExposureBps, tabOf } from './feed-order.ts'
import { ethBlocks, feeUsdText } from './funding.ts'
import { marketLine } from './market.ts'

const SNDK = '0xb200000000000000000000397293cb8cda9a10c5'
const AMZN = '0xb200000000000000000000d9192b6b456483c2e8' as Address

describe('index status normaliser', () => {
  test('the Nov 2026 object shape becomes readable text', () => {
    const live = { kind: 'component', components: [{ address: SNDK, symbol: 'SNDKc', state: 'multiplier_changed' }] }
    expect(blockedText(live)).toBe('SNDK multiplier changed')
    const s = normaliseStatus({ buysBlocked: live, sellsBlocked: live, marketOpen: true, navStale: true })
    expect(s).toEqual({ buysBlocked: 'SNDK multiplier changed', sellsBlocked: 'SNDK multiplier changed', marketOpen: true, navStale: true })
  })

  test('the old string | null shape still works', () => {
    expect(normaliseStatus({ buysBlocked: null, sellsBlocked: 'sells_paused', marketOpen: false, navStale: false }))
      .toEqual({ buysBlocked: null, sellsBlocked: 'sells paused', marketOpen: false, navStale: false })
  })

  test('several components, a kind only, and junk never come back as objects', () => {
    expect(blockedText({ components: [{ symbol: 'SNDKc', state: 'paused' }, { symbol: 'MUc', state: 'stale' }] })).toBe('SNDK paused, MU stale')
    expect(blockedText({ kind: 'index_paused' })).toBe('index paused')
    expect(typeof blockedText({})).toBe('string')
    expect(blockedText('')).toBeNull()
    expect(blockedText(undefined)).toBeNull()
    expect(normaliseStatus(undefined)).toEqual({ buysBlocked: null, sellsBlocked: null, marketOpen: true, navStale: false })
  })
})

describe('PriceStale (0x3b36a5b9)', () => {
  const inner = encodeErrorResult({ abi: revertAbi, errorName: 'PriceStale', args: [AMZN] })
  const wrapped = encodeErrorResult({ abi: revertAbi, errorName: 'WrappedError', args: [BANKR.hook, '0x00000000', inner, '0x'] })
  const quoterRevert = encodeErrorResult({ abi: revertAbi, errorName: 'UnexpectedRevertBytes', args: [wrapped] })
  const symbolOf = (t: Address) => (t.toLowerCase() === AMZN ? 'AMZN' : undefined)

  test('the selector is PriceStale(address)', () => {
    expect(inner.slice(0, 10)).toBe('0x3b36a5b9')
  })

  test('unwraps from the quoter revert and names the stock', () => {
    const r = decodeRevert(quoterRevert)
    expect(r?.name).toBe('PriceStale')
    expect(String(r?.args[0]).toLowerCase()).toBe(AMZN)
    const text = describeRevert({ name: 'PriceStale', args: [AMZN] }, { symbolOf, marketOpen: false })
    expect(text).toBe("AMZN's price hasn't updated yet (the US market is closed). Buying and selling resume when prices refresh; you can redeem for the basket now.")
    expect(describeRevert({ name: 'PriceStale', args: [AMZN] }, { marketOpen: true })).toStartWith("One basket stock's price hasn't updated yet. Buying")
  })

  test('friendlyError no longer falls back to the generic text', () => {
    const err = new ContractFunctionRevertedError({ abi: revertAbi, data: quoterRevert, functionName: 'quoteExactInputSingle' })
    expect(isPriceStale(err)).toBe(true)
    expect(friendlyError(err, { symbolOf, marketOpen: false })).toContain("AMZN's price hasn't updated yet")
  })
})

describe('Portfolio NAV fallback', () => {
  const lens = (perShare: bigint, complete: boolean): LensNav => [perShare * 10n, 10n ** 19n, perShare, complete]

  test('a complete lens NAV is live', () => {
    expect(resolveNav({ lens: lens(2n * 10n ** 18n, true) })).toEqual({ navPerShare: 2, status: 'live' })
  })

  test('complete=false with zeros is never $0: API NAV (last known), then cache, then updating', () => {
    const stale = lens(0n, false)
    expect(resolveNav({ lens: stale, api: { navPerShareUsd: 1.9976, navAsOf: '2026-11-23T14:00:00Z' } }))
      .toEqual({ navPerShare: 1.9976, status: 'last-known', asOf: '2026-11-23T14:00:00Z' })
    expect(resolveNav({ lens: stale, api: { navPerShareUsd: null }, cached: { usd: 2.01, at: 5 } })).toEqual({ navPerShare: 2.01, status: 'last-known', asOf: 5 })
    expect(resolveNav({ lens: stale, api: { navPerShareUsd: 0 } })).toEqual({ status: 'updating' })
    expect(resolveNav({})).toEqual({ status: 'updating' })
  })

  test('totals say when values are estimates or missing', () => {
    const t = portfolioTotals([
      { valueUsd: 104.18, nav: { navPerShare: 2, status: 'last-known' } },
      { valueUsd: undefined, nav: { status: 'updating' } },
      { valueUsd: 1, nav: { navPerShare: 1, status: 'live' } },
    ])
    expect(t).toEqual({ investedUsd: 105.18, lastKnown: 1, updating: 1, estimated: true })
    expect(portfolioTotals([{ valueUsd: 1, nav: { navPerShare: 1, status: 'live' } }]).estimated).toBe(false)
  })

  test('the known list and the browser cache back up the API list; bad storage never throws', () => {
    expect(KNOWN_STOCK_INDEXES.map((i) => i.symbol)).toContain('CSUITE')
    const mem = new Map<string, string>()
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
    const extra = { address: '0x00000000000000000000000000000000000000aa' as Address, symbol: 'NEW', name: 'New' }
    writeCachedIndexes(storage, [extra, KNOWN_STOCK_INDEXES[0]])
    const merged = mergeIndexes(readCachedIndexes(storage), KNOWN_STOCK_INDEXES)
    expect(merged.map((i) => i.symbol)).toEqual(['NEW', 'SPACE', 'MAG7', 'CSUITE', 'COMPUTE'])
    const broken = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
    expect(readCachedIndexes(broken)).toEqual([])
    expect(readNavCache(broken)).toEqual({})
    expect(() => writeCachedIndexes(broken, [extra])).not.toThrow()
    mem.set('inphinity.indexes.v1', '{not json')
    expect(readCachedIndexes(storage)).toEqual([])
  })
})

describe('Feed ordering', () => {
  // The live mix of 23 Nov 2026: 27 Google, 5 Meta, 4 NVIDIA, 1 Apple, newest first.
  const stories = [
    ...Array.from({ length: 27 }, (_, i) => ({ id: `g${i}`, src: 'Google', co: 'GOOGLc', t: 1000 - i })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, src: 'Meta', co: 'METAc', t: 900 - i * 50 })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `n${i}`, src: 'NVIDIA', co: 'NVDAc', t: 800 - i * 50 })),
    { id: 'a0', src: 'Apple', co: 'AAPLc', t: 100 },
  ]
  const keys = { source: (s: typeof stories[0]) => s.src, company: (s: typeof stories[0]) => s.co, time: (s: typeof stories[0]) => s.t }

  test('no source holds more than 40% of the first 10 cards, and none repeats back to back while others remain', () => {
    const out = diversify(stories, keys)
    const first = out.slice(0, 10)
    expect(first.filter((s) => s.src === 'Google').length).toBeLessThanOrEqual(4)
    for (let i = 1; i < 10; i++) expect(first[i].src).not.toBe(first[i - 1].src)
    expect(out.length).toBe(stories.length)
    expect(new Set(out.map((s) => s.id)).size).toBe(stories.length)
    expect(out[0].id).toBe('g0') // the newest still leads
  })

  test('when one source is nearly all that is left, its extra cards wait behind "more" (none dropped)', () => {
    // What the user saw on 23 Nov: 16 Google and 2 Meta cards within their interests.
    const few = [...stories.filter((s) => s.src === 'Google').slice(0, 16), ...stories.filter((s) => s.src === 'Meta').slice(0, 2)]
    const { shown, more } = capDominant(diversify(few, keys), (s) => s.src)
    expect(shown.filter((s) => s.src === 'Google').length).toBe(4)
    expect(shown.length).toBe(6)
    expect(more.length).toBe(12)
    expect(more.every((s) => s.src === 'Google')).toBe(true)
    // A balanced feed loses nothing to "more".
    expect(capDominant(diversify(stories, keys), (s) => s.src).shown.length).toBeGreaterThanOrEqual(10)
  })

  test('a single-source feed keeps every story, newest first', () => {
    const only = stories.filter((s) => s.src === 'Google')
    expect(diversify(only, keys).map((s) => s.id)).toEqual(only.map((s) => s.id))
  })
})

describe('Feed call to action', () => {
  const COMPUTE = '0xC0'
  test('close calls and loose fits lead with "Worth knowing"; strong picks keep the solid button', () => {
    expect(ctaPlan([
      { kind: 'buy', index: COMPUTE, confidence: 0.5, exposureBps: 4000 },
      { kind: 'buy', index: COMPUTE, confidence: 0.9, exposureBps: 1500 },
      { kind: 'buy', index: COMPUTE, confidence: 0.9, exposureBps: 3000 },
      { kind: 'create', confidence: 0.4 },
      { kind: 'create', confidence: 0.7 },
      { kind: 'blocked' },
    ])).toEqual([
      { level: 'weak', why: 'close-call' }, { level: 'weak', why: 'low-exposure' }, { level: 'strong' },
      { level: 'weak', why: 'close-call' }, { level: 'strong' }, { level: 'strong' },
    ])
  })

  test('the same index gets a solid Buy at most once per screen', () => {
    const buy = { kind: 'buy', index: COMPUTE, confidence: 0.9, exposureBps: 5000 }
    const other = { kind: 'pass' }
    expect(ctaPlan([buy, other, { ...buy, index: '0xc0' }, other, buy]).map((c) => c.level))
      .toEqual(['strong', 'strong', 'repeat', 'strong', 'strong'])
  })

  test('exposure counts only the companies the story is about', () => {
    const w = { NVDAc: 3000, MUc: 2000, SNDKc: 2000, MSFTc: 1500, GOOGLc: 1500 }
    expect(storyExposureBps(w, { themes: {}, stocks: { GOOGLc: 0.95, AAPLc: 0.2 } })).toBe(1500)
  })

  test('freshness without the job status (older API): from the newest story, alert after a day', () => {
    const now = Date.parse('2026-11-23T14:00:00Z')
    expect(feedFreshness({ items: [], updatedAt: '2026-11-20T18:15:19Z' }, now)).toEqual({
      text: 'Updated 2 days ago', alert: 'The news may be out of date: new stories haven’t arrived for over a day.',
    })
    expect(feedFreshness({ items: [], updatedAt: '2026-11-23T11:00:00Z' }, now)).toEqual({ text: 'Updated 3 hours ago' })
    expect(feedFreshness({ items: [], updatedAt: null }, now).alert).toBeDefined()
  })

  test('freshness with the job status: a quiet spell is not an alert; a stopped or failing job is', () => {
    const now = Date.parse('2026-11-28T21:15:00Z')
    const items = [{ ingestedAt: '2026-11-26T15:15:22Z' }, { ingestedAt: '2026-11-24T22:00:00Z' }, {}]
    // The 28 Nov case: the job runs every 15 minutes, the newest story is two days old.
    expect(feedFreshness({ items, updatedAt: '2026-11-26T15:15:19Z', lastRunAt: '2026-11-28T21:05:00Z', failingSince: null }, now, 'UTC'))
      .toEqual({ text: 'Checked 10 minutes ago · no new stories since 26 Nov' })
    // Story time comes from the items (updatedAt also moves on re-tags).
    expect(feedFreshness({ items: [{ ingestedAt: '2026-11-28T18:00:00Z' }], updatedAt: '2026-11-28T21:00:00Z', lastRunAt: '2026-11-28T21:14:30Z' }, now))
      .toEqual({ text: 'Checked less than a minute ago · newest story 3 hours ago' })
    // Stopped: no run for over an hour.
    expect(feedFreshness({ items, lastRunAt: '2026-11-28T19:00:00Z' }, now, 'UTC')).toEqual({
      text: 'Checked 2 hours ago · no new stories since 26 Nov', alert: 'News checks have stopped, so new stories may be missing.',
    })
    // Failing: runs keep reporting errors.
    expect(feedFreshness({ items, lastRunAt: '2026-11-28T21:05:00Z', failingSince: '2026-11-28T17:00:00Z' }, now, 'UTC').alert)
      .toBe('News checks have hit errors for 4 hours, so some new stories may be missing.')
    // One bad run (under an hour) is not an alert.
    expect(feedFreshness({ items, lastRunAt: '2026-11-28T21:05:00Z', failingSince: '2026-11-28T20:50:00Z' }, now, 'UTC').alert).toBeUndefined()
  })
})

describe('gas and market text', () => {
  test('fee in dollars; low ETH blocks a plain wallet but only warns a smart account', () => {
    expect(ethBlocks({ usdc: false, eth: true }, false)).toBe(true)
    expect(ethBlocks({ usdc: false, eth: true }, true)).toBe(false)
    expect(ethBlocks({ usdc: true, eth: false }, false)).toBe(false)
    expect(feeUsdText(23_000_000_000_000n, 3000)).toBe('about $0.07')
    expect(feeUsdText(1_000_000_000_000n, 3000)).toBe('less than $0.01')
    expect(feeUsdText(1n, undefined)).toBeUndefined()
  })

  test('the header never claims 24/7 trading', () => {
    expect(marketLine(false, { paused: 4, total: 4 })).toBe('US market closed · trading resumes when prices refresh · redeem anytime')
    expect(marketLine(true, { paused: 2, total: 4 })).toBe('US market open · 2 of 4 indexes paused while prices refresh · redeem anytime')
    expect(marketLine(false)).not.toContain('24/7')
  })
})

describe('Feed tabs (DECISIONS §22)', () => {
  test('a solid move goes to Moves; close calls, loose fits and fixable blocks to Maybe; the rest to Just news', () => {
    expect(tabOf({ kind: 'buy', index: '0xa', confidence: 0.9, exposureBps: 6000 })).toBe('move')
    expect(tabOf({ kind: 'create', confidence: 0.7 })).toBe('move')
    expect(tabOf({ kind: 'create' })).toBe('move') // rules only, no AI confidence
    expect(tabOf({ kind: 'buy', index: '0xa', confidence: 0.4, exposureBps: 6000 })).toBe('maybe')
    expect(tabOf({ kind: 'buy', index: '0xa', confidence: 0.9, exposureBps: 2000 })).toBe('maybe')
    expect(tabOf({ kind: 'blocked', fixes: 1 })).toBe('maybe')
    expect(tabOf({ kind: 'blocked', fixes: 0 })).toBe('news')
    expect(tabOf({ kind: 'pass', confidence: 0.6 })).toBe('news')
    expect(tabOf({ kind: 'no-exposure' })).toBe('news')
  })
  test('opens the picked tab, else the first one with cards', () => {
    expect(openTab({ move: 2, maybe: 1, news: 4 }, null)).toBe('move')
    expect(openTab({ move: 0, maybe: 1, news: 4 }, null)).toBe('maybe')
    expect(openTab({ move: 0, maybe: 0, news: 0 }, null)).toBe('move')
    expect(openTab({ move: 2, maybe: 1, news: 4 }, 'news')).toBe('news')
  })
})
