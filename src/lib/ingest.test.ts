/// <reference types="bun" />
/**
 * Offline tests for the Feed's ingest pipeline: source parsing, dedupe, summary checks, the run itself (mocked fetch,
 * in-memory store), metrics, and the protected routes. No network, no keys.
 */
import { describe, expect, test } from 'bun:test'
import { canonicalUrl, exhibit99, filingBody, htmlText, parseFeed, parseSubmissions, toTicker, cleanName } from './sources.ts'
import { nearDuplicate, similarity } from './dedupe.ts'
import { clampWords, filingCard, parseJson, validateCard, words } from './summarize.ts'
import { MAX_ATTEMPTS, runIngest, storyId, type MetricsDoc, type StateDoc, type StoriesDoc } from './ingest.ts'
import { aggregate, percentile } from './metrics.ts'
import { memoryStore, storeFromEnv, KEYS } from './store.ts'
import { authorized } from './cron-auth.ts'
import { DEFAULT_MANDATE, explainBasket, firstBuyFor, indexName } from './mandate.ts'
import { TAG_VERSION, decisionRequest, type NewsItem } from './news.ts'
import { isTransient } from './gateway.ts'

// ── Sources ──────────────────────────────────────────────────────────────────────────────────────────────────────
describe('sources', () => {
  test('parses RSS 2.0 items with CDATA, entities and tracking parameters', () => {
    const xml = `<rss><channel><title>Newsroom</title>
      <item><title><![CDATA[Chips &amp; more]]></title><link>https://ex.com/a?utm_source=rss&id=1#top</link>
      <pubDate>Mon, 16 Nov 2026 16:00:00 GMT</pubDate><description>&lt;p&gt;Hello <b>world</b>&lt;/p&gt;</description></item>
      <item><title>No date</title><link>https://ex.com/b</link></item></channel></rss>`
    const out = parseFeed(xml)
    expect(out).toHaveLength(1)
    expect(out[0]).toEqual({ title: 'Chips & more', url: 'https://ex.com/a?id=1', publishedAt: '2026-11-16T16:00:00.000Z', snippet: 'Hello world' })
  })

  test('parses Atom entries and skips enclosure links', () => {
    const xml = `<feed><entry><updated><![CDATA[2026-11-16T01:18:33.934Z]]></updated><title><![CDATA[Apple thing
      ]]></title><link href="https://ex.com/img.jpg" rel="enclosure"/><link href="https://ex.com/story/"/>
      <content><![CDATA[Body text.]]></content></entry></feed>`
    expect(parseFeed(xml)).toEqual([{ title: 'Apple thing', url: 'https://ex.com/story/', publishedAt: '2026-11-16T01:18:33.934Z', snippet: 'Body text.' }])
  })

  test('keeps 8-K, 10-Q and 10-K after `since`; skips exhibit-only 8-Ks and other forms', () => {
    const recent = {
      accessionNumber: ['a-1', 'a-2', 'a-3', 'a-4', 'a-5'],
      acceptanceDateTime: ['2026-11-16T21:00:00.000Z', '2026-11-16T20:00:00.000Z', '2026-11-16T19:00:00.000Z', '2026-11-15T10:00:00.000Z', '2026-10-01T10:00:00.000Z'],
      form: ['4', '8-K', '8-K', '10-Q', '8-K'],
      items: ['', '2.02,9.01', '9.01', '', '8.01'],
      primaryDocument: ['f4.xml', 'k.htm', 'k2.htm', 'q.htm', 'old.htm'],
      reportDate: ['', '', '', '2026-10-31', ''],
    }
    const c = { symbol: 'NVDAc', ticker: 'NVDA', name: 'NVIDIA', cik: 1045810 }
    const out = parseSubmissions({ filings: { recent } }, c, new Date('2026-11-14T00:00:00Z'))
    expect(out.map((x) => x.accession)).toEqual(['a-2', 'a-4'])
    expect(out[0].title).toBe('NVIDIA files 8-K: Results of operations')
    expect(out[0].url).toBe('https://www.sec.gov/Archives/edgar/data/1045810/a2/a-2-index.htm')
    expect(out[1].title).toBe('NVIDIA files 10-Q: quarterly report for the period to 2026-10-31')
  })

  test('extracts the items of an 8-K and finds the press release', () => {
    const html = `<html><ix:header>hidden</ix:header><body><p>FORM 8-K cover &amp; boxes</p><p>Item 2.02. Results</p><p>Revenue was $1&nbsp;billion.</p><p>SIGNATURES</p><p>Signed</p></body></html>`
    expect(filingBody(htmlText(html))).toBe('Item 2.02. Results\nRevenue was $1 billion.')
    const idx = `<tr><td scope="row">EX-99.1</td><td scope="row"><a href="/Archives/edgar/data/1/0001/pr.htm">pr.htm</a></td><td scope="row">EX-99.1</td></tr>`
    expect(exhibit99(idx)).toBe('https://www.sec.gov/Archives/edgar/data/1/0001/pr.htm')
  })

  test('symbols and names', () => {
    expect(toTicker('GOOGLc')).toBe('GOOGL')
    expect(cleanName('Apple Inc.')).toBe('Apple')
    expect(cleanName('Microsoft Corporation')).toBe('Microsoft')
    expect(canonicalUrl('https://ex.com/x?fbclid=1')).toBe('https://ex.com/x')
  })
})

// ── Dedupe ───────────────────────────────────────────────────────────────────────────────────────────────────────
describe('dedupe', () => {
  test('similar headlines about the same company within 72 h are duplicates', () => {
    expect(similarity('NVIDIA Announces Financial Results for Third Quarter', 'NVIDIA announces third-quarter financial results')).toBeGreaterThan(0.6)
    expect(similarity('Apple launches a health study', 'Tesla opens a factory')).toBe(0)
    const existing = [{ id: 'x', headline: 'NVIDIA reports third quarter financial results', symbol: 'NVDAc', publishedAt: '2026-11-16T00:00:00Z' }]
    expect(nearDuplicate({ headline: 'NVIDIA Reports Financial Results for Third Quarter', symbol: 'NVDAc', publishedAt: '2026-11-17T00:00:00Z' }, existing)?.id).toBe('x')
    expect(nearDuplicate({ headline: 'NVIDIA Reports Financial Results for Third Quarter', symbol: 'MUc', publishedAt: '2026-11-17T00:00:00Z' }, existing)).toBeUndefined()
    expect(nearDuplicate({ headline: 'NVIDIA Reports Financial Results for Third Quarter', symbol: 'NVDAc', publishedAt: '2026-11-25T00:00:00Z' }, existing)).toBeUndefined()
  })
})

// ── Summary checks ───────────────────────────────────────────────────────────────────────────────────────────────
const SRC = { company: 'NVIDIA', sourceName: 'SEC EDGAR · 8-K', url: 'https://sec.example/x', title: 'NVIDIA files 8-K', publishedAt: '2026-11-16T00:00:00Z',
  text: 'Item 2.02. On November 16, 2026, NVIDIA Corporation reported revenue of $60 billion for the quarter.  Data center revenue rose.' }

describe('summary checks', () => {
  test('keeps facts whose quote is in the source, drops the rest', () => {
    const card = validateCard({
      headline: 'NVIDIA reports quarterly revenue', summary: 'NVIDIA reported quarterly revenue of $60 billion.',
      facts: [{ text: 'Revenue was $60B.', quote: 'NVIDIA Corporation reported revenue of $60 billion' }, { text: 'Made up.', quote: 'revenue doubled from last year' }],
      opinions: ['Data center demand drives the result.', 'You should buy the stock now.'],
    }, SRC)
    expect(card?.facts).toEqual([{ text: 'Revenue was $60B.', quote: 'NVIDIA Corporation reported revenue of $60 billion', cite: 'https://sec.example/x' }])
    expect(card?.opinions).toEqual(['Data center demand drives the result.'])
  })

  test('rejects output with no supported fact, advice in the summary, or bad JSON', () => {
    expect(validateCard({ headline: 'h', summary: 's', facts: [{ text: 't', quote: 'not in the source at all' }], opinions: [] }, SRC)).toBeNull()
    expect(validateCard({ headline: 'h', summary: 'The stock will rise.', facts: [{ text: 't', quote: 'Data center revenue rose' }] }, SRC)).toBeNull()
    expect(parseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseJson('nope')).toBeNull()
  })

  test('summaries are cut to 60 words', () => {
    const long = Array.from({ length: 80 }, (_, i) => `w${i}`).join(' ')
    expect(words(clampWords(long)).length).toBeLessThanOrEqual(60)
    const c = filingCard({ company: 'Apple', form: '10-K', title: 'Apple files 10-K', url: 'u', publishedAt: '2026-11-01T00:00:00Z' })
    expect(words(c.summary).length).toBeLessThanOrEqual(60)
    expect(c.facts[0].cite).toBe('u')
  })
})

// ── The run ──────────────────────────────────────────────────────────────────────────────────────────────────────
const NOW = new Date('2026-11-17T00:00:00Z')
const RSS = (items: { title: string; url: string; at: string; text: string }[]) =>
  `<rss><channel>${items.map((i) => `<item><title>${i.title}</title><link>${i.url}</link><pubDate>${new Date(i.at).toUTCString()}</pubDate><description>${i.text}</description></item>`).join('')}</channel></rss>`

type Mock = { calls: string[]; fail?: RegExp; failStatus?: number; rss: string; submissions: unknown; tagTheme?: number }
function mockFetch(m: Mock): typeof fetch {
  // oxlint-disable-next-line require-await -- a fetch stand-in must return a promise
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = input instanceof Request ? input.url : input.toString()
    m.calls.push(url)
    if (m.fail?.test(url)) return new Response('boom', { status: m.failStatus ?? 500 })
    if (url.startsWith('https://api.bankr.bot/indexes/components')) {
      return Response.json({ components: [
        { symbol: 'NVDAc', name: 'NVIDIA Corporation', isStock: true, eligible: true },
        { symbol: 'MUc', name: 'Micron Technology Inc.', isStock: true, eligible: true },
      ] })
    }
    if (url.startsWith('https://api.bankr.bot/indexes?')) return Response.json({ items: [] })
    if (url === 'https://www.sec.gov/files/company_tickers.json') return Response.json({ 0: { cik_str: 1045810, ticker: 'NVDA' }, 1: { cik_str: 723125, ticker: 'MU' } })
    if (url.includes('data.sec.gov/submissions/CIK0001045810')) return Response.json(m.submissions)
    if (url.includes('data.sec.gov/submissions/')) return Response.json({ filings: { recent: { accessionNumber: [], acceptanceDateTime: [], form: [], items: [], primaryDocument: [], reportDate: [] } } })
    if (url.endsWith('/k.htm')) return new Response('<p>Item 8.01 Other Events</p><p>NVIDIA Corporation opened a new memory research lab in Austin.</p><p>SIGNATURES</p>')
    if (url.endsWith('-index.htm')) return new Response('<table></table>')
    if (url === 'https://nvidianews.nvidia.com/releases.xml') return new Response(m.rss)
    if (url === 'https://llm.bankr.bot/v1/models') return Response.json({ data: [{ id: 'gemini-decision-1', pricing: { input: 0.1, output: 0 } }, { id: 'claude-haiku-5.5', pricing: { input: 1, output: 5 } }] })
    if (url === 'https://llm.bankr.bot/v1/systemone') {
      const body = JSON.parse(init?.body as string) as { state: string; questions: Record<string, unknown> }
      const irrelevant = /holiday/i.test(body.state)
      const answers = Object.fromEntries(Object.keys(body.questions).map((k) => [k, { type: 'noul', noul: k === 'theme_memory' ? (irrelevant ? 0.1 : m.tagTheme ?? 0.9) : k === 'stock_NVDAc' ? 0.9 : 0.05 }]))
      return Response.json({ answers, usage: { input_tokens: 1000, output_tokens: 0 } })
    }
    if (url === 'https://llm.bankr.bot/v1/messages') {
      const body = JSON.parse(init?.body as string) as { system: string; messages: { content: string }[] }
      const content = body.messages[0].content
      // topicFor: a few words for a stored story.
      if (body.system.startsWith('Reply with only')) {
        const text = /unusable/.test(content) ? 'Here is a long sentence instead of a short topic for you' : 'Memory Research Lab'
        return Response.json({ content: [{ type: 'text', text }], usage: { input_tokens: 150, output_tokens: 6 } })
      }
      const title = content.match(/^Title: (.*)$/m)![1]
      const src = content.split('<source>\n')[1].split('\n</source>')[0]
      const quote = src.split(/\s+/).slice(0, 8).join(' ')
      const headline = /files 8-K/.test(title) ? 'NVIDIA opens a memory research lab in Austin' : title
      return Response.json({ content: [{ type: 'text', text: JSON.stringify({ headline, summary: 'A short neutral summary.', facts: [{ text: 'A fact.', quote }], opinions: ['An opinion.'] }) }], usage: { input_tokens: 2000, output_tokens: 100 } })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

const submissions = { filings: { recent: {
  accessionNumber: ['0001045810-26-000090'], acceptanceDateTime: ['2026-11-16T22:00:00.000Z'], form: ['8-K'], items: ['8.01,9.01'], primaryDocument: ['k.htm'], reportDate: [''],
} } }
const rssItems = [
  { title: 'NVIDIA unveils new HBM memory partnership', url: 'https://nvidianews.nvidia.com/news/hbm?utm_source=x', at: '2026-11-16T20:00:00Z', text: 'NVIDIA and Micron announced a partnership on HBM memory for AI servers.' },
  { title: 'NVIDIA Unveils New HBM Memory Partnership!', url: 'https://nvidianews.nvidia.com/news/hbm-repost', at: '2026-11-16T21:00:00Z', text: 'NVIDIA and Micron announced a partnership on HBM memory for AI servers.' },
  { title: 'Holiday gift guide', url: 'https://nvidianews.nvidia.com/news/gifts', at: '2026-11-16T19:00:00Z', text: 'Gift ideas for the holiday season from our staff.' },
  { title: 'Old news', url: 'https://nvidianews.nvidia.com/news/old', at: '2026-11-01T19:00:00Z', text: 'Too old.' },
]
const ENV = { BANKR_LLM_KEY: 'bk_test_key_123', SEC_CONTACT: 'Test test@example.invalid' }

describe('runIngest', () => {
  test('fetches, dedupes, tags, summarises, stores and records metrics', async () => {
    const store = memoryStore()
    const m: Mock = { calls: [], rss: RSS(rssItems), submissions }
    const run = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: () => NOW, secPerSecond: 1000, llmPerSecond: 1000 })
    expect(run.errors).toEqual([])
    expect(run.universe).toBe('live')
    expect(run.fetched).toBe(4) // 1 filing + 3 recent newsroom items (the old one is outside the lookback)
    expect(run.outcomes).toEqual({ stored: 2, duplicate: 1, irrelevant: 1, rejected: 0, failed: 0 })

    const { items } = store.data[KEYS.stories] as StoriesDoc
    // The original newsroom post is kept; its re-post an hour later is the duplicate.
    expect(items.map((i) => i.headline)).toEqual(['NVIDIA opens a memory research lab in Austin', 'NVIDIA unveils new HBM memory partnership'])
    const sec = items[0]
    expect(sec.id).toBe('sec-0001045810-26-000090')
    expect(sec.sample).toBe(false)
    expect(sec.source).toEqual({ name: 'SEC EDGAR · 8-K', url: 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000090/0001045810-26-000090-index.htm', kind: 'sec' })
    expect(sec.facts[0].cite).toBe(sec.source.url)
    expect(items[1].source.url).toBe('https://nvidianews.nvidia.com/news/hbm')
    // The decision model asked about the live universe (2 stocks), with the cleaned names.
    expect(Object.keys(sec.signal.stocks).sort()).toEqual(['MUc', 'NVDAc'])

    const metrics = store.data[KEYS.metrics] as MetricsDoc
    const stored = metrics.stories.filter((s) => s.outcome === 'stored')
    expect(stored).toHaveLength(2)
    for (const s of stored) {
      expect(s.calls.map((c) => c.endpoint)).toEqual(['/v1/systemone', '/v1/messages'])
      expect(s.costUsd).toBeCloseTo(1000 * 0.1 / 1e6 + (2000 * 1 + 100 * 5) / 1e6, 10)
      // Memory theme, NVDA the only stock named: an index needs two names, so the default mandate refuses.
      expect(s.proposalKind).toBe('blocked')
    }
    // No key or SEC contact ever lands in stored data.
    expect(JSON.stringify(store.data)).not.toContain('bk_test_key_123')
    expect(JSON.stringify(store.data)).not.toContain('test@example.invalid')

    // A second run finds nothing new and calls no model.
    m.calls.length = 0
    const run2 = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: () => new Date(NOW.getTime() + 900_000), secPerSecond: 1000, llmPerSecond: 1000 })
    expect(run2.candidates).toBe(0)
    expect(m.calls.some((u) => u.startsWith('https://llm.bankr.bot'))).toBe(false)
    // The CIK map is cached, so SEC's ticker file isn't fetched again.
    expect(m.calls).not.toContain('https://www.sec.gov/files/company_tickers.json')

    const agg = aggregate(store.data[KEYS.metrics] as MetricsDoc, new Date(NOW.getTime() + 900_000))
    expect(agg.items.outcomes).toEqual({ stored: 2, duplicate: 1, irrelevant: 1 })
    expect(agg.dedupe.rate).toBe(0.25)
    expect(agg.costUsd.perStoredStory).not.toBeNull()
    expect(agg.freshnessSec.all.n).toBe(2)
    expect(agg.latencyMs.tag.n).toBe(3) // the re-post was caught before tagging
    expect(agg.runs.count).toBe(2)
  })

  test('a failing source is reported and the rest still run; permanently failing items are retried, then given up', async () => {
    const store = memoryStore()
    const m: Mock = { calls: [], rss: RSS(rssItems.slice(0, 1)), submissions, fail: /\/v1\/messages$|CIK0000723125/, failStatus: 400 }
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const run = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: () => new Date(NOW.getTime() + i * 900_000), secPerSecond: 1000, llmPerSecond: 1000 })
      expect(run.errors.some((e) => e.startsWith('sec MU'))).toBe(true)
      expect(run.outcomes.failed).toBe(2)
      expect(run.errors.join(' ')).not.toContain('bk_test_key_123')
    }
    const state = store.data[KEYS.state] as StateDoc
    expect(Object.keys(state.attempts)).toEqual([])
    expect(Object.keys(state.seen)).toHaveLength(2)
  })

  test('rate limits (429) and server errors never use up an item\'s attempts: it is stored once the gateway recovers', async () => {
    const store = memoryStore()
    const m: Mock = { calls: [], rss: RSS(rssItems.slice(0, 1)), submissions: { filings: { recent: { accessionNumber: [], acceptanceDateTime: [], form: [], items: [], primaryDocument: [], reportDate: [] } } }, fail: /\/v1\/systemone$/, failStatus: 429 }
    const at = (i: number) => () => new Date(NOW.getTime() + i * 900_000)
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      m.failStatus = i % 2 ? 503 : 429
      const run = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: at(i), secPerSecond: 1000, llmPerSecond: 1000 })
      expect(run.outcomes.failed).toBe(1)
      const state = store.data[KEYS.state] as StateDoc
      expect(state.seen).toEqual({}) // not given up
      expect(state.attempts).toEqual({}) // and not counted
    }
    expect((store.data[KEYS.metrics] as MetricsDoc).stories.every((s) => s.transient)).toBe(true)
    m.fail = undefined
    const ok = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: at(MAX_ATTEMPTS + 2), secPerSecond: 1000, llmPerSecond: 1000 })
    expect(ok.outcomes.stored).toBe(1)
  })

  test('the state records the last run, its error count and when the current error streak began (for /api/feed)', async () => {
    const store = memoryStore()
    const empty = { filings: { recent: { accessionNumber: [], acceptanceDateTime: [], form: [], items: [], primaryDocument: [], reportDate: [] } } }
    const m: Mock = { calls: [], rss: RSS(rssItems.slice(0, 1)), submissions: empty, fail: /\/v1\/systemone$/, failStatus: 402 }
    const at = (i: number) => () => new Date(NOW.getTime() + i * 900_000)
    const state = () => store.data[KEYS.state] as StateDoc
    for (let i = 0; i < 3; i++) {
      await runIngest({ store, env: ENV, fetch: mockFetch(m), now: at(i), secPerSecond: 1000, llmPerSecond: 1000 })
      expect(state().lastRunAt).toBe(at(i)().toISOString())
      expect(state().lastRunErrors).toBe(1)
      expect(state().failingSince).toBe(at(0)().toISOString()) // the streak keeps its start
    }
    m.fail = undefined
    await runIngest({ store, env: ENV, fetch: mockFetch(m), now: at(3), secPerSecond: 1000, llmPerSecond: 1000 })
    expect(state()).toMatchObject({ lastRunAt: at(3)().toISOString(), lastRunErrors: 0, failingSince: null })
    // A quiet run (nothing new) is clean too, and leaves the stories' updatedAt alone.
    const updatedAt = (store.data[KEYS.stories] as StoriesDoc).updatedAt
    await runIngest({ store, env: ENV, fetch: mockFetch(m), now: at(4), secPerSecond: 1000, llmPerSecond: 1000 })
    expect(state()).toMatchObject({ lastRunAt: at(4)().toISOString(), lastRunErrors: 0, failingSince: null })
    expect((store.data[KEYS.stories] as StoriesDoc).updatedAt).toBe(updatedAt)
    // A new streak starts at its own first run.
    m.fail = /\/v1\/systemone$/
    m.rss = RSS(rssItems.slice(2, 3))
    await runIngest({ store, env: ENV, fetch: mockFetch(m), now: at(5), secPerSecond: 1000, llmPerSecond: 1000 })
    expect(state().failingSince).toBe(at(5)().toISOString())
  })

  test('out of credits (402) and a refused key (403) never give an item up either', async () => {
    const store = memoryStore()
    const m: Mock = { calls: [], rss: RSS(rssItems.slice(0, 1)), submissions: { filings: { recent: { accessionNumber: [], acceptanceDateTime: [], form: [], items: [], primaryDocument: [], reportDate: [] } } }, fail: /\/v1\/systemone$/, failStatus: 402 }
    const at = (i: number) => () => new Date(NOW.getTime() + i * 900_000)
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      m.failStatus = i % 2 ? 403 : 402
      const run = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: at(i), secPerSecond: 1000, llmPerSecond: 1000 })
      expect(run.outcomes.failed).toBe(1)
      const state = store.data[KEYS.state] as StateDoc
      expect(state.seen).toEqual({})
      expect(state.attempts).toEqual({})
    }
    m.fail = undefined
    const ok = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: at(MAX_ATTEMPTS + 2), secPerSecond: 1000, llmPerSecond: 1000 })
    expect(ok.outcomes.stored).toBe(1)
  })

  test('isTransient: 429, 5xx, timeouts and network errors; not 4xx or bad replies', () => {
    expect(isTransient(new Error('Bankr LLM Gateway HTTP 429: slow down'))).toBe(true)
    expect(isTransient(new Error('Bankr LLM Gateway /v1/messages HTTP 502: bad gateway'))).toBe(true)
    expect(isTransient(new Error('SEC 503 https://www.sec.gov/x'))).toBe(true)
    expect(isTransient(Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' }))).toBe(true)
    expect(isTransient(new TypeError('fetch failed'))).toBe(true)
    expect(isTransient(new Error('Bankr LLM Gateway HTTP 400: bad request'))).toBe(false)
    expect(isTransient(new Error('summary failed the checks'))).toBe(false)
  })

  test('isTransient: out of credits, over budget and a refused key are about the account, not the item', () => {
    expect(isTransient(new Error('Bankr LLM Gateway HTTP 402: {"error":"Insufficient credits"}'))).toBe(true)
    expect(isTransient(new Error('Bankr LLM Gateway /v1/messages HTTP 403: daily budget exceeded'))).toBe(true)
    expect(isTransient(new Error('Bankr LLM Gateway HTTP 401: invalid api key'))).toBe(true)
    expect(isTransient(new Error('Bankr LLM Gateway HTTP 200: out of credits'))).toBe(true)
    expect(isTransient(new Error('Bankr LLM Gateway HTTP 408: request timeout'))).toBe(true)
    expect(isTransient(new Error('Example Newsroom HTTP 404'))).toBe(false)
    expect(isTransient(new Error('Bankr LLM Gateway HTTP 413: too large'))).toBe(false)
  })

  test('without the gateway key nothing is tagged or stored, and the run says why', async () => {
    const store = memoryStore()
    const m: Mock = { calls: [], rss: RSS(rssItems.slice(0, 1)), submissions }
    const run = await runIngest({ store, env: { SEC_CONTACT: ENV.SEC_CONTACT }, fetch: mockFetch(m), now: () => NOW, secPerSecond: 1000, llmPerSecond: 1000 })
    expect(run.errors).toContain('BANKR_LLM_KEY is not set: nothing tagged or stored')
    expect((store.data[KEYS.stories] as StoriesDoc).items).toEqual([])
    expect(Object.keys((store.data[KEYS.state] as StateDoc).seen)).toEqual([])
  })

  test('without SEC_CONTACT, SEC is skipped and newsrooms still run', async () => {
    const store = memoryStore()
    const m: Mock = { calls: [], rss: RSS(rssItems.slice(0, 1)), submissions }
    const run = await runIngest({ store, env: { BANKR_LLM_KEY: ENV.BANKR_LLM_KEY }, fetch: mockFetch(m), now: () => NOW, secPerSecond: 1000, llmPerSecond: 1000 })
    expect(run.errors).toEqual(['sec: SEC_CONTACT is not set'])
    expect(m.calls.some((u) => u.includes('sec.gov'))).toBe(false)
    expect(run.outcomes.stored).toBe(1)
  })

  test('stored stories tagged by older questions are re-tagged; new ones carry the current version', async () => {
    const old: NewsItem = { id: 'rss-old', sample: false, headline: 'NVIDIA memory story', summary: 'NVIDIA and memory.', source: { name: 'NVIDIA Newsroom', url: 'https://x/old', kind: 'newsroom' },
      publishedAt: '2026-11-16T10:00:00Z', facts: [], opinions: [], signal: { themes: { memory: 0.9 }, stocks: { NVDAc: 0.9, MSTRc: 0.95 } }, taggedBy: 'model' }
    const store = memoryStore({ [KEYS.stories]: { items: [old], updatedAt: '2026-11-16T10:00:00Z' } })
    const m: Mock = { calls: [], rss: RSS(rssItems.slice(0, 1)), submissions }
    const run = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: () => NOW, secPerSecond: 1000, llmPerSecond: 1000 })
    expect(run.retagged).toBe(1)
    const { items } = store.data[KEYS.stories] as StoriesDoc
    const again = items.find((i) => i.id === 'rss-old')!
    expect(again.tagVersion).toBe(TAG_VERSION)
    expect(again.signal.stocks.MSTRc).toBeUndefined() // the mock universe has no MSTRc; v1's tag is gone
    expect(items.filter((i) => i.id !== 'rss-old').every((i) => i.tagVersion === TAG_VERSION)).toBe(true)
    // It also got a topic (it was stored before topics existed), which names its proposed index.
    expect(run.topicsAdded).toBe(1)
    expect(again.topic).toBe('Memory Research Lab')
    // A later run has nothing left to re-tag and calls no model.
    m.calls.length = 0
    const run2 = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: () => new Date(NOW.getTime() + 900_000), secPerSecond: 1000, llmPerSecond: 1000 })
    expect(run2.retagged).toBe(0)
    expect(run2.topicsAdded).toBe(0)
    expect(m.calls.some((u) => u.startsWith('https://llm.bankr.bot/v1/'))).toBe(false)
  })

  test('an unusable topic reply is not retried every run', async () => {
    const old: NewsItem = { id: 'rss-old2', sample: false, headline: 'unusable', summary: 'unusable', source: { name: 'X', url: 'https://x/2', kind: 'newsroom' },
      publishedAt: '2026-11-16T10:00:00Z', facts: [], opinions: [], signal: { themes: {}, stocks: {} }, taggedBy: 'model', tagVersion: TAG_VERSION }
    const store = memoryStore({ [KEYS.stories]: { items: [old], updatedAt: '2026-11-16T10:00:00Z' } })
    const m: Mock = { calls: [], rss: RSS([]), submissions: { filings: { recent: { accessionNumber: [], acceptanceDateTime: [], form: [], items: [], primaryDocument: [], reportDate: [] } } } }
    const run = await runIngest({ store, env: ENV, fetch: mockFetch(m), now: () => NOW, secPerSecond: 1000, llmPerSecond: 1000 })
    expect(run.topicsAdded).toBe(0)
    expect((store.data[KEYS.stories] as StoriesDoc).items[0].topic).toBe('')
    m.calls.length = 0
    await runIngest({ store, env: ENV, fetch: mockFetch(m), now: () => NOW, secPerSecond: 1000, llmPerSecond: 1000 })
    expect(m.calls.some((u) => u === 'https://llm.bankr.bot/v1/messages')).toBe(false)
  })

  test('stock questions name the ticker and spell out Strategy', () => {
    const q = decisionRequest({ headline: 'h', summary: 's' }, [{ symbol: 'MSTRc', name: 'Strategy' }, { symbol: 'METAc', name: 'Meta Platforms' }]).questions
    expect(q.stock_MSTRc.instructions).toContain('formerly MicroStrategy')
    expect(q.stock_MSTRc.instructions).toContain('not the word "strategy"')
    expect(q.stock_METAc.instructions).toContain('Meta Platforms (ticker META)')
  })

  test('story ids are stable and URL-safe', () => {
    expect(storyId({ id: 'rss:https://a.b/c', kind: 'newsroom' })).toBe(storyId({ id: 'rss:https://a.b/c', kind: 'newsroom' }))
    expect(storyId({ id: 'rss:https://a.b/c', kind: 'newsroom' })).toMatch(/^rss-[0-9a-f]{16}$/)
    expect(storyId({ id: 'sec:1-2', kind: 'sec', accession: '1-2' })).toBe('sec-1-2')
  })
})

describe('metrics and helpers', () => {
  test('percentile', () => {
    expect(percentile([], 50)).toBeUndefined()
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3)
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10)
  })

  test('cron auth needs the exact bearer secret', () => {
    const req = (h?: string) => new Request('https://x/api/cron/ingest', { headers: h ? { authorization: h } : {} })
    expect(authorized(req('Bearer s3cret'), 's3cret')).toBe(true)
    expect(authorized(req('Bearer s3cre'), 's3cret')).toBe(false)
    expect(authorized(req(), 's3cret')).toBe(false)
    expect(authorized(req('Bearer '), undefined)).toBe(false)
    expect(authorized(req('Bearer undefined'), '')).toBe(false)
  })

  test('why these stocks: relevance per stock, cap hits, exclusions and passing mentions', () => {
    const m = { ...DEFAULT_MANDATE, exclude: ['TSLAc'], maxWeightBps: 3000 }
    const signal = { themes: {}, stocks: { MUc: 0.95, SNDKc: 0.9, GOOGLc: 0.7, METAc: 0.6, TSLAc: 0.8, AAPLc: 0.3 } }
    const { rows, excluded, weak } = explainBasket({ MUc: 3000, SNDKc: 2900, GOOGLc: 2200, METAc: 1900 }, signal, m)
    expect(rows.map((r) => [r.symbol, r.relevance, r.capped])).toEqual([['MUc', 0.95, true], ['SNDKc', 0.9, false], ['GOOGLc', 0.7, false], ['METAc', 0.6, false]])
    expect(excluded).toEqual(['TSLAc'])
    expect(weak).toEqual(['AAPLc'])
  })

  test('proposed indexes get distinct names: the story topic, else the lead companies and theme', () => {
    const w = { PLTRc: 3000, MSFTc: 2600, GOOGLc: 2300, METAc: 2100 }
    expect(indexName(w, 'ai-software', 'Gemini Voice Features')).toEqual({ name: 'Gemini Voice Features', symbol: 'PLTRMSFT' })
    expect(indexName(w, 'ai-software')).toEqual({ name: 'Palantir & Microsoft AI Software', symbol: 'PLTRMSFT' })
    expect(indexName({ MUc: 5000, SNDKc: 5000 }, 'memory').name).toBe('Micron & Sandisk Memory')
    expect(indexName(w, 'ai-software', '<b>!</b>').name).toBe('Palantir & Microsoft AI Software') // junk topic: fallback
    const card = validateCard({ headline: 'h', topic: 'Quarterly Revenue Report', summary: 's', facts: [{ text: 't', quote: 'Data center revenue rose' }] }, SRC)
    expect(card?.topic).toBe('Quarterly Revenue Report')
    expect(validateCard({ headline: 'h', topic: 'a very long topic that is a whole sentence', summary: 's', facts: [{ text: 't', quote: 'Data center revenue rose' }] }, SRC)?.topic).toBeUndefined()
  })

  test('first buy on a Create card meets Bankr’s minimum', () => {
    expect(firstBuyFor(50, 100)).toBe(105)
    expect(firstBuyFor(250, 100)).toBe(250)
  })
})

describe('routes', () => {
  test('/api/feed serves the samples with a note when no Blob store is connected', async () => {
    const saved = process.env.BLOB_READ_WRITE_TOKEN
    const savedId = process.env.BLOB_STORE_ID
    delete process.env.BLOB_READ_WRITE_TOKEN
    delete process.env.BLOB_STORE_ID
    const { GET } = await import('../../api/feed.ts')
    const res = await GET()
    const body = (await res.json()) as { tagger: string; source: string; note: string; items: { sample: boolean }[]; lastRunAt: unknown }
    expect(body.tagger).toBe('sample')
    expect(body.source).toBe('sample')
    expect(body.note).toContain('BLOB_STORE_ID')
    expect(body.items.every((i) => i.sample)).toBe(true)
    expect(body).toMatchObject({ lastRunAt: null, lastRunErrors: null, failingSince: null })
    if (saved) process.env.BLOB_READ_WRITE_TOKEN = saved
    if (savedId) process.env.BLOB_STORE_ID = savedId
  })

  test('a store connected by id (OIDC, no read-write token) counts as connected', () => {
    expect(storeFromEnv({})).toBeNull()
    expect(storeFromEnv({ BLOB_STORE_ID: 'store_abc' })).not.toBeNull()
    expect(storeFromEnv({ BLOB_STORE_ID: 'store_abc' }, new Request('https://x', { headers: { 'x-vercel-oidc-token': 't' } }))).not.toBeNull()
    expect(storeFromEnv({ BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_abc_x' })).not.toBeNull()
  })

  test('/api/cron/ingest and /api/metrics refuse requests without the secret', async () => {
    const saved = process.env.CRON_SECRET
    process.env.CRON_SECRET = 'test-secret'
    const ingest = await import('../../api/cron/ingest.ts')
    const metrics = await import('../../api/metrics.ts')
    expect((await ingest.GET(new Request('https://x/api/cron/ingest'))).status).toBe(401)
    expect((await ingest.GET(new Request('https://x/api/cron/ingest', { headers: { authorization: 'Bearer nope' } }))).status).toBe(401)
    expect((await metrics.GET(new Request('https://x/api/metrics'))).status).toBe(401)
    delete process.env.CRON_SECRET
    expect((await metrics.GET(new Request('https://x/api/metrics', { headers: { authorization: 'Bearer ' } }))).status).toBe(401)
    if (saved) process.env.CRON_SECRET = saved
  })
})
