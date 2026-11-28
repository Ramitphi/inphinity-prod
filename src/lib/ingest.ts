/**
 * The Feed's ingest job (run by api/cron/ingest.ts every 15 minutes):
 *   fetch new items (SEC EDGAR + newsroom feeds) → dedupe (id, then near-duplicate headline) → tag with Bankr's
 *   decision model → summarise with a cheap chat model (facts must quote the source) → store a rolling window,
 *   with per-story metrics for evals.
 *
 * Actions are not decided here: the Feed still runs `propose()` (src/lib/mandate.ts) per user. The proposal kind under
 * DEFAULT_MANDATE is recorded only as an eval label.
 *
 * Everything external is injected (fetch, store, clock, env), so tests run it offline. Server-only; no secrets are
 * stored or logged (errors pass through `scrub`).
 */
import { DEFAULT_MANDATE, THEME_THRESHOLD, propose, type Basket, type Proposal, type Signal } from './mandate.js'
import { TAG_VERSION, tagStoryMetered, type NewsItem } from './news.js'
import { nearDuplicate } from './dedupe.js'
import { fetchPricing, costOf, isTransient, scrub, type CallMetric, type Pricing } from './gateway.js'
import { filingCard, summarize, topicFor, type Card } from './summarize.js'
import { KEYS, type Store } from './store.js'
import {
  loadUniverse, newsroomItems, pacer, rateLimited, resolveCiks, secExcerpt, secFilings, secUserAgent,
  type Company, type Fetcher, type RawItem,
} from './sources.js'

/** How far back each run looks; ids already seen are skipped, so overlap is free. */
export const LOOKBACK_HOURS = 72
/** The rolling window served by /api/feed. */
export const WINDOW_DAYS = 7
export const WINDOW_MAX = 300
/** New items processed per run (newest first); the rest wait for the next run. */
export const MAX_NEW_PER_RUN = 20
/** A source item that fails permanently this many runs is given up on (transient failures don't count). */
export const MAX_ATTEMPTS = 3
/** Stored stories re-tagged per run after TAG_VERSION changes. */
export const MAX_RETAG_PER_RUN = 15
const SEEN_DAYS = 14
const METRIC_STORIES_MAX = 3_000
const METRIC_RUNS_MAX = 1_000
/** SEC fair access is 10 requests/second; stay under it. */
const SEC_PER_SECOND = 8

export type Outcome = 'stored' | 'duplicate' | 'irrelevant' | 'rejected' | 'failed'

/** One ingested source item, as recorded for evals. */
export type StoryMetric = {
  id: string
  storyId?: string
  outcome: Outcome
  sourceKind: RawItem['kind']
  sourceName: string
  symbol: string
  form?: string
  url: string
  publishedAt: string
  ingestedAt: string
  /** ingestedAt − publishedAt. */
  freshnessSec: number
  calls: CallMetric[]
  costUsd?: number
  /** The decision model's probabilities. */
  signal?: Signal
  /** What propose() returns for DEFAULT_MANDATE and the live indexes at ingest time. */
  proposalKind?: Proposal['kind']
  duplicateOf?: string
  error?: string
  /** The failure was transient (429, 5xx, timeout): the item is retried without counting an attempt. */
  transient?: boolean
}

export type RunRecord = {
  at: string
  durationMs: number
  universe: 'live' | 'fallback'
  companies: number
  fetched: number
  alreadySeen: number
  candidates: number
  exactDuplicates: number
  deferred: number
  outcomes: Record<Outcome, number>
  /** Stored stories re-tagged because their tags came from older questions (TAG_VERSION). */
  retagged?: number
  /** Stored stories given a topic (stored before topics existed). */
  topicsAdded?: number
  costUsd: number
  errors: string[]
}

export type StoriesDoc = { items: NewsItem[]; updatedAt: string }
export type StateDoc = {
  seen: Record<string, string>
  attempts: Record<string, number>
  ciks?: { at: string; map: Record<string, number> }
  /** When the last run finished its write-back (served by /api/feed as "Checked … ago"). */
  lastRunAt?: string
  /** How many errors the last run reported (a failing source, an item the model call failed on, a missing key). */
  lastRunErrors?: number
  /** Start of the current streak of runs with errors; null once a run is clean. */
  failingSince?: string | null
}
export type MetricsDoc = { stories: StoryMetric[]; runs: RunRecord[] }

export type IngestDeps = {
  store: Store
  env: Record<string, string | undefined>
  fetch?: Fetcher
  now?: () => Date
  /** Stop starting new items after this long (the function's maxDuration is 300 s). */
  budgetMs?: number
  /** Override the rate limits (tests use high ones). */
  secPerSecond?: number
  llmPerSecond?: number
}

/** Short stable id for a source item, safe in URLs and React keys. */
export function storyId(raw: Pick<RawItem, 'id' | 'kind' | 'accession'>): string {
  if (raw.kind === 'sec' && raw.accession) return `sec-${raw.accession}`
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let i = 0; i < raw.id.length; i++) {
    const c = raw.id.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0
  }
  return `rss-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

/** Live target baskets of every stock-only Bankr index, for the eval label. Empty on failure. */
export async function loadBaskets(fetcher: Fetcher): Promise<Basket[]> {
  try {
    const list = await fetcher('https://api.bankr.bot/indexes?chain=base&kind=stocks&limit=50', { signal: AbortSignal.timeout(8_000) })
    if (!list.ok) return []
    const { items } = (await list.json()) as { items: { address: string; kind: string }[] }
    const out: Basket[] = []
    for (const i of items.filter((x) => x.kind === 'stocks')) {
      const res = await fetcher(`https://api.bankr.bot/indexes/${i.address}?chain=base`, { signal: AbortSignal.timeout(8_000) })
      if (!res.ok) continue
      const d = (await res.json()) as { address: string; symbol: string; name: string; components: { symbol: string; targetBps: number }[] }
      out.push({ address: d.address, symbol: d.symbol, name: d.name, weights: Object.fromEntries(d.components.map((c) => [c.symbol, c.targetBps])) })
    }
    return out
  } catch { return [] }
}

const maxP = (r: Record<string, number | undefined>) => Math.max(0, ...Object.values(r).map((v) => v ?? 0))

export async function runIngest(deps: IngestDeps): Promise<RunRecord> {
  const now = deps.now ?? (() => new Date())
  const fetcher = deps.fetch ?? fetch
  const t0 = now().getTime()
  const budget = deps.budgetMs ?? 240_000
  const key = deps.env.BANKR_LLM_KEY ?? ''
  const errors: string[] = []
  const err = (where: string, e: unknown) => errors.push(`${where}: ${scrub(e instanceof Error ? e.message : String(e), key)}`)
  const outcomes: Record<Outcome, number> = { stored: 0, duplicate: 0, irrelevant: 0, rejected: 0, failed: 0 }

  const [storiesDoc, stateDoc, metricsDoc] = await Promise.all([
    deps.store.read<StoriesDoc>(KEYS.stories), deps.store.read<StateDoc>(KEYS.state), deps.store.read<MetricsDoc>(KEYS.metrics),
  ])
  const stories = storiesDoc?.items ?? []
  const state: StateDoc = { seen: {}, attempts: {}, ...stateDoc }
  const metrics: MetricsDoc = { stories: [], runs: [], ...metricsDoc }

  // 1. Universe (live from Bankr) and SEC identities (cached for a week).
  const { companies: base, live } = await loadUniverse(fetcher)
  let ua: string | undefined
  try { ua = secUserAgent(deps.env.SEC_CONTACT) } catch (e) { err('sec', e) }
  const sec = rateLimited(fetcher, deps.secPerSecond ?? SEC_PER_SECOND)
  let companies: Company[] = base
  const cikFresh = state.ciks && t0 - new Date(state.ciks.at).getTime() < 7 * 86_400_000
  if (cikFresh) companies = base.map((c) => ({ ...c, cik: state.ciks!.map[c.ticker] }))
  if (ua && (!cikFresh || companies.some((c) => !c.cik))) {
    companies = await resolveCiks(base, sec, ua)
    state.ciks = { at: now().toISOString(), map: Object.fromEntries(companies.filter((c) => c.cik).map((c) => [c.ticker, c.cik!])) }
  }
  const bySymbol = new Map(companies.map((c) => [c.symbol, c]))

  // 2. Fetch. One failing source never stops the run.
  const since = new Date(t0 - LOOKBACK_HOURS * 3_600_000)
  const fetched: RawItem[] = []
  for (const c of companies) {
    if (ua && c.cik) { try { fetched.push(...(await secFilings(c, since, sec, ua))) } catch (e) { err(`sec ${c.ticker}`, e) } }
    try { fetched.push(...(await newsroomItems(c, since, fetcher))) } catch (e) { err(`newsroom ${c.ticker}`, e) }
  }

  // 3. Exact dedupe: ids seen in earlier runs, then repeats within this batch (same URL in two feeds).
  const fresh = fetched.filter((r) => !state.seen[r.id])
  const unique = [...new Map(fresh.map((r) => [r.id, r])).values()]
  const exactDuplicates = fresh.length - unique.length
  unique.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  // The newest MAX_NEW_PER_RUN, processed oldest first so an original beats its later re-post in dedupe.
  const batch = unique.slice(0, MAX_NEW_PER_RUN).reverse()

  // topic === undefined: stored before topics existed. '' means tried and none was usable (the name falls back).
  const stale = stories.filter((x) => !x.sample && ((x.tagVersion ?? 1) < TAG_VERSION || x.topic === undefined))
  const pricing: Pricing = key && (batch.length || stale.length) ? await fetchPricing(key, fetcher) : {}
  const baskets = batch.length ? await loadBaskets(fetcher) : []
  // The gateway allows 60 requests a minute per key. Waiting happens before each call, so latency excludes it.
  const llmTurn = pacer(deps.llmPerSecond ?? 1)
  const universe = companies.map((c) => ({ symbol: c.symbol, name: c.name }))
  const added: NewsItem[] = []
  let processed = 0
  let runCost = 0

  if (!key && batch.length) errors.push('BANKR_LLM_KEY is not set: nothing tagged or stored')

  for (const raw of key ? batch : []) {
    if (now().getTime() - t0 > budget) break
    processed++
    const c = bySymbol.get(raw.symbol)
    const company = c?.name ?? raw.symbol
    const ingestedAt = now().toISOString()
    const m: StoryMetric = {
      id: raw.id, outcome: 'failed', sourceKind: raw.kind, sourceName: raw.sourceName, symbol: raw.symbol, form: raw.form,
      url: raw.url, publishedAt: raw.publishedAt, ingestedAt, calls: [],
      freshnessSec: Math.round((new Date(ingestedAt).getTime() - new Date(raw.publishedAt).getTime()) / 1000),
    }
    const finish = (o: Outcome, final = true) => {
      m.outcome = o
      outcomes[o]++
      const cost = m.calls.reduce((s, x) => s + (x.costUsd ?? 0), 0)
      if (m.calls.some((x) => x.costUsd !== undefined)) m.costUsd = cost
      runCost += cost
      metrics.stories.push(m)
      if (final) { state.seen[raw.id] = ingestedAt; delete state.attempts[raw.id] }
    }
    const meter = (x: CallMetric) => { x.costUsd = costOf(pricing, x.model, x.inputTokens, x.outputTokens); m.calls.push(x) }

    try {
      // Newsroom titles are compared before spending anything; SEC titles are generic until summarised.
      if (raw.kind === 'newsroom') {
        const dup = nearDuplicate({ headline: raw.title, symbol: raw.symbol, publishedAt: raw.publishedAt }, [...added, ...stories])
        if (dup) { m.duplicateOf = dup.id; finish('duplicate'); continue }
      }

      // 4. Source text for the model (never stored).
      const isReport = raw.form === '10-Q' || raw.form === '10-K'
      const text = raw.kind === 'sec' ? (isReport ? '' : await secExcerpt(raw, c?.cik ?? 0, sec, ua ?? '')) : (raw.excerpt ?? '')
      const meta = isReport ? filingCard({ company, form: raw.form!, title: raw.title, url: raw.url, publishedAt: raw.publishedAt }) : undefined

      // 5. Tag.
      await llmTurn()
      const tagged = await tagStoryMetered(
        { headline: raw.title, summary: (meta?.summary ?? text).slice(0, 2_000) || raw.title }, key,
        { universe, fetcher, signal: AbortSignal.timeout(20_000) },
      )
      meter(tagged.metric)
      m.signal = tagged.signal
      if (maxP(tagged.signal.themes) < THEME_THRESHOLD) { finish('irrelevant'); continue }

      // 6. Summarise (10-Q/10-K cards come from metadata).
      let card: Card | null = meta ?? null
      if (!card) {
        if (!text.trim()) { m.error = 'no source text'; finish('rejected'); continue }
        await llmTurn()
        const s = await summarize({ company, sourceName: raw.sourceName, url: raw.url, title: raw.title, publishedAt: raw.publishedAt, text }, key,
          { fetcher, signal: AbortSignal.timeout(45_000) })
        meter(s.metric)
        card = s.card
      }
      if (!card) { m.error = 'summary failed the checks'; finish('rejected'); continue }

      // 7. Near-duplicate on the written headline (catches an 8-K and a press release about one event).
      const dup = nearDuplicate({ headline: card.headline, symbol: raw.symbol, publishedAt: raw.publishedAt }, [...added, ...stories])
      if (dup) { m.duplicateOf = dup.id; finish('duplicate'); continue }

      const item: NewsItem = {
        id: storyId(raw), sample: false, headline: card.headline, summary: card.summary,
        source: { name: raw.sourceName, url: raw.url, kind: raw.kind }, publishedAt: raw.publishedAt, ingestedAt, symbol: raw.symbol,
        topic: card.topic ?? '',
        facts: card.facts.map((f) => ({ text: f.text, quote: f.quote, cite: f.cite })), opinions: card.opinions,
        signal: tagged.signal, taggedBy: 'model', tagVersion: TAG_VERSION,
      }
      m.storyId = item.id
      m.proposalKind = propose(item.signal, DEFAULT_MANDATE, baskets).kind
      added.push(item)
      finish('stored')
    } catch (e) {
      m.error = scrub(e instanceof Error ? e.message : String(e), key)
      // Rate limits (429), server errors, timeouts and network failures say nothing about the item: retry it next
      // run without counting. Only permanent failures count toward MAX_ATTEMPTS. An item that keeps failing
      // transiently stops being retried when it leaves the LOOKBACK_HOURS window.
      if (isTransient(e)) {
        m.transient = true
        finish('failed', false)
      } else {
        const n = (state.attempts[raw.id] ?? 0) + 1
        state.attempts[raw.id] = n
        finish('failed', n >= MAX_ATTEMPTS)
      }
      err(`item ${raw.id}`, e)
    }
  }

  // 8. Refresh stored stories, a few per run (on their headline and summary): re-tag those from older questions,
  //    and give a topic to those stored before topics existed (it names a proposed index).
  let retagged = 0
  let topicsAdded = 0
  let topicsTried = 0
  if (key) {
    for (const s of stale.slice(0, MAX_RETAG_PER_RUN)) {
      if (now().getTime() - t0 > budget) break
      try {
        if ((s.tagVersion ?? 1) < TAG_VERSION) {
          await llmTurn()
          const t = await tagStoryMetered({ headline: s.headline, summary: s.summary }, key, { universe, fetcher, signal: AbortSignal.timeout(20_000) })
          runCost += costOf(pricing, t.metric.model, t.metric.inputTokens, t.metric.outputTokens) ?? 0
          s.signal = t.signal
          s.tagVersion = TAG_VERSION
          retagged++
        }
        if (s.topic === undefined) {
          await llmTurn()
          const t = await topicFor({ headline: s.headline, summary: s.summary }, key, { fetcher, signal: AbortSignal.timeout(20_000) })
          runCost += costOf(pricing, t.metric.model, t.metric.inputTokens, t.metric.outputTokens) ?? 0
          s.topic = t.topic ?? ''
          topicsTried++
          if (t.topic) topicsAdded++
        }
      } catch (e) { err(`refresh ${s.id}`, e) }
    }
  }

  // 9. Rolling window, pruning, write-back.
  const cutoff = t0 - WINDOW_DAYS * 86_400_000
  const items = [...added, ...stories]
    .filter((s) => new Date(s.publishedAt).getTime() >= cutoff)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, WINDOW_MAX)
  const seenCutoff = t0 - SEEN_DAYS * 86_400_000
  state.seen = Object.fromEntries(Object.entries(state.seen).filter(([, at]) => new Date(at).getTime() >= seenCutoff))
  state.lastRunAt = new Date(t0).toISOString()
  state.lastRunErrors = errors.length
  state.failingSince = errors.length ? (stateDoc?.lastRunErrors ? stateDoc.failingSince ?? state.lastRunAt : state.lastRunAt) : null

  const run: RunRecord = {
    at: state.lastRunAt, durationMs: now().getTime() - t0, universe: live ? 'live' : 'fallback', companies: companies.length,
    fetched: fetched.length, alreadySeen: fetched.length - fresh.length, candidates: unique.length, exactDuplicates,
    deferred: unique.length - processed, outcomes, retagged, topicsAdded,
    costUsd: runCost,
    errors: errors.slice(0, 30),
  }
  metrics.runs = [...metrics.runs, run].slice(-METRIC_RUNS_MAX)
  metrics.stories = metrics.stories.slice(-METRIC_STORIES_MAX)

  if (added.length || retagged || topicsTried || !storiesDoc) await deps.store.write(KEYS.stories, { items, updatedAt: run.at } satisfies StoriesDoc)
  await deps.store.write(KEYS.state, state)
  await deps.store.write(KEYS.metrics, metrics)
  return run
}
