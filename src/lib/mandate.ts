/**
 * The mandate (a user's standing rules) and the plain-code steps that turn a tagged news story into one proposal:
 * buy an existing index, create a new one, or refuse and say which rule blocks it.
 *
 * No model runs here. A model tags the story (src/lib/news.ts); this file sets the weights, finds matching indexes
 * and decides refusals, so a model can explain a refusal but can never override one.
 *
 * No browser-only code here, so scripts can import it too.
 */
import { toWeightsBps } from './mag7.js'

/** Bankr's limits for an index basket. */
export const MIN_WEIGHT_BPS = 100
export const MAX_NAMES = 20
/** A story counts for an interest when the tagger's probability for that theme reaches this. */
export const THEME_THRESHOLD = 0.6
/** A stock counts as part of a story when the tagger's probability that the story concerns it reaches this. */
export const STOCK_THRESHOLD = 0.5
/** An existing index is offered when it shares at least this much weight with the story's stocks. */
export const BUY_OVERLAP_BPS = 5000

export type ThemeId = 'ai-chips' | 'memory' | 'ai-software' | 'robotics' | 'space' | 'bitcoin' | 'big-tech'

/**
 * Themes a user can follow. `related` lists stocks Inphinity *assumes* are linked to the theme; it is shown only as
 * a labelled assumption (for example when a story names no listed stock), never used to set weights.
 */
export const THEMES: Record<ThemeId, { label: string; related: string[] }> = {
  'ai-chips': { label: 'AI chips', related: ['NVDAc', 'MUc', 'SNDKc'] },
  memory: { label: 'Memory', related: ['MUc', 'SNDKc'] },
  'ai-software': { label: 'AI software', related: ['PLTRc', 'MSFTc', 'GOOGLc', 'METAc'] },
  robotics: { label: 'Robotics', related: ['TSLAc', 'NVDAc', 'AMZNc', 'GOOGLc'] },
  space: { label: 'Space', related: ['SPCXc'] },
  bitcoin: { label: 'Bitcoin treasuries', related: ['MSTRc'] },
  'big-tech': { label: 'Big Tech', related: ['AAPLc', 'AMZNc', 'GOOGLc', 'METAc', 'MSFTc', 'NVDAc', 'TSLAc'] },
}
export const THEME_IDS = Object.keys(THEMES) as ThemeId[]

/**
 * The tokenized stocks a Bankr index on Base could hold on 16 Nov 2026 (`/indexes/components?kind=stocks`).
 * The tagger asks about each one; the Create page re-checks eligibility live.
 */
export const UNIVERSE: { symbol: string; name: string }[] = [
  { symbol: 'AAPLc', name: 'Apple' }, { symbol: 'AMZNc', name: 'Amazon' }, { symbol: 'GOOGLc', name: 'Alphabet' },
  { symbol: 'METAc', name: 'Meta Platforms' }, { symbol: 'MSFTc', name: 'Microsoft' }, { symbol: 'MSTRc', name: 'Strategy' },
  { symbol: 'MUc', name: 'Micron Technology' }, { symbol: 'NVDAc', name: 'NVIDIA' }, { symbol: 'PLTRc', name: 'Palantir' },
  { symbol: 'SNDKc', name: 'Sandisk' }, { symbol: 'SPCXc', name: 'SpaceX' }, { symbol: 'TSLAc', name: 'Tesla' },
]

export type Mandate = {
  interests: ThemeId[]
  /** Bankr symbols (NVDAc) the user never wants to hold. */
  exclude: string[]
  /** Largest weight any one company may have, in basis points. */
  maxWeightBps: number
  /** Default amount per bet, in USDC. */
  amountUsd: number
}

export const DEFAULT_MANDATE: Mandate = {
  interests: ['memory', 'ai-software', 'robotics'],
  exclude: ['TSLAc'],
  maxWeightBps: 3000,
  amountUsd: 50,
}

/** What the tagger returns for one story: probabilities per theme and per stock. */
export type Signal = { themes: Partial<Record<ThemeId, number>>; stocks: Record<string, number> }

/** Weights in basis points by Bankr symbol. */
export type Weights = Record<string, number>

/** An index's target basket, as read from Bankr. */
export type Basket = { address: string; symbol: string; name: string; weights: Weights }

export const tk = (s: string) => s.replace(/c$/, '')
const pctOf = (b: number) => `${(b / 100).toFixed(b % 100 === 0 ? 0 : 1)}%`

/** Shared weight between two baskets: the sum of the smaller weight of each stock they both hold (0–10000). */
export function overlapBps(a: Weights, b: Weights): number {
  let s = 0
  for (const [k, v] of Object.entries(a)) s += Math.min(v, b[k] ?? 0)
  return s
}

/** The mandate rules an existing index breaks, in plain words. Empty means it complies. */
export function violations(basket: Basket, m: Mandate): string[] {
  const out: string[] = []
  const banned = Object.keys(basket.weights).filter((s) => m.exclude.includes(s))
  if (banned.length) out.push(`holds ${banned.map(tk).join(', ')}, which you excluded`)
  const over = Object.entries(basket.weights).filter(([, w]) => w > m.maxWeightBps)
  if (over.length) out.push(`puts ${over.map(([s, w]) => `${pctOf(w)} in ${tk(s)}`).join(' and ')}, above your ${pctOf(m.maxWeightBps)} cap`)
  return out
}

export type Allocation =
  | { ok: true; weights: Weights }
  | { ok: false; code: 'too-few'; names: number }
  | { ok: false; code: 'cap'; names: number; needBps: number }

/**
 * Weights proportional to `scores`, no name above `capBps`, each at least 1%, summing to exactly 10000.
 * Refuses (instead of bending the cap) when the names can't reach 100% under it.
 */
export function allocate(scores: Record<string, number>, capBps: number): Allocation {
  const names = Object.entries(scores).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, MAX_NAMES)
  if (names.length < 2) return { ok: false, code: 'too-few', names: names.length }
  if (names.length * capBps < 10_000) {
    // The smallest whole-percent cap that works with these names.
    return { ok: false, code: 'cap', names: names.length, needBps: Math.ceil(10_000 / names.length / 100) * 100 }
  }
  // Water-filling: pin any name over the cap at the cap and share the rest pro rata, until nothing is over.
  const cap = capBps / 10_000
  const pinned = new Set<number>()
  let w: number[] = []
  for (;;) {
    const free = names.reduce((s, [, v], i) => (pinned.has(i) ? s : s + v), 0)
    const room = 1 - pinned.size * cap
    w = names.map(([, v], i) => (pinned.has(i) ? cap : (v / free) * room))
    const over = w.findIndex((x, i) => !pinned.has(i) && x > cap + 1e-12)
    if (over === -1) break
    pinned.add(over)
  }
  const bps = toWeightsBps(w, MIN_WEIGHT_BPS)
  // Rounding can lift a pinned name one basis point over the cap; move it to the largest name with room.
  for (let i = 0; i < bps.length; i++) {
    while (bps[i] > capBps) {
      const j = bps.reduce((best, v, k) => (v < capBps && (best === -1 || v > bps[best]) ? k : best), -1)
      if (j === -1) throw new Error('allocation broke the cap')
      bps[i] -= 1
      bps[j] += 1
    }
  }
  return { ok: true, weights: Object.fromEntries(names.map(([s], i) => [s, bps[i]])) }
}

/**
 * The first buy to pre-fill when a Feed card proposes creating an index: the user's bet, or, when the bet is below
 * Bankr's first-buy minimum for a new index (`seedFloorUsd`, $100 for stocks), the minimum plus 5% so fees and
 * slippage don't take the buy under it. The Create page re-quotes and shows Bankr's own blockers.
 */
export const firstBuyFor = (amountUsd: number, seedUsd: number) => (amountUsd >= seedUsd ? amountUsd : Math.ceil(seedUsd * 1.05))

/** One line of "why these stocks": the weight, how strongly the story concerns the stock, and whether the cap bit. */
export type BasketReason = { symbol: string; weightBps: number; relevance: number; capped: boolean }

/**
 * Plain-code explanation of a proposed basket (Create) or of how an index matches a story (Buy): every stock in it
 * with the tagger's relevance, which ones the cap clipped, the story's stocks left out by the user's exclusions, and
 * those below STOCK_THRESHOLD (named only in passing). No model involved.
 */
export function explainBasket(weights: Weights, signal: Signal, m: Mandate) {
  const rows: BasketReason[] = Object.entries(weights)
    .map(([symbol, weightBps]) => ({ symbol, weightBps, relevance: signal.stocks[symbol] ?? 0, capped: weightBps >= m.maxWeightBps }))
    .sort((a, b) => b.weightBps - a.weightBps)
  const excluded = Object.entries(signal.stocks).filter(([s, v]) => v >= STOCK_THRESHOLD && m.exclude.includes(s)).map(([s]) => s)
  const weak = Object.entries(signal.stocks).filter(([s, v]) => v > 0.2 && v < STOCK_THRESHOLD && !(s in weights)).map(([s]) => s)
  // The story's companies (allowed by the rules) that the basket does not hold: only possible for an existing index.
  const missing = Object.entries(signal.stocks).filter(([s, v]) => v >= STOCK_THRESHOLD && !m.exclude.includes(s) && !(s in weights)).map(([s]) => s)
  return { rows, excluded, weak, missing }
}

/** A one-click change to the mandate the user can accept from a refusal. */
export type Fix = { label: string; patch: Partial<Mandate> }

export type Proposal =
  /** The story matches none of the user's interests (it stays hidden). */
  | { kind: 'off-interest'; best?: { theme: ThemeId; p: number } }
  /** The story names no stock an index on Base can hold. */
  | { kind: 'no-exposure'; theme: ThemeId; p: number; related: string[] }
  /** An existing index fits the story and the mandate. */
  | { kind: 'buy'; theme: ThemeId; p: number; index: Basket; overlapBps: number; skipped: Skipped[]; ai?: AiPick }
  /** No existing index fits; these weights do, within the mandate. */
  | { kind: 'create'; theme: ThemeId; p: number; weights: Weights; name: string; symbol: string; skipped: Skipped[]; ai?: AiPick }
  /** The AI picked no action for this story, from options that all keep the rules (src/lib/recommend.ts). */
  | { kind: 'pass'; theme: ThemeId; p: number; ai: AiPick }
  /** Nothing fits within the mandate; the reason, and the changes that would make it fit. */
  | { kind: 'blocked'; theme: ThemeId; p: number; title: string; reason: string; fixes: Fix[]; skipped: Skipped[] }

/** An index that overlaps the story but breaks the mandate, so it is not offered. */
export type Skipped = { index: Basket; overlapBps: number; reasons: string[] }

/** How the AI chose (src/lib/recommend.ts): its confidence, how many rule-keeping options it had, the runner-up. */
export type AiPick = { confidence: number; options: number; runnerUp?: string }

export const shortName = (symbol: string) => UNIVERSE.find((u) => u.symbol === symbol)?.name.replace(/ (Technology|Platforms)$/, '') ?? tk(symbol)

/**
 * A name and ticker for a proposed index, so two stories on one theme don't both offer "AI Software Watch".
 * The name is the story's topic (2–4 words the summariser wrote, e.g. "Gemini Voice Features") when there is one,
 * else the lead companies and the theme ("Palantir & Microsoft AI Software"). The ticker joins the first four letters
 * of the two largest holdings (PLTRMSFT). The Create page checks the ticker is free and lets the user edit both.
 */
export function indexName(weights: Weights, theme: ThemeId, topic?: string): { name: string; symbol: string } {
  const top = Object.entries(weights).sort((a, b) => b[1] - a[1]).map(([s]) => s)
  const clean = topic?.replace(/[^\p{L}\p{N} &'-]/gu, '').replace(/\s+/g, ' ').trim()
  const name = clean && clean.length >= 3
    ? clean.slice(0, 40)
    : `${top.slice(0, 2).map(shortName).join(' & ')} ${THEMES[theme].label.replace(/\b[a-z]/g, (c) => c.toUpperCase())}`
  const symbol = top.slice(0, 2).map((s) => tk(s).slice(0, 4)).join('').toUpperCase().slice(0, 8) || 'NEWS'
  return { name, symbol }
}

/**
 * Turns one tagged story into one proposal under the mandate, given the live index baskets. `topic` (from the story)
 * only names a proposed index; it never changes which action is chosen.
 */
export function propose(signal: Signal, m: Mandate, indexes: Basket[], opts: { topic?: string } = {}): Proposal {
  // 1. Interest: the user's theme with the highest probability, if any clears the threshold.
  const ranked = (Object.entries(signal.themes) as [ThemeId, number][]).sort((a, b) => b[1] - a[1])
  const hit = ranked.find(([t, p]) => m.interests.includes(t) && p >= THEME_THRESHOLD)
  if (!hit) return { kind: 'off-interest', best: ranked[0] ? { theme: ranked[0][0], p: ranked[0][1] } : undefined }
  const [theme, p] = hit

  // 2. The story's stocks. None means nothing on Base gives direct exposure: say so, don't stretch.
  const named = Object.fromEntries(Object.entries(signal.stocks).filter(([, v]) => v >= STOCK_THRESHOLD))
  if (Object.keys(named).length === 0) return { kind: 'no-exposure', theme, p, related: THEMES[theme].related }

  // 3. Exclusions come first; they are never traded around.
  const banned = Object.keys(named).filter((s) => m.exclude.includes(s))
  const allowed = Object.fromEntries(Object.entries(named).filter(([s]) => !m.exclude.includes(s)))
  const allowAll: Fix | undefined = banned.length
    ? { label: `Allow ${banned.map(tk).join(', ')}`, patch: { exclude: m.exclude.filter((s) => !banned.includes(s)) } }
    : undefined

  // 4. Existing indexes, compared with the story's stocks (weighted by relevance, before any cap).
  const keys = Object.keys(allowed)
  const relevance = keys.length ? toWeightsBps(keys.map((k) => allowed[k]), 1) : []
  const target: Weights = Object.fromEntries(keys.map((s, i) => [s, relevance[i]]))
  const scored = indexes
    .map((index) => ({ index, overlapBps: overlapBps(target, index.weights), reasons: violations(index, m) }))
    .filter((x) => x.overlapBps >= BUY_OVERLAP_BPS)
    .sort((a, b) => b.overlapBps - a.overlapBps)
  const fit = scored.find((x) => x.reasons.length === 0)
  const skipped = scored.filter((x) => x.reasons.length > 0 && (!fit || x.overlapBps > fit.overlapBps))
  if (fit) return { kind: 'buy', theme, p, index: fit.index, overlapBps: fit.overlapBps, skipped }

  // 5. A new index within the mandate, or a refusal that names the rule and the ways out.
  if (Object.keys(allowed).length === 0) {
    return { kind: 'blocked', theme, p, skipped, fixes: allowAll ? [allowAll] : [], title: 'Only stocks you excluded',
      reason: `This story is only about ${banned.map(tk).join(', ')}, which you excluded.` }
  }
  const a = allocate(allowed, m.maxWeightBps)
  if (a.ok) return { kind: 'create', theme, p, weights: a.weights, skipped, ...indexName(a.weights, theme, opts.topic) }
  const names = Object.keys(allowed).map(tk).join(', ')
  const fixes: Fix[] = []
  if (a.code === 'cap') fixes.push({ label: `Raise the cap to ${pctOf(a.needBps)}`, patch: { maxWeightBps: a.needBps } })
  if (allowAll && Object.keys(named).length * m.maxWeightBps >= 10_000) fixes.push(allowAll)
  const title = a.code === 'cap' ? `Your ${pctOf(m.maxWeightBps)} cap can't be met` : `Only ${Object.keys(allowed).map(shortName).join(', ')} fits`
  const reason = a.code === 'cap'
    ? `Only ${a.names} stocks fit this story (${names}). At ${pctOf(m.maxWeightBps)} each they reach ${pctOf(a.names * m.maxWeightBps)}, not 100%, and I won't break your cap.`
    : `Only ${names} fits this story, and an index needs at least two stocks.`
  return { kind: 'blocked', theme, p, title, reason, fixes, skipped }
}
