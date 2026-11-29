/**
 * GET /api/indexes → Bankr's live stock indexes on Base, by Strength (`bankrApi.listIndexes`): the list the header,
 * the home page and the Stocks page show. The answer is the same for every visitor, so the CDN keeps it
 * (`BANKR_EDGE_CACHE`) and each instance for a few seconds: a page load gets it from Vercel's nearest edge instead of
 * a round trip to Bankr's API (DECISIONS §42). If this route can't answer, the browser asks Bankr itself
 * (`viaEdge` in src/hooks/bankr.ts). Only GET is exported.
 */
import { BANKR_EDGE_CACHE, bankrApi, type IndexSummary } from '../src/lib/bankr.js'
import { createLimiter, memoBy, tooMany } from '../src/lib/ratelimit.js'

export type Deps = { list: () => Promise<IndexSummary[]> }
const limiter = createLimiter(120)
const cached = memoBy<IndexSummary[]>(10_000, 4)
export const resetIndexesForTests = () => { limiter.reset(); cached.reset() }

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (limiter.limited(req)) return tooMany()
  try {
    const items = await cached.get('stocks', deps.list)
    return Response.json({ items, generatedAt: new Date().toISOString() }, { headers: { 'cache-control': BANKR_EDGE_CACHE } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'Bankr is unavailable right now' }, { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}

export const GET = (req: Request) => handle(req, { list: () => bankrApi.listIndexes({ kind: 'stocks', sort: 'strength' }) })
