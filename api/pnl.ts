/**
 * GET /api/pnl?wallet=0x… → the wallet's stock-index positions with cost basis and realised P&L. Read-only.
 * Each wallet (and each query-string variant) is its own CDN cache entry, so misses reach the function and Postgres:
 * a best-effort per-IP limit here, and a Vercel WAF rule as the real one (security review, 26 Nov 2026).
 */
import { waitUntil } from '@vercel/functions'
import { db } from '../server/db.js'
import { walletPnl } from '../server/queries.js'
import { maybeSync } from '../server/sync.js'
import { createLimiter, tooMany } from '../src/lib/ratelimit.js'

/** A Portfolio tab asks once a minute; 60 leaves room for several tabs and wallets behind one IP. */
export const PNL_PER_IP_PER_MIN = 60
const limiter = createLimiter(PNL_PER_IP_PER_MIN)
export const resetPnlForTests = () => limiter.reset()

export async function GET(req: Request): Promise<Response> {
  if (limiter.limited(req)) return tooMany()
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
    return Response.json({ error: 'P&L is unavailable right now' }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
}
