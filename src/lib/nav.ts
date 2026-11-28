/**
 * NAV per token over time, read from the chain: Bankr's IndexLens `navUsdE18` asked at past blocks (Bankr's API has no
 * history). Shared by the server routes that cache it for everyone (api/nav-history.ts, api/nav-change.ts) and by the
 * browser's fallback when those routes can't answer. No browser-only or server-only code here.
 */
import type { Address } from 'viem'

export type NavRange = 'hours' | 'days' | 'weeks'
export type NavPoint = { t: number; nav: number }
export type NavHistory = { range: NavRange; points: NavPoint[]; generatedAt: string }
export type NavChange = { change: Record<string, number>; generatedAt: string }

/** Base produces a block every 2 seconds, so a time in the past maps to a block without a lookup. */
export const BLOCK_SECONDS = 2
/** One point an hour for 48 hours, one a day for up to 60 days, one a week for up to 52 weeks. */
export const NAV_RANGES: Record<NavRange, { stepSeconds: number; points: number }> = {
  hours: { stepSeconds: 3600, points: 48 },
  days: { stepSeconds: 86_400, points: 60 },
  weeks: { stepSeconds: 604_800, points: 52 },
}
/**
 * How long one answer serves everyone, in seconds: `fresh` at the CDN, then up to `stale` more while a new one is
 * fetched behind it. A point is at most one step apart, so a chart never needs to be newer than a fraction of a step.
 */
export const NAV_CACHE: Record<NavRange | 'change', { fresh: number; stale: number }> = {
  hours: { fresh: 600, stale: 1800 },
  days: { fresh: 3600, stale: 21_600 },
  weeks: { fresh: 21_600, stale: 86_400 },
  change: { fresh: 600, stale: 1800 },
}
export const isNavRange = (v: unknown): v is NavRange => v === 'hours' || v === 'days' || v === 'weeks'
export const isAddressText = (v: unknown): v is Address => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v)

/** What the reads need from a chain client; each caller passes closures over its own client. */
export type NavReads = {
  head: () => Promise<bigint>
  /** `IndexLens.navUsdE18(vault)` at `blockNumber`: [nav, circulating, navPerShareE18, complete]. */
  navUsdE18: (vault: Address, blockNumber: bigint) => Promise<readonly [bigint, bigint, bigint, boolean]>
}

/** NAV per token at a block, or null when the lens could not price the whole basket there or the call fails. */
async function navAt(reads: NavReads, vault: Address, blockNumber: bigint): Promise<number | null> {
  try {
    const r = await reads.navUsdE18(vault, blockNumber)
    return r[3] && r[2] > 0n ? Number(r[2]) / 1e18 : null
  } catch { return null }
}

/**
 * The points of one chart, oldest first. Never asks for a block before the index was created (`createdMs`, when
 * known), and drops a point the lens could not price, so the line never shows a made-up value.
 */
export async function readNavHistory(reads: NavReads, vault: Address, range: NavRange, createdMs?: number, now = Date.now()): Promise<NavPoint[]> {
  const { stepSeconds, points } = NAV_RANGES[range]
  const head = await reads.head()
  const ageSeconds = createdMs && createdMs < now ? (now - createdMs) / 1000 : Infinity
  const n = Math.min(points, Math.floor(ageSeconds / stepSeconds))
  const read = await Promise.all(Array.from({ length: n + 1 }, (_, i) => n - i).map(async (back): Promise<NavPoint | null> => {
    const block = head - BigInt(Math.round((back * stepSeconds) / BLOCK_SECONDS))
    if (block <= 0n) return null
    const nav = await navAt(reads, vault, block)
    return nav === null ? null : { t: now - back * stepSeconds * 1000, nav }
  }))
  return read.filter((x): x is NavPoint => x !== null)
}

/**
 * The 24-hour change in NAV per token, in percent, keyed by lowercase address: the lens now and at the block 24
 * hours ago. An index with no complete NAV at either block (one younger than a day, say) has no entry.
 */
export async function readNavChange24h(reads: NavReads, vaults: Address[]): Promise<Record<string, number>> {
  const head = await reads.head()
  const past = head - BigInt(86_400 / BLOCK_SECONDS)
  const out: Record<string, number> = {}
  await Promise.all(vaults.map(async (v) => {
    const [now, then] = await Promise.all([navAt(reads, v, head), navAt(reads, v, past)])
    if (now !== null && then !== null) out[v.toLowerCase()] = ((now - then) / then) * 100
  }))
  return out
}
