/**
 * Feed ordering and call-to-action strength. Ordering only: which stories exist is the ingest job's business.
 * No browser-only code, so tests can import it.
 */
import { STOCK_THRESHOLD, type Signal, type Weights } from './mandate.js'

/** Of the first `window` cards, no one source (or company) may hold more than this share. */
export const MAX_SOURCE_SHARE = 0.4
export const ORDER_WINDOW = 10

/**
 * Newest first, but interleaved so one source can't dominate: within the first `window` cards a source or company
 * appears at most `maxShare × window` times, and the same source is not shown twice in a row while another is
 * available. After the window, newest first with the same no-repeat preference. Stable and deterministic.
 */
export function diversify<T>(items: T[], keys: { source: (t: T) => string; company?: (t: T) => string | undefined; time?: (t: T) => number },
  opts: { window?: number; maxShare?: number } = {}): T[] {
  const window = opts.window ?? ORDER_WINDOW
  const cap = Math.max(1, Math.floor((opts.maxShare ?? MAX_SOURCE_SHARE) * window))
  const time = keys.time
  const remaining = time ? [...items].map((t, i) => ({ t, i })).sort((a, b) => time(b.t) - time(a.t) || a.i - b.i).map((x) => x.t) : [...items]
  const out: T[] = []
  const bySource = new Map<string, number>()
  const byCompany = new Map<string, number>()
  const underCap = (t: T) => {
    if (out.length >= window) return true
    const c = keys.company?.(t)
    return (bySource.get(keys.source(t)) ?? 0) < cap && (c === undefined || (byCompany.get(c) ?? 0) < cap)
  }
  while (remaining.length) {
    const prev = out.length ? keys.source(out[out.length - 1]) : undefined
    let k = remaining.findIndex((t) => underCap(t) && keys.source(t) !== prev)
    if (k < 0) k = remaining.findIndex(underCap)
    if (k < 0) k = 0 // every remaining story is from a capped source: fill with the newest
    const [t] = remaining.splice(k, 1)
    if (out.length < window) {
      bySource.set(keys.source(t), (bySource.get(keys.source(t)) ?? 0) + 1)
      const c = keys.company?.(t)
      if (c !== undefined) byCompany.set(c, (byCompany.get(c) ?? 0) + 1)
    }
    out.push(t)
  }
  return out
}

/**
 * When there aren't enough other sources to interleave (e.g. 16 of 18 cards from one newsroom), ordering alone can't
 * keep a source under the cap. Cards past the cap within the first `window` shown cards go to `more` (shown collapsed
 * as "N more from …"), so one source can't fill the first screen. Nothing is dropped. Input: `diversify`'s order.
 */
export function capDominant<T>(ordered: T[], source: (t: T) => string, opts: { window?: number; maxShare?: number } = {}) {
  const window = opts.window ?? ORDER_WINDOW
  const cap = Math.max(1, Math.floor((opts.maxShare ?? MAX_SOURCE_SHARE) * window))
  const shown: T[] = []
  const more: T[] = []
  const counts = new Map<string, number>()
  for (const t of ordered) {
    const s = source(t)
    const n = counts.get(s) ?? 0
    if (shown.length < window && n >= cap) { more.push(t); continue }
    counts.set(s, n + 1)
    shown.push(t)
  }
  return { shown, more }
}

/** How much of an index (bps) is in the companies the story is about. */
export function storyExposureBps(weights: Weights, signal: Signal): number {
  return Object.entries(weights).reduce((a, [s, w]) => a + ((signal.stocks[s] ?? 0) >= STOCK_THRESHOLD ? w : 0), 0)
}

/** Below this AI confidence a pick is "a close call" (the Feed's AiLine wording). */
export const WEAK_CONFIDENCE = 0.55
/** An existing index holding less than this share of the story's companies is a loose fit (e.g. 15% Alphabet). */
export const WEAK_EXPOSURE_BPS = 2500
/** An existing index gets a prominent Buy at most once in this many consecutive cards (about one screen). */
export const REPEAT_WINDOW = 4

export type CtaInput = { kind: string; index?: string; confidence?: number; exposureBps?: number }
/**
 * strong: the card's solid button as before. weak: lead with "Worth knowing" and offer the move as a small secondary
 * link (close call, or the index holds little of the story's companies). repeat: a strong buy of an index that
 * already got a solid button a few cards above; shown as a secondary link with a note instead.
 */
export type Cta = { level: 'strong' | 'weak' | 'repeat'; why?: 'close-call' | 'low-exposure' }

export function ctaPlan(cards: CtaInput[], window = REPEAT_WINDOW): Cta[] {
  const lastStrong = new Map<string, number>()
  return cards.map((c, i) => {
    if (c.kind !== 'buy' && c.kind !== 'create') return { level: 'strong' }
    if (c.confidence !== undefined && c.confidence < WEAK_CONFIDENCE) return { level: 'weak', why: 'close-call' }
    if (c.kind === 'buy' && c.exposureBps !== undefined && c.exposureBps < WEAK_EXPOSURE_BPS) return { level: 'weak', why: 'low-exposure' }
    if (c.kind === 'buy' && c.index) {
      const k = c.index.toLowerCase()
      const last = lastStrong.get(k)
      if (last !== undefined && i - last < window) return { level: 'repeat' }
      lastStrong.set(k, i)
    }
    return { level: 'strong' }
  })
}

/**
 * The Feed's three tabs (DECISIONS §22). move: a Buy or Create with a solid button. maybe: a move shown quietly (close
 * call, loose fit) or a rule block with a one-click fix. news: nothing to do (the AI chose to skip, a block no rule change
 * fixes, no stock on Base). The tab never changes what a card proposes, only where it is listed.
 */
export type FeedTab = 'move' | 'maybe' | 'news'
export const FEED_TABS: readonly FeedTab[] = ['move', 'maybe', 'news']

export function tabOf(c: CtaInput & { fixes?: number }): FeedTab {
  if (c.kind === 'buy' || c.kind === 'create') return ctaPlan([c])[0].level === 'strong' ? 'move' : 'maybe'
  if (c.kind === 'blocked' && (c.fixes ?? 0) > 0) return 'maybe'
  return 'news'
}

/** The tab to show: the one the person picked, else the first with any cards (Moves when all are empty). */
export function openTab(counts: Record<FeedTab, number>, picked: FeedTab | null): FeedTab {
  return picked ?? FEED_TABS.find((t) => counts[t] > 0) ?? 'move'
}

/** The ingest job runs every 15 minutes; a last run older than this means it has stopped. */
export const RUN_LATE_HOURS = 1
/** No new story for this long reads as "no new stories since …". */
export const NO_NEWS_HOURS = 24

/** What /api/feed says about freshness (older responses have no job fields). */
export type FeedFreshnessInput = {
  items: { ingestedAt?: string }[]
  updatedAt?: string | null
  lastRunAt?: string | null
  failingSince?: string | null
}

const valid = (iso: string | null | undefined): iso is string => !!iso && Number.isFinite(Date.parse(iso))
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
/** "12 minutes", "3 hours", "2 days". */
function span(ms: number): string {
  const m = Math.max(0, ms) / 60_000
  if (m < 1) return 'less than a minute'
  if (m < 60) return plural(Math.floor(m), 'minute')
  if (m < 24 * 60) return plural(Math.floor(m / 60), 'hour')
  return plural(Math.floor(m / (24 * 60)), 'day')
}

/**
 * The Feed's freshness line, and an alert only when the news may really be out of date:
 * - "Checked 10 minutes ago · newest story 3 hours ago" (or "· no new stories since 26 Nov" after a quiet day): the
 *   job runs, there is just nothing new. No alert.
 * - Alert when the job's last run is over RUN_LATE_HOURS old (stopped), or every run for over RUN_LATE_HOURS reported
 *   errors (failing).
 * - Without the job's status (an older API, or the state can't be read): "Updated 2 days ago", alert after a day
 *   without stories, as before.
 * `timeZone` is for tests; the browser's own zone otherwise.
 */
export function feedFreshness(feed: FeedFreshnessInput, now = Date.now(), timeZone?: string): { text: string; alert?: string } {
  const ingested = feed.items.map((s) => s.ingestedAt).filter(valid).map(Date.parse)
  const newest = ingested.length ? Math.max(...ingested) : valid(feed.updatedAt) ? Date.parse(feed.updatedAt) : undefined
  const quiet = newest === undefined || now - newest > NO_NEWS_HOURS * 3_600_000

  if (!valid(feed.lastRunAt)) {
    if (newest === undefined) return { text: 'Update time unknown', alert: 'The news may be out of date.' }
    const text = `Updated ${span(now - newest)} ago`
    return quiet ? { text, alert: 'The news may be out of date: new stories haven’t arrived for over a day.' } : { text }
  }

  const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone })
  const news = newest === undefined ? '' : quiet ? ` · no new stories since ${day(newest)}` : ` · newest story ${span(now - newest)} ago`
  const text = `Checked ${span(now - Date.parse(feed.lastRunAt))} ago${news}`
  const late = RUN_LATE_HOURS * 3_600_000
  if (now - Date.parse(feed.lastRunAt) > late) return { text, alert: 'News checks have stopped, so new stories may be missing.' }
  if (valid(feed.failingSince) && now - Date.parse(feed.failingSince) > late) {
    return { text, alert: `News checks have hit errors for ${span(now - Date.parse(feed.failingSince))}, so some new stories may be missing.` }
  }
  return { text }
}
