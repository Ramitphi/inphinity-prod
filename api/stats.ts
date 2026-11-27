/**
 * GET /api/stats → trades, wallets and volume on stock indexes, overall and through Inphinity (Builder Code).
 * The answer is the same for everyone, so it is kept 30 s per instance: a query-string variant that misses the CDN
 * cache (`/api/stats?x=1`) reuses it instead of running the full-table aggregate again (security review, 26 Nov 2026).
 */
import { waitUntil } from '@vercel/functions'
import { db } from '../server/db.js'
import { stats } from '../server/queries.js'
import { maybeSync } from '../server/sync.js'
import { createLimiter, memo, tooMany } from '../src/lib/ratelimit.js'

const limiter = createLimiter(60)
const cached = memo<Awaited<ReturnType<typeof stats>>>(30_000)
export const resetStatsForTests = () => { limiter.reset(); cached.reset() }

export async function GET(req?: Request): Promise<Response> {
  if (req && limiter.limited(req)) return tooMany()
  try {
    const body = await cached.get(async () => {
      const sql = db()
      await maybeSync(sql, { waitUntil })
      return stats(sql)
    })
    // While a fresh database is catching up, neither the CDN nor this instance keeps the partial answer.
    if (!body.caughtUp) cached.reset()
    const cache = body.caughtUp ? 'public, s-maxage=60, stale-while-revalidate=300' : 'no-store'
    return Response.json(body, { headers: { 'cache-control': cache } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'stats are unavailable right now' }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
}
