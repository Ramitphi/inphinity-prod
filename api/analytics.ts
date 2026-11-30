/**
 * GET /api/analytics → the public analytics behind analytics.inphinity.trade (DECISIONS §44): Inphinity vs all Bankr
 * stock indexes, the last 30 days, per index, and the creates, redeems and claims the app recorded. Counts and sums
 * only, never a wallet. Same for everyone, so the CDN keeps it five minutes and each instance a minute.
 */
import { waitUntil } from '@vercel/functions'
import { db } from '../server/db.js'
import { analytics } from '../server/queries.js'
import { maybeSync } from '../server/sync.js'
import type { Analytics } from '../src/lib/analytics-data.js'
import { createLimiter, memo, tooMany } from '../src/lib/ratelimit.js'

const limiter = createLimiter(60)
const cached = memo<Analytics>(60_000)
export const resetAnalyticsForTests = () => { limiter.reset(); cached.reset() }

export async function GET(req?: Request): Promise<Response> {
  if (req && limiter.limited(req)) return tooMany()
  try {
    const body = await cached.get(async () => {
      const sql = db()
      await maybeSync(sql, { waitUntil })
      return analytics(sql)
    })
    return Response.json(body, { headers: { 'cache-control': 'public, s-maxage=300, stale-while-revalidate=600' } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'analytics are unavailable right now' }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
}
