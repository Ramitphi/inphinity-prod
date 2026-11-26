/** GET /api/stats → trades, wallets and volume on stock indexes, overall and through Inphinity (Builder Code). */
import { db } from '../server/db.js'
import { stats } from '../server/queries.js'
import { maybeSync } from '../server/sync.js'

export async function GET(): Promise<Response> {
  try {
    const sql = db()
    await maybeSync(sql)
    return Response.json(await stats(sql), { headers: { 'cache-control': 'public, s-maxage=60, stale-while-revalidate=300' } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'stats are unavailable right now' }, { status: 503 })
  }
}
