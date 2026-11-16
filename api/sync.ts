/**
 * GET /api/sync: the daily Vercel cron (vercel.json) that catches the indexer up. Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; anything else is refused. Between crons, /api/pnl and /api/stats sync on
 * read when the data is more than a minute old.
 */
import { db } from '../server/db.js'
import { sync } from '../server/sync.js'

export const maxDuration = 60

export async function GET(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const result = await sync(db(), { maxTxs: 500, deadline: Date.now() + 50_000 })
  return Response.json(result)
}
