/**
 * GET /api/recommend?m=<rule set>&v=<stories version>: AI picks for the Feed's stories under one rule set
 * (src/lib/recommend-server.ts). `m` is mandateKey(rules); `v` only busts the cache when new stories arrive.
 *
 * The CDN caches each URL for 15 minutes, so people with the same rules share one answer. No key, no Blob store or
 * a spent daily budget all return an empty set of picks with a note; the Feed then shows the rules' proposals.
 */
import { loadBaskets, type StoriesDoc, WINDOW_DAYS } from '../src/lib/ingest.js'
import { parseMandateKey } from '../src/lib/recommend.js'
import { picksFor, type PicksResponse } from '../src/lib/recommend-server.js'
import { KEYS, storeFromEnv } from '../src/lib/store.js'
import type { Basket } from '../src/lib/mandate.js'

export type { PicksResponse }

// Live index baskets, kept for 5 minutes per function instance (the Bankr API is public and rate-limited per IP).
let basketCache: { at: number; baskets: Basket[] } | null = null
async function baskets(): Promise<Basket[]> {
  if (basketCache && Date.now() - basketCache.at < 300_000) return basketCache.baskets
  const b = await loadBaskets(fetch)
  if (b.length) basketCache = { at: Date.now(), baskets: b }
  return b
}

const json = (body: unknown, status: number, cache: string) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } })

export async function GET(request: Request): Promise<Response> {
  const m = parseMandateKey(new URL(request.url).searchParams.get('m'))
  if (!m) return json({ error: 'bad or missing rule set (m)' }, 400, 'no-store')
  const empty = (note: string): PicksResponse => ({ picks: {}, model: 'none', rulesOnly: 0, note, generatedAt: new Date().toISOString() })

  const key = process.env.BANKR_LLM_KEY
  if (!key) return json(empty('AI picks are off (BANKR_LLM_KEY is not set); cards follow the rules.'), 200, 'public, s-maxage=300')
  const store = storeFromEnv(process.env, request)
  if (!store) return json(empty('No stored stories; cards follow the rules.'), 200, 'public, s-maxage=300')

  try {
    const doc = await store.read<StoriesDoc>(KEYS.stories)
    const cutoff = Date.now() - WINDOW_DAYS * 86_400_000
    const stories = (doc?.items ?? []).filter((s) => new Date(s.publishedAt).getTime() >= cutoff)
    const out = await picksFor({ stories, baskets: await baskets(), m, key, store, env: process.env })
    console.log(`recommend ${JSON.stringify({ picks: Object.keys(out.picks).length, rulesOnly: out.rulesOnly, note: out.note })}`)
    // Cache full answers longer; retry sooner when some picks failed.
    return json(out, 200, out.note ? 'public, s-maxage=120' : 'public, s-maxage=900, stale-while-revalidate=900')
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).split(key).join('[key]').slice(0, 200)
    console.error(`recommend failed: ${msg}`)
    return json(empty(`AI picks failed (${msg}); cards follow the rules.`), 200, 'public, s-maxage=60')
  }
}
