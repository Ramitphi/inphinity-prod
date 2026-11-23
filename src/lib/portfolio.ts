/**
 * Portfolio logic that doesn't need React: which indexes to check balances of when Bankr's API is down, and what a
 * holding is worth when the onchain NAV is incomplete. No browser-only code (storage is passed in), so tests run it.
 */
import type { Address } from 'viem'

/** The fields the Portfolio needs for an index. A subset of the API's IndexSummary. */
export type KnownIndex = { address: Address; symbol: string; name: string }

/**
 * Every live stock-only Bankr index on Base on 23 Nov 2026 (`/indexes?kind=stocks`). Used with the last list cached
 * in the browser when Bankr's API is unavailable, so balances can still be read onchain. Add new ones as they appear;
 * the cached list covers the gap.
 */
export const KNOWN_STOCK_INDEXES: KnownIndex[] = [
  { address: '0xfb6c6bad1ab0c4a14ac7b86593c3f099b615df41', symbol: 'SPACE', name: 'Space & AI' },
  { address: '0x4a2f6e708868d503fd6401c24dd13bb44136591f', symbol: 'MAG7', name: 'MAG7' },
  { address: '0xfbc906144e4919ec075fe2edec2a18583177eb3f', symbol: 'CSUITE', name: 'C-Suite' },
  { address: '0x0bf9b1d2de9215d8777aa87fc4071079f0f87129', symbol: 'COMPUTE', name: 'Compute Buildout' },
]

export const INDEX_CACHE_KEY = 'inphinity.indexes.v1'
export const NAV_CACHE_KEY = 'inphinity.nav.v1'

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>
const isAddr = (a: unknown): a is Address => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a)

/** Reads JSON from storage; null when storage is blocked, empty or holds bad JSON. */
function readJson(storage: Storage | undefined, key: string): unknown {
  try { const raw = storage?.getItem(key); return raw ? JSON.parse(raw) : null } catch { return null }
}
function writeJson(storage: Storage | undefined, key: string, value: unknown) {
  try { storage?.setItem(key, JSON.stringify(value)) } catch { /* storage full or blocked: not essential */ }
}

/** The last index list that loaded from Bankr, saved in the browser. Never throws. */
export function readCachedIndexes(storage: Storage | undefined): KnownIndex[] {
  const v = readJson(storage, INDEX_CACHE_KEY)
  if (!Array.isArray(v)) return []
  return (v as Partial<KnownIndex>[]).filter((x): x is KnownIndex => !!x && isAddr(x.address) && typeof x.symbol === 'string')
    .map((x) => ({ address: x.address, symbol: x.symbol, name: typeof x.name === 'string' ? x.name : x.symbol }))
}

export function writeCachedIndexes(storage: Storage | undefined, list: KnownIndex[]) {
  writeJson(storage, INDEX_CACHE_KEY, list.map(({ address, symbol, name }) => ({ address, symbol, name })))
}

/** Lists merged by address (first wins), so the API's list comes first, then the cache, then the constant. */
export function mergeIndexes(...lists: KnownIndex[][]): KnownIndex[] {
  const seen = new Set<string>()
  const out: KnownIndex[] = []
  for (const list of lists) for (const i of list) {
    const k = i.address.toLowerCase()
    if (!seen.has(k)) { seen.add(k); out.push(i) }
  }
  return out
}

/** Last good NAV per share by lowercase index address, with when it was seen (ms). */
export type NavCache = Record<string, { usd: number; at: number }>

export function readNavCache(storage: Storage | undefined): NavCache {
  const v = readJson(storage, NAV_CACHE_KEY)
  if (!v || typeof v !== 'object') return {}
  return Object.fromEntries(Object.entries(v as Record<string, { usd?: unknown; at?: unknown }>)
    .filter(([, x]) => typeof x?.usd === 'number' && x.usd > 0 && typeof x.at === 'number')) as NavCache
}

export function writeNavCache(storage: Storage | undefined, cache: NavCache) {
  writeJson(storage, NAV_CACHE_KEY, cache)
}

/** `IndexLens.navUsdE18(vault)`: (nav, circulating, navPerShareE18, complete). */
export type LensNav = readonly [bigint, bigint, bigint, boolean]

/** Where a value came from: the lens now, a last-known price (API or this browser), or not known yet. */
export type NavStatus = 'live' | 'last-known' | 'updating'
export type ResolvedNav = { navPerShare?: number; status: NavStatus; asOf?: string | number }

const good = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/**
 * NAV per share for a holding. The lens is used only when `complete` is true and the price is above zero: when a
 * component's price is stale the lens returns complete=false with zeros, which must not read as "worth $0". Then the
 * API's NAV per share (last known), then this browser's last good value, else "updating".
 */
export function resolveNav(input: { lens?: LensNav; api?: { navPerShareUsd: number | null; navAsOf?: string }; cached?: { usd: number; at: number } }): ResolvedNav {
  const { lens, api, cached } = input
  if (lens && lens[3] && lens[2] > 0n) return { navPerShare: Number(lens[2]) / 1e18, status: 'live' }
  if (api && good(api.navPerShareUsd)) return { navPerShare: api.navPerShareUsd, status: 'last-known', asOf: api.navAsOf }
  if (cached && good(cached.usd)) return { navPerShare: cached.usd, status: 'last-known', asOf: cached.at }
  return { status: 'updating' }
}

/** Totals for the Portfolio: what is counted, and whether any part is an estimate or missing. */
export function portfolioTotals(positions: { valueUsd?: number; nav: ResolvedNav }[]) {
  const investedUsd = positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0)
  const lastKnown = positions.filter((p) => p.nav.status === 'last-known').length
  const updating = positions.filter((p) => p.nav.status === 'updating' || p.valueUsd === undefined).length
  return { investedUsd, lastKnown, updating, estimated: lastKnown + updating > 0 }
}
