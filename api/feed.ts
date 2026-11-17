/**
 * GET /api/feed: the Feed's stories, tagged by theme and stock.
 *
 * Runs as a Vercel Function. The Bankr LLM Gateway key is read from the server environment, never from the code:
 *   Vercel → Project → Settings → Environment Variables → BANKR_LLM_KEY (Production; no VITE_ prefix)
 * Use a key with only the LLM Gateway permission and a daily spend budget (bankr.bot/api-keys, bankr.bot/llm).
 *
 * Without the key, or if the gateway fails, the stories keep their hand-written tags and the response says so.
 * Stories are still the samples (src/lib/news.ts) until a news source is chosen.
 *
 * The CDN caches the response for 15 minutes, so the model runs at most about 4 times an hour, however many people
 * open the Feed.
 */
import { SAMPLE_NEWS, tagStory, type NewsItem } from '../src/lib/news.js'

export type FeedResponse = {
  items: NewsItem[]
  tagger: 'model' | 'sample'
  /** Why the model was not used, when it wasn't. Never contains the key. */
  note?: string
  generatedAt: string
}

const TIMEOUT_MS = 8_000

export async function GET(): Promise<Response> {
  const key = process.env.BANKR_LLM_KEY
  let body: FeedResponse
  if (!key) {
    body = { items: SAMPLE_NEWS.map((s) => ({ ...s, taggedBy: 'sample' })), tagger: 'sample', note: 'BANKR_LLM_KEY is not set', generatedAt: new Date().toISOString() }
  } else {
    try {
      const signal = AbortSignal.timeout(TIMEOUT_MS)
      const tagged = await Promise.all(SAMPLE_NEWS.map(async (s) => ({ ...s, signal: await tagStory(s, key, signal), taggedBy: 'model' as const })))
      body = { items: tagged, tagger: 'model', generatedAt: new Date().toISOString() }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      body = { items: SAMPLE_NEWS.map((s) => ({ ...s, taggedBy: 'sample' })), tagger: 'sample', note: `Tagging failed: ${msg.split(key).join('[key]')}`, generatedAt: new Date().toISOString() }
    }
  }
  return new Response(JSON.stringify(body), {
    headers: {
      'content-type': 'application/json',
      // Cache tagged results at the CDN; retry sooner when tagging fell back.
      'cache-control': body.tagger === 'model' ? 'public, s-maxage=900, stale-while-revalidate=300' : 'public, s-maxage=60',
    },
  })
}
