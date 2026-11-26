/**
 * GET /api/sync: the Vercel cron (vercel.json, every 15 minutes) that catches the P&L indexer up. Protected by
 * CRON_SECRET like the Feed's ingest job (`Authorization: Bearer $CRON_SECRET`; anything else gets 401). Between runs,
 * /api/pnl and /api/stats sync on read when the data is more than a minute old. Needs a connected Postgres
 * (`POSTGRES_URL`); without one it answers 503.
 */
import { authorized, unauthorized } from '../src/lib/cron-auth.js'
import { db } from '../server/db.js'
import { sync } from '../server/sync.js'

export async function GET(req: Request): Promise<Response> {
  if (!authorized(req, process.env.CRON_SECRET)) return unauthorized()
  try {
    const result = await sync(db(), { maxTxs: 500, deadline: Date.now() + 50_000 })
    console.log(`pnl sync ${JSON.stringify(result)}`)
    return Response.json(result, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    console.error(`pnl sync failed: ${(e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 200)}`)
    return Response.json({ error: 'sync failed' }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
}
