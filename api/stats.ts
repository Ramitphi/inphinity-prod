/** GET /api/stats → trades, wallets and volume on stock indexes, overall and through Inphinity (Builder Code). */
import { waitUntil } from '@vercel/functions'
import { db } from '../server/db.js'
import { stats } from '../server/queries.js'
import { maybeSync } from '../server/sync.js'

export async function GET(): Promise<Response> {
  try {
    const sql = db()
    await maybeSync(sql, { waitUntil })
    const body = await stats(sql)
    const cache = body.caughtUp ? 'public, s-maxage=60, stale-while-revalidate=300' : 'no-store'
    return Response.json(body, { headers: { 'cache-control': cache } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'stats are unavailable right now' }, { status: 503 })
  }
}
