/**
 * GET /api/feed: the Feed's stories.
 *
 * Serves the real stories the ingest job stored in Vercel Blob (api/cron/ingest.ts: SEC filings and company newsrooms,
 * tagged by Bankr's decision model and summarised). Falls back to the hand-written samples, with a `note`, when no
 * Blob store is connected or nothing has been ingested yet. No model runs here.
 *
 * The CDN caches the response for 5 minutes (stories change at most every 15).
 */
import { SAMPLE_NEWS, type NewsItem } from '../src/lib/news.js'
import { WINDOW_DAYS, type StoriesDoc } from '../src/lib/ingest.js'
import { KEYS, NO_STORE, storeFromEnv } from '../src/lib/store.js'

export type FeedResponse = {
  items: NewsItem[]
  /** Who tagged the stories: the decision model (real stories) or hand-written (samples). */
  tagger: 'model' | 'sample'
  source: 'ingest' | 'sample'
  /** Why the samples are shown, when they are. */
  note?: string
  /**
   * When the ingest job last stored stories. In every response; null when nothing has been stored (or the store can't
   * be read), so the Feed can always say how fresh the news is.
   */
  updatedAt: string | null
  generatedAt: string
}

const samples = (note: string, updatedAt: string | null = null): FeedResponse => ({
  items: SAMPLE_NEWS.map((s) => ({ ...s, taggedBy: 'sample' })), tagger: 'sample', source: 'sample', note, updatedAt, generatedAt: new Date().toISOString(),
})

export async function GET(request?: Request): Promise<Response> {
  let body: FeedResponse
  const store = storeFromEnv(process.env, request)
  if (!store) body = samples(NO_STORE)
  else {
    try {
      const doc = await store.read<StoriesDoc>(KEYS.stories)
      const cutoff = Date.now() - WINDOW_DAYS * 86_400_000
      const items = (doc?.items ?? []).filter((s) => new Date(s.publishedAt).getTime() >= cutoff)
      body = items.length
        ? { items, tagger: 'model', source: 'ingest', updatedAt: doc?.updatedAt ?? null, generatedAt: new Date().toISOString() }
        : samples(doc ? `No stories in the last ${WINDOW_DAYS} days` : 'No stories ingested yet', doc?.updatedAt ?? null)
    } catch (e) {
      // The reason goes to the server log only; the public note stays generic.
      console.error(`feed read failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`)
      body = samples('Could not read stored stories')
    }
  }
  return new Response(JSON.stringify(body), {
    headers: {
      'content-type': 'application/json',
      'cache-control': body.source === 'ingest' ? 'public, s-maxage=300, stale-while-revalidate=600' : 'public, s-maxage=60',
    },
  })
}
