/// <reference types="bun" />
/**
 * AI picks within the rules (src/lib/recommend.ts, src/lib/recommend-server.ts): options are rule-keeping, the
 * model's choice is re-checked, the cache key round-trips, and the server respects its spend cap. No network.
 */
import { describe, expect, test } from 'bun:test'
import { DEFAULT_MANDATE, THEME_IDS, UNIVERSE, type Basket, type Mandate, type Signal } from './mandate.ts'
import { applyPick, candidates, canonicalMandate, mandateKey, parseMandateKey, parsePick, pickRequest, type Pick } from './recommend.ts'
import { MAX_ASK, estimatePerCall, picksFor } from './recommend-server.ts'
import { memoryStore, KEYS } from './store.ts'
import type { NewsItem } from './news.ts'
import type { PicksResponse } from './recommend-server.ts'

const M: Mandate = { interests: ['ai-chips', 'memory', 'ai-software'], exclude: ['TSLAc'], maxWeightBps: 3000, amountUsd: 50 }
const COMPUTE: Basket = { address: '0xC0', symbol: 'COMPUTE', name: 'Compute Buildout', weights: { NVDAc: 3000, MUc: 2000, SNDKc: 2000, MSFTc: 1500, GOOGLc: 1500 } }
const SPACE: Basket = { address: '0x5P', symbol: 'SPACE', name: 'Space', weights: { SPCXc: 4000, TSLAc: 2000, NVDAc: 2000, GOOGLc: 2000 } }
const MAG7: Basket = { address: '0xM7', symbol: 'MAG7', name: 'Mag 7', weights: { AAPLc: 1500, AMZNc: 1500, GOOGLc: 1400, METAc: 1400, MSFTc: 1400, NVDAc: 1400, TSLAc: 1400 } }
const NVDA_ONLY: Signal = { themes: { 'ai-chips': 0.95 }, stocks: { NVDAc: 0.98 } }
const MEMORY: Signal = { themes: { memory: 0.95 }, stocks: { MUc: 0.95, SNDKc: 0.9, METAc: 0.6, PLTRc: 0.55, TSLAc: 0.8 } }
const pick = (choice: string, include: Record<string, number> = {}, confidence = 0.8): Pick => ({ choice, confidence, probabilities: { [choice]: confidence, skip: 0.1 }, include })

describe('options', () => {
  test('a one-company story is offered compliant indexes that hold the company, never one that breaks a rule', () => {
    const o = candidates(NVDA_ONLY, M, [COMPUTE, SPACE, MAG7])!
    expect(o.list.map((c) => c.id)).toEqual(['buy:0xc0', 'skip']) // SPACE and MAG7 hold TSLA (excluded); one name can't make a new index
  })

  test('a new basket is offered when two or more companies fit; excluded stocks never appear in it', () => {
    const o = candidates(MEMORY, M, [COMPUTE])!
    const create = o.list.find((c) => c.kind === 'create')
    expect(create?.kind === 'create' && Object.keys(create.weights).sort()).toEqual(['METAc', 'MUc', 'PLTRc', 'SNDKc'])
    expect(o.list.map((c) => c.id)).toEqual(['buy:0xc0', 'create', 'skip'])
  })

  test('off-interest and no-stock stories never reach the model', () => {
    expect(candidates({ themes: { space: 0.9 }, stocks: { SPCXc: 0.9 } }, M, [SPACE])).toBeNull()
    expect(candidates({ themes: { memory: 0.9 }, stocks: {} }, M, [COMPUTE])).toBeNull()
  })

  test('the request describes each option and the person in plain words', () => {
    const o = candidates(MEMORY, M, [COMPUTE])!
    const r = pickRequest({ headline: 'HBM deals', summary: 's' }, M, o)
    const action = r.questions.action as { criteria: Record<string, string> }
    expect(Object.keys(action.criteria)).toEqual(['buy:0xc0', 'create', 'skip'])
    expect(action.criteria.create).toContain('more than this person\'s usual $50 bet')
    expect(r.state).toContain('Never holds: Tesla')
    expect(Object.keys(r.questions).filter((k) => k.startsWith('include_')).sort()).toEqual(['include_METAc', 'include_MUc', 'include_PLTRc', 'include_SNDKc'])
  })
})

describe('applying a pick', () => {
  test('buy: the chosen index, with how sure the AI was and the runner-up', () => {
    const p = applyPick({ ...pick('buy:0xc0'), probabilities: { 'buy:0xc0': 0.8, skip: 0.15 } }, NVDA_ONLY, M, [COMPUTE])
    expect(p.kind).toBe('buy')
    expect(p.kind === 'buy' && p.index.symbol).toBe('COMPUTE')
    expect(p.kind === 'buy' && p.ai).toEqual({ confidence: 0.8, options: 2, runnerUp: 'do nothing' })
  })

  test('create: the model drops a company it scores low; the cap still holds; never-hold stocks stay out', () => {
    const m40 = { ...M, maxWeightBps: 4000 }
    const p = applyPick(pick('create', { MUc: 0.95, SNDKc: 0.9, METAc: 0.1, PLTRc: 0.7, TSLAc: 1 }), MEMORY, m40, [COMPUTE], 'HBM Supply Deals')
    expect(p.kind).toBe('create')
    if (p.kind !== 'create') return
    expect(Object.keys(p.weights).sort()).toEqual(['MUc', 'PLTRc', 'SNDKc'])
    expect(Math.max(...Object.values(p.weights))).toBeLessThanOrEqual(4000)
    expect(Object.values(p.weights).reduce((a, b) => a + b, 0)).toBe(10_000)
    expect(p.name).toBe('HBM Supply Deals')
  })

  test('create: when the model’s basket can’t keep the cap, the rules’ basket is used instead', () => {
    // Three names at a 30% cap reach only 90%, so allocate refuses; the rules' four-name basket is kept.
    const p = applyPick(pick('create', { METAc: 0.1 }), MEMORY, M, [COMPUTE])
    expect(p.kind === 'create' && Object.keys(p.weights).sort()).toEqual(['METAc', 'MUc', 'PLTRc', 'SNDKc'])
    expect(p.kind === 'create' && Math.max(...Object.values(p.weights))).toBeLessThanOrEqual(3000)
  })

  test('skip becomes "no move suggested"; an unknown option falls back to the rules', () => {
    expect(applyPick(pick('skip'), NVDA_ONLY, M, [COMPUTE]).kind).toBe('pass')
    const rules = applyPick(pick('buy:0xdeadbeef'), NVDA_ONLY, M, [COMPUTE])
    expect(rules.kind).toBe('blocked') // the rules alone refuse a one-company story
    expect(applyPick(undefined, NVDA_ONLY, M, [COMPUTE]).kind).toBe('blocked')
  })

  test('parsePick reads choice, confidence and per-company scores', () => {
    expect(parsePick({ answers: { action: { type: 'choice', choice: 'create', confidence: 0.7, probabilities: { create: 0.7 } }, include_MUc: { type: 'noul', noul: 0.9 } } }))
      .toEqual({ choice: 'create', confidence: 0.7, probabilities: { create: 0.7 }, include: { MUc: 0.9 } })
    expect(parsePick({ answers: {} })).toBeNull()
  })
})

describe('rule set key', () => {
  const enc = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

  test('round-trips, ignores order, rejects junk', () => {
    const k = mandateKey(M)
    expect(k).toBe(mandateKey({ ...M, interests: [...M.interests].reverse() }))
    expect(parseMandateKey(k)).toEqual({ ...DEFAULT_MANDATE, ...M, interests: [...M.interests].sort() })
    expect(parseMandateKey('not-base64!')).toBeNull()
    expect(parseMandateKey(enc({ i: ['memory'], x: [], c: 50, a: 50 }))).toBeNull() // cap below the range
    expect(parseMandateKey(enc({ i: ['memory', 'nope'], x: ['<script>'], c: 3000, a: 50 }))).toBeNull()
  })

  test('snaps to a small canonical space: 5% cap steps, bet buckets, known stocks, no repeats', () => {
    const c = canonicalMandate({ interests: ['memory', 'memory', 'ai-chips'], exclude: ['TSLAc', 'TSLAc', 'ZZZZc', 'AAPLc'], maxWeightBps: 3_140, amountUsd: 99.5 })
    expect(c).toEqual({ ...DEFAULT_MANDATE, interests: ['ai-chips', 'memory'], exclude: ['AAPLc', 'TSLAc'], maxWeightBps: 3_000, amountUsd: 50 })
    expect(canonicalMandate({ ...M, maxWeightBps: 9_000, amountUsd: 1e9 })).toMatchObject({ maxWeightBps: 5_000, amountUsd: 5_000 })
    expect(canonicalMandate({ ...M, maxWeightBps: 10, amountUsd: 0 })).toMatchObject({ maxWeightBps: 1_000, amountUsd: 10 })
    // Every UI cap (20–50% in 5% steps) keeps its value; the bet stays under Bankr's $100 seed when it was under.
    for (const cap of [2000, 2500, 3000, 3500, 4000, 5000]) expect(canonicalMandate({ ...M, maxWeightBps: cap }).maxWeightBps).toBe(cap)
    expect(canonicalMandate({ ...M, amountUsd: 99 }).amountUsd).toBeLessThan(100)
    expect(canonicalMandate({ ...M, amountUsd: 100 }).amountUsd).toBe(100)
  })

  test('only the canonical form of a rule set is accepted', () => {
    const k = mandateKey(M)
    expect(parseMandateKey(k)).not.toBeNull()
    const canon = { i: [...M.interests].sort(), x: ['TSLAc'], c: 3000, a: 50 }
    expect(enc(canon)).toBe(k)
    for (const bad of [
      { ...canon, i: [...canon.i].reverse() }, // unsorted
      { ...canon, i: [...canon.i, 'memory'] }, // repeated interest
      { ...canon, x: ['TSLAc', 'TSLAc'] }, // repeated stock
      { ...canon, x: ['TSLAc', 'ZZZZc'] }, // unknown stock
      { ...canon, c: 3100 }, // off-step cap
      { ...canon, a: 51 }, // off-bucket bet
      { ...canon, a: '50' }, // wrong type
      { ...canon, extra: 1 }, // extra field
    ]) expect(parseMandateKey(enc(bad))).toBeNull()
    expect(parseMandateKey(`${k}=`)).toBeNull() // padding
    // The longest canonical key (every interest, every known stock) still fits.
    const all = mandateKey({ interests: [...THEME_IDS], exclude: UNIVERSE.map((u) => u.symbol), maxWeightBps: 5000, amountUsd: 5000 })
    expect(parseMandateKey(all)?.exclude).toHaveLength(12)
  })
})

// ── Server ───────────────────────────────────────────────────────────────────────────────────────────────────────
const story = (id: string, signal: Signal): NewsItem => ({ id, sample: false, headline: id, summary: 's', source: { name: 'x' }, publishedAt: '2026-11-17T00:00:00Z', facts: [], opinions: [], signal })

function gateway(calls: string[], fail = false, opts: { usage?: boolean; delayMs?: number } = {}): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = input instanceof Request ? input.url : input.toString()
    calls.push(url)
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs))
    if (url.startsWith('https://api.bankr.bot/')) return Response.json({ items: [] })
    if (url.endsWith('/v1/models')) return new Response('down', { status: 503 })
    if (fail) return new Response('upstream secret detail', { status: 500 })
    const body = JSON.parse(init?.body as string) as { questions: { action: { criteria: Record<string, string> } } }
    const first = Object.keys(body.questions.action.criteria)[0]
    return Response.json({ answers: { action: { type: 'choice', choice: first, confidence: 0.75, probabilities: { [first]: 0.75 } } }, ...(opts.usage === false ? {} : { usage: { input_tokens: 2000, output_tokens: 0 } }) })
  }) as typeof fetch
}

describe('picksFor (server)', () => {
  const stories = [story('a', NVDA_ONLY), story('b', MEMORY), story('c', { themes: { space: 0.9 }, stocks: { SPCXc: 0.9 } })]
  const pricing = { 'gemini-decision-1': { input: 0.1, output: 0 } }
  const now = () => new Date('2026-11-17T02:00:00Z')
  const fast = { lockSettleMs: 0 }

  test('asks only where there is a real choice, records spend, never echoes the key', async () => {
    const calls: string[] = []
    const store = memoryStore()
    const out = await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'bk_secret', store, env: {}, fetcher: gateway(calls), now, pricing, ...fast })
    expect(Object.keys(out.picks).sort()).toEqual(['a', 'b'])
    expect(out.rulesOnly).toBe(1) // the space story is off-interest
    expect(calls).toHaveLength(2)
    expect(store.data[KEYS.recommendSpend]).toEqual({ day: '2026-11-17', usd: 0.0004, calls: 2 }) // reservation settled to the real cost
    expect(JSON.stringify(out)).not.toContain('bk_secret')
  })

  test('stops at the daily budget', async () => {
    const calls: string[] = []
    const store = memoryStore({ [KEYS.recommendSpend]: { day: '2026-11-17', usd: 1, calls: 5000 } })
    const out = await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'k', store, env: {}, fetcher: gateway(calls), now, pricing, ...fast })
    expect(calls).toHaveLength(0)
    expect(out.picks).toEqual({})
    expect(out.note).toContain('Daily AI budget')
    // A new UTC day resets it.
    const next = await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'k', store, env: {}, fetcher: gateway(calls), now: () => new Date('2026-11-18T00:05:00Z'), pricing, ...fast })
    expect(Object.keys(next.picks)).toHaveLength(2)
  })

  test('failed calls fall back to the rules with a note', async () => {
    const out = await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'bk_secret', store: memoryStore(), env: {}, fetcher: gateway([], true), now, pricing, ...fast })
    expect(out.picks).toEqual({})
    expect(out.rulesOnly).toBe(3)
    expect(out.note).toBe('2 AI pick(s) failed; those cards follow the rules.')
    expect(JSON.stringify(out)).not.toContain('upstream secret detail')
  })

  test('unknown pricing still counts cost (never 0), so the cap still trips', async () => {
    const store = memoryStore()
    // Pricing fetch fails (503) and the reply has usage: counted at the fallback price.
    await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'k', store, env: {}, fetcher: gateway([]), now, ...fast })
    const spend = store.data[KEYS.recommendSpend] as { usd: number }
    expect(spend.usd).toBeCloseTo(2 * 2000 * 1 / 1e6, 9)
    // A reply without usage counts the worst case.
    const store2 = memoryStore()
    await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'k', store: store2, env: {}, fetcher: gateway([], false, { usage: false }), now, pricing, ...fast })
    expect((store2.data[KEYS.recommendSpend] as { usd: number }).usd).toBeCloseTo(2 * estimatePerCall(pricing), 9)
    expect(estimatePerCall({})).toBeGreaterThan(0)
  })

  test('one uncached run per interval: a second run right after is told to wait, with no model calls', async () => {
    const store = memoryStore()
    const calls: string[] = []
    await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'k', store, env: {}, fetcher: gateway(calls), now, pricing, ...fast })
    expect(calls).toHaveLength(2)
    const later = () => new Date(now().getTime() + 5_000)
    const busy = await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'k', store, env: {}, fetcher: gateway(calls), now: later, pricing, ...fast })
    expect(calls).toHaveLength(2)
    expect(busy.picks).toEqual({})
    expect(busy.retryAfterMs).toBe(10_000)
    const after = () => new Date(now().getTime() + 15_000)
    const ok = await picksFor({ stories, baskets: [COMPUTE], m: M, key: 'k', store, env: {}, fetcher: gateway(calls), now: after, pricing, ...fast })
    expect(Object.keys(ok.picks)).toHaveLength(2)
  })

  test('at most MAX_ASK model calls per request', async () => {
    const many = Array.from({ length: 30 }, (_, i) => story(`s${i}`, MEMORY))
    const calls: string[] = []
    const out = await picksFor({ stories: many, baskets: [COMPUTE], m: M, key: 'k', store: memoryStore(), env: {}, fetcher: gateway(calls), now, pricing, ...fast })
    expect(calls).toHaveLength(MAX_ASK)
    expect(out.rulesOnly).toBe(30 - MAX_ASK)
  })

  test('10 concurrent runs on one store can\'t overshoot the cap by more than one batch\'s estimate', async () => {
    const batch = Array.from({ length: MAX_ASK }, (_, i) => story(`s${i}`, MEMORY))
    const estimate = MAX_ASK * estimatePerCall(pricing)
    const cap = 0.05 // less than one batch more than the spend already on record
    const store = memoryStore({ [KEYS.recommendSpend]: { day: '2026-11-17', usd: cap - estimate, calls: 0 } })
    const calls: string[] = []
    // Real (short) settle wait, slow gateway: the runs really overlap.
    const runs = await Promise.all(Array.from({ length: 10 }, () =>
      picksFor({ stories: batch, baskets: [COMPUTE], m: M, key: 'k', store, env: { RECOMMEND_DAILY_USD: String(cap) }, fetcher: gateway(calls, false, { delayMs: 5 }), now, pricing, lockSettleMs: 10 })))
    const ran = runs.filter((r) => Object.keys(r.picks).length > 0)
    expect(ran.length).toBe(1)
    expect(calls.length).toBeLessThanOrEqual(MAX_ASK)
    const spend = store.data[KEYS.recommendSpend] as { usd: number }
    expect(spend.usd).toBeLessThanOrEqual(cap + estimate)
    // Everyone else was told why.
    for (const r of runs.filter((x) => !Object.keys(x.picks).length)) expect(r.note).toMatch(/Busy|Daily AI budget/)
  })
})

describe('route', () => {
  const store = () => memoryStore({ [KEYS.stories]: { updatedAt: '2026-11-17T01:45:00Z', items: [story('a', NVDA_ONLY), story('b', MEMORY)].map((x) => ({ ...x, publishedAt: new Date().toISOString() })) } })
  const req = (q: string, ip = '203.0.113.1') => new Request(`https://x/api/recommend?${q}`, { headers: { 'x-real-ip': ip } })

  test('/api/recommend refuses a bad or non-canonical rule set and runs rules-only without a key', async () => {
    const { GET, handle, resetForTests } = await import('../../api/recommend.ts')
    resetForTests()
    const saved = { a: process.env.BANKR_LLM_KEY, b: process.env.BANKR_RECOMMEND_KEY }
    delete process.env.BANKR_LLM_KEY
    delete process.env.BANKR_RECOMMEND_KEY
    expect((await GET(new Request('https://x/api/recommend'))).status).toBe(400)
    const nonCanon = btoa(JSON.stringify({ i: ['memory'], x: [], c: 3100, a: 50 })).replace(/=+$/, '')
    expect((await handle(req(`m=${nonCanon}`), { env: { BANKR_LLM_KEY: 'k' }, store: store() })).status).toBe(400)
    const res = await GET(new Request(`https://x/api/recommend?m=${mandateKey(M)}`))
    expect(res.status).toBe(200)
    expect(((await res.json()) as { note: string }).note).toContain('AI picks are off')
    if (saved.a) process.env.BANKR_LLM_KEY = saved.a
    if (saved.b) process.env.BANKR_RECOMMEND_KEY = saved.b
  })

  test('a stale or made-up stories version makes no model call and names the current one', async () => {
    const { handle, resetForTests } = await import('../../api/recommend.ts')
    resetForTests()
    const calls: string[] = []
    for (const v of ['', 'random-123', '2026-11-17T01:30:00Z']) {
      const res = await handle(req(`m=${mandateKey(M)}&v=${encodeURIComponent(v)}`), { env: { BANKR_LLM_KEY: 'k' }, store: store(), fetcher: gateway(calls), lockSettleMs: 0 })
      const body = (await res.json()) as PicksResponse
      expect(body.picks).toEqual({})
      expect(body.version).toBe('2026-11-17T01:45:00Z')
      expect(res.headers.get('cache-control')).toBe('public, s-maxage=60')
    }
    expect(calls.filter((u) => u.includes('llm.bankr.bot'))).toHaveLength(0)
    // The current version gets real picks, with the dedicated key when it is set.
    const keys: string[] = []
    const seen: typeof fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const h = new Headers(init?.headers)
      if (h.get('x-api-key')) keys.push(h.get('x-api-key')!)
      return gateway(calls)(input, init)
    }) as typeof fetch
    const res = await handle(req(`m=${mandateKey(M)}&v=2026-11-17T01:45:00Z`), { env: { BANKR_LLM_KEY: 'ingest', BANKR_RECOMMEND_KEY: 'picks' }, store: store(), fetcher: seen, lockSettleMs: 0 })
    const body = (await res.json()) as PicksResponse
    expect(Object.keys(body.picks).sort()).toEqual(['b']) // no live baskets in the mock, so only the new-basket story has a choice
    expect(new Set(keys)).toEqual(new Set(['picks']))
  })

  test('an upstream failure is logged, not echoed; a burst from one IP is limited', async () => {
    const { handle, resetForTests } = await import('../../api/recommend.ts')
    resetForTests()
    const broken = { read: () => Promise.reject(new Error('blob says: token xyz invalid')), write: () => Promise.resolve() }
    const res = await handle(req(`m=${mandateKey(M)}&v=x`), { env: { BANKR_LLM_KEY: 'k' }, store: broken })
    const text = await res.text()
    expect(text).not.toContain('xyz')
    expect(text).toContain('unavailable right now')
    resetForTests()
    const statuses: number[] = []
    for (let i = 0; i < 35; i++) statuses.push((await handle(req('m=junk', '198.51.100.7'), { env: {}, store: null })).status)
    expect(statuses.filter((s) => s === 429)).toHaveLength(5)
  })
})
