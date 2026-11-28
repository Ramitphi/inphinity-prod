/**
 * GET /api/nav-change?addresses=0x…,0x… → the 24-hour change in NAV per token for each index, in percent, keyed by
 * lowercase address (src/lib/nav.ts). The same for every visitor: the CDN keeps it 10 minutes and each instance
 * keeps it per address list, so the Indexes list costs two chain reads per index per window, not per browser.
 * At most 40 addresses; the caller sends them lowercase and sorted so everyone shares one cache entry.
 */
import { NAV_CACHE, isAddressText, readNavChange24h, type NavChange } from '../src/lib/nav.js'
import { createLimiter, memoBy, tooMany } from '../src/lib/ratelimit.js'
import { serverReads } from './nav-history.js'

const limiter = createLimiter(60)
const cached = memoBy<NavChange>(5 * 60_000, 50)
export const resetNavChangeForTests = () => { limiter.reset(); cached.reset() }

export async function GET(req: Request): Promise<Response> {
  if (limiter.limited(req)) return tooMany()
  const list = [...new Set((new URL(req.url).searchParams.get('addresses') ?? '').split(',').filter(Boolean).map((a) => a.toLowerCase()))].sort()
  if (list.length === 0 || list.length > 40 || !list.every(isAddressText)) {
    return Response.json({ error: 'addresses must be 1 to 40 comma-separated 0x addresses' }, { status: 400, headers: { 'cache-control': 'public, s-maxage=3600' } })
  }
  try {
    const body = await cached.get(list.join(','), async () => ({
      change: await readNavChange24h(serverReads(), list.filter(isAddressText)), generatedAt: new Date().toISOString(),
    }))
    const { fresh, stale } = NAV_CACHE.change
    // An empty answer (the RPC had no history just then) is not kept long.
    const empty = Object.keys(body.change).length === 0
    if (empty) cached.reset()
    return Response.json(body, { headers: { 'cache-control': empty ? 'public, s-maxage=30' : `public, s-maxage=${fresh}, stale-while-revalidate=${stale}` } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: '24h changes are unavailable right now' }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
}
