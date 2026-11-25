/**
 * GET /api/recommend?m=<rule set>&v=<stories version>: AI picks for the Feed's stories under one rule set
 * (src/lib/recommend-server.ts). `m` is mandateKey(rules) and must be canonical; `v` must equal the stored stories'
 * `updatedAt` (what /api/feed returns), so neither can be varied to bust the cache. Anything else gets a quick
 * answer with no model call.
 *
 * The CDN caches each URL for 15 minutes, so people with the same rules share one answer. No key, no Blob store, a
 * stale version, a busy throttle or a spent daily budget all return an empty set of picks with a note; the Feed then
 * shows the rules' proposals. Upstream error text is logged, never returned.
 */
import { loadBaskets, type StoriesDoc, WINDOW_DAYS } from '../src/lib/ingest.js'
import { parseMandateKey } from '../src/lib/recommend.js'
import { picksFor, type PicksResponse } from '../src/lib/recommend-server.js'
import { KEYS, storeFromEnv, type Store } from '../src/lib/store.js'
import type { Basket } from '../src/lib/mandate.js'

export type { PicksResponse }

// Live index baskets, kept for 5 minutes per function instance (the Bankr API is public and rate-limited per IP).
let basketCache: { at: number; baskets: Basket[] } | null = null
async function baskets(fetcher: typeof fetch): Promise<Basket[]> {
  if (basketCache && Date.now() - basketCache.at < 300_000) return basketCache.baskets
  const b = await loadBaskets(fetcher)
  if (b.length) basketCache = { at: Date.now(), baskets: b }
  return b
}

// The stories doc, kept for 30 s per instance; re-read at most every 5 s when a request names a different version
// (new stories may have landed), so junk versions can't turn into a Blob read each.
let storiesCache: { at: number; doc: StoriesDoc | null } | null = null
async function storiesDoc(store: Store, v: string): Promise<StoriesDoc | null> {
  const age = storiesCache ? Date.now() - storiesCache.at : Infinity
  const matches = storiesCache && (storiesCache.doc?.updatedAt ?? '') === v
  if (storiesCache && (age < 5_000 || (age < 30_000 && matches))) return storiesCache.doc
  const doc = await store.read<StoriesDoc>(KEYS.stories)
  storiesCache = { at: Date.now(), doc }
  return doc
}

// Best-effort per-instance limit per client IP. The real per-IP limit is a Vercel WAF rule (DECISIONS §17).
const PER_IP_PER_MIN = 30
const hits = new Map<string, { start: number; n: number }>()
function limited(request: Request): boolean {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const t = Date.now()
  if (hits.size > 5_000) for (const [k, h] of hits) if (t - h.start > 60_000) hits.delete(k)
  const h = hits.get(ip)
  if (!h || t - h.start > 60_000) { hits.set(ip, { start: t, n: 1 }); return false }
  return ++h.n > PER_IP_PER_MIN
}

const json = (body: unknown, status: number, cache: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache, ...extra } })

/** For tests: forget the per-instance caches and counters. */
export function resetForTests() { basketCache = null; storiesCache = null; hits.clear() }

/** What the handler needs from outside; tests pass a memory store and a mocked fetch. */
export type Deps = {
  env: Record<string, string | undefined>
  store: Store | null
  /** Used for the Bankr API (baskets) and the LLM gateway. */
  fetcher?: typeof fetch
  lockSettleMs?: number
}

export function GET(request: Request): Promise<Response> {
  return handle(request, { env: process.env, store: storeFromEnv(process.env, request) })
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  if (limited(request)) return json({ error: 'too many requests' }, 429, 'no-store', { 'retry-after': '60' })
  const params = new URL(request.url).searchParams
  const m = parseMandateKey(params.get('m'))
  if (!m) return json({ error: 'bad, missing or non-canonical rule set (m)' }, 400, 'public, s-maxage=3600')
  const v = params.get('v') ?? ''
  const empty = (note: string, extra: Partial<PicksResponse> = {}): PicksResponse =>
    ({ picks: {}, model: 'none', rulesOnly: 0, note, generatedAt: new Date().toISOString(), ...extra })

  // A key just for AI picks keeps its own Bankr budget and rate limit, apart from the ingest job's.
  const key = deps.env.BANKR_RECOMMEND_KEY?.trim() || deps.env.BANKR_LLM_KEY?.trim()
  if (!key) return json(empty('AI picks are off (no Bankr key is set); cards follow the rules.'), 200, 'public, s-maxage=300')
  const store = deps.store
  if (!store) return json(empty('No stored stories; cards follow the rules.'), 200, 'public, s-maxage=300')

  try {
    const doc = await storiesDoc(store, v)
    const version = doc?.updatedAt ?? ''
    if (v !== version) return json(empty('Stories have changed; ask again with the current version.', { version }), 200, 'public, s-maxage=60')
    const cutoff = Date.now() - WINDOW_DAYS * 86_400_000
    const stories = (doc?.items ?? []).filter((s) => new Date(s.publishedAt).getTime() >= cutoff)
    const fetcher = deps.fetcher ?? fetch
    const out = await picksFor({ stories, baskets: await baskets(fetcher), m, key, store, env: deps.env, fetcher, lockSettleMs: deps.lockSettleMs })
    console.log(`recommend ${JSON.stringify({ picks: Object.keys(out.picks).length, rulesOnly: out.rulesOnly, note: out.note })}`)
    // Full answers are cached longer; busy answers only briefly (the browser asks again); partial ones in between.
    const cache = out.retryAfterMs ? 'public, s-maxage=5' : out.note ? 'public, s-maxage=120' : 'public, s-maxage=900, stale-while-revalidate=900'
    return json(out, 200, cache)
  } catch (e) {
    console.error(`recommend failed: ${(e instanceof Error ? e.message : String(e)).split(key).join('[key]').slice(0, 300)}`)
    return json(empty('AI picks are unavailable right now; cards follow the rules.'), 200, 'public, s-maxage=60')
  }
}
