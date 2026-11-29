/**
 * GET /api/index-detail?address=0x… → Bankr's detail for one index (`bankrApi.getIndex`, normalised): what the index
 * page shows and trades from. Same for every visitor, so the CDN keeps it (`BANKR_EDGE_CACHE`) and each instance for
 * a few seconds, instead of every browser waiting on Bankr's API before the page can draw (DECISIONS §42).
 *
 * Bankr's 404 passes through as a 404 (cached a minute), so the page still says "not listed". Any other failure is a
 * 502 that isn't cached; the browser then asks Bankr itself (`viaEdge` in src/hooks/bankr.ts). Only GET is exported.
 */
import { BANKR_EDGE_CACHE, BankrApiError, bankrApi, type IndexDetail } from '../src/lib/bankr.js'
import { isAddressText } from '../src/lib/nav.js'
import { createLimiter, memoBy, tooMany } from '../src/lib/ratelimit.js'

export type Deps = { get: (address: string) => Promise<IndexDetail> }
const limiter = createLimiter(120)
const cached = memoBy<IndexDetail>(10_000, 300)
export const resetIndexDetailForTests = () => { limiter.reset(); cached.reset() }

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (limiter.limited(req)) return tooMany()
  const address = new URL(req.url).searchParams.get('address')
  if (!isAddressText(address)) {
    return Response.json({ error: 'address must be a 0x address' }, { status: 400, headers: { 'cache-control': 'public, s-maxage=3600' } })
  }
  const key = address.toLowerCase()
  try {
    const detail = await cached.get(key, () => deps.get(key))
    return Response.json(detail, { headers: { 'cache-control': BANKR_EDGE_CACHE } })
  } catch (e) {
    if (e instanceof BankrApiError && e.status === 404) {
      return Response.json({ error: 'Bankr does not list this index' }, { status: 404, headers: { 'cache-control': 'public, s-maxage=60' } })
    }
    console.error(e)
    return Response.json({ error: 'Bankr is unavailable right now' }, { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}

export const GET = (req: Request) => handle(req, { get: (address) => bankrApi.getIndex(address) })
