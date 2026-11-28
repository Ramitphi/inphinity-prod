/**
 * GET /api/nav-change?addresses=0x…,0x… → the 24-hour change in NAV per token for each index, in percent, keyed by
 * lowercase address (src/lib/nav.ts). The same for every visitor: the CDN keeps it 10 minutes and each instance
 * keeps it per address list, so the Indexes list costs two chain reads per index per window, not per browser.
 * At most 40 addresses; the caller sends them lowercase and sorted so everyone shares one cache entry.
 *
 * Only Bankr stock indexes are read (security note on PR #50). Every other address is dropped before any chain read
 * and gets no entry, so a list of made-up addresses costs no RPC calls and can't make new cache keys. The list of
 * stock indexes comes from Bankr's API and is kept 10 minutes per instance. An address not on it triggers one
 * reload at most once a minute, so an index created a moment ago still shows up.
 */
import { NAV_CACHE, isAddressText, readNavChange24h, type NavChange, type NavReads } from '../src/lib/nav.js'
import { bankrApi } from '../src/lib/bankr.js'
import { createLimiter, memoBy, tooMany } from '../src/lib/ratelimit.js'
import { serverReads } from './nav-history.js'

const limiter = createLimiter(60)
const cached = memoBy<NavChange>(5 * 60_000, 50)

/** How long the list of stock indexes is kept, and how soon an unknown address may reload it. */
export const KNOWN_TTL_MS = 10 * 60_000
export const KNOWN_RELOAD_MS = 60_000
let known: { at: number; set: Promise<Set<string>> } | null = null

export const resetNavChangeForTests = () => { limiter.reset(); cached.reset(); known = null }

/** What the handler needs from outside; tests pass fakes. */
export type Deps = {
  /** Addresses of Bankr's stock indexes. */
  listStockIndexes: () => Promise<string[]>
  reads: () => NavReads
  now?: () => number
}

const defaults: Deps = {
  listStockIndexes: async () => (await bankrApi.listIndexes({ kind: 'stocks' })).map((i) => i.address),
  reads: serverReads,
}

function loadKnown(deps: Deps, t: number): Promise<Set<string>> {
  const set = deps.listStockIndexes().then((a) => new Set(a.map((x) => x.toLowerCase())))
  const entry = { at: t, set }
  known = entry
  set.catch(() => { if (known === entry) known = null })
  return set
}

/** The known stock indexes, reloaded once when `list` names one that isn't known and the copy is over a minute old. */
async function knownFor(list: string[], deps: Deps, t: number): Promise<Set<string>> {
  if (!known || t - known.at >= KNOWN_TTL_MS) return loadKnown(deps, t)
  const set = await known.set
  if (list.some((a) => !set.has(a)) && t - known.at >= KNOWN_RELOAD_MS) return loadKnown(deps, t)
  return set
}

export function GET(req: Request): Promise<Response> {
  return handle(req, defaults)
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (limiter.limited(req)) return tooMany()
  const list = [...new Set((new URL(req.url).searchParams.get('addresses') ?? '').split(',').filter(Boolean).map((a) => a.toLowerCase()))].sort()
  if (list.length === 0 || list.length > 40 || !list.every(isAddressText)) {
    return Response.json({ error: 'addresses must be 1 to 40 comma-separated 0x addresses' }, { status: 400, headers: { 'cache-control': 'public, s-maxage=3600' } })
  }
  try {
    const t = (deps.now ?? Date.now)()
    const set = await knownFor(list, deps, t)
    const vaults = list.filter((a) => set.has(a))
    // Nothing to read: no chain call, and the answer is the same for any list of unknown addresses.
    if (vaults.length === 0) return Response.json({ change: {}, generatedAt: new Date(t).toISOString() }, { headers: { 'cache-control': 'public, s-maxage=300' } })
    // Keyed by the known addresses only, so junk added to a real list shares the real list's entry.
    const body = await cached.get(vaults.join(','), async () => ({
      change: await readNavChange24h(deps.reads(), vaults.filter(isAddressText)), generatedAt: new Date().toISOString(),
    }), t)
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
