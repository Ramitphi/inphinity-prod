/** GET /api/pnl?wallet=0x… → the wallet's stock-index positions with cost basis and realised P&L. Read-only. */
import { waitUntil } from '@vercel/functions'
import { db } from '../server/db.js'
import { walletPnl } from '../server/queries.js'
import { maybeSync } from '../server/sync.js'

export async function GET(req: Request): Promise<Response> {
  const wallet = new URL(req.url).searchParams.get('wallet') ?? ''
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return Response.json({ error: 'wallet must be a 0x address' }, { status: 400 })
  try {
    const sql = db()
    await maybeSync(sql, { waitUntil })
    const body = await walletPnl(sql, wallet)
    // While a fresh database is catching up, don't let the CDN keep serving the partial answer.
    const cache = body.caughtUp ? 'public, s-maxage=20, stale-while-revalidate=60' : 'no-store'
    return Response.json(body, { headers: { 'cache-control': cache } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'P&L is unavailable right now' }, { status: 503 })
  }
}
