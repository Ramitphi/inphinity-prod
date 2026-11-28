/**
 * GET /api/nav-history?address=0x…&range=hours|days|weeks → the points of an index's price chart (NAV per token, read
 * from the chain at past blocks; src/lib/nav.ts). The index's creation time comes from Bankr's API here, not from the
 * caller, so no block before it is asked for and the cache key is only the address and the range.
 *
 * The answer is the same for every visitor, so the CDN keeps it (10 minutes for hours, an hour for days, six hours
 * for weeks, each with a stale-while-revalidate window) and each instance keeps it per address and range. The chain
 * is read once per window however many people open the page, instead of once per browser. Only GET is exported.
 */
import type { Address } from 'viem'
import { rpcClient } from '../server/sync.js'
import { BANKR, bankrApi, lensAbi } from '../src/lib/bankr.js'
import { NAV_CACHE, isAddressText, isNavRange, readNavHistory, type NavHistory, type NavReads } from '../src/lib/nav.js'
import { createLimiter, memoBy, tooMany } from '../src/lib/ratelimit.js'

const limiter = createLimiter(60)
const cached = memoBy<NavHistory>(5 * 60_000)
/** When each index was created, per instance for a day (NaN when Bankr gives no usable date). */
const created = memoBy<number>(86_400_000, 500)
export const resetNavHistoryForTests = () => { limiter.reset(); cached.reset(); created.reset() }

/**
 * Creation time in ms from Bankr's index detail. Throws when Bankr does not answer for the address (not an index, or
 * Bankr is down); the route then reads nothing from the chain, so a made-up address costs one API call, not ~50 reads.
 */
const createdMsOf = (vault: Address) => created.get(vault.toLowerCase(), async () => Date.parse((await bankrApi.getIndex(vault)).createdAt))

/** Chain reads through the server's RPC (the `RPC_URL` Secret, or the public Base RPC). */
export function serverReads(): NavReads {
  const client = rpcClient()
  return {
    head: () => client.getBlockNumber(),
    navUsdE18: (vault: Address, blockNumber: bigint) => client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [vault], blockNumber }),
  }
}

const bad = (error: string) => Response.json({ error }, { status: 400, headers: { 'cache-control': 'public, s-maxage=3600' } })

export async function GET(req: Request): Promise<Response> {
  if (limiter.limited(req)) return tooMany()
  const q = new URL(req.url).searchParams
  const address = q.get('address')
  const range = q.get('range')
  if (!isAddressText(address)) return bad('address must be a 0x address')
  if (!isNavRange(range)) return bad('range must be hours, days or weeks')
  const vault: Address = address
  let createdMs: number
  try {
    createdMs = await createdMsOf(vault)
  } catch {
    // Unknown to Bankr, or Bankr is down: the browser falls back to its own read when it gets a non-200.
    return Response.json({ error: 'not a known index' }, { status: 404, headers: { 'cache-control': 'public, s-maxage=60' } })
  }
  try {
    const body = await cached.get(`${vault.toLowerCase()}:${range}`, async () => ({
      range, points: await readNavHistory(serverReads(), vault, range, Number.isFinite(createdMs) ? createdMs : undefined), generatedAt: new Date().toISOString(),
    }))
    if (body.points.length < 2) cached.reset()
    const { fresh, stale } = NAV_CACHE[range]
    // An empty answer (the RPC had no history just then) is not kept long.
    const cache = body.points.length > 1 ? `public, s-maxage=${fresh}, stale-while-revalidate=${stale}` : 'public, s-maxage=30'
    return Response.json(body, { headers: { 'cache-control': cache } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'price history is unavailable right now' }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
}
