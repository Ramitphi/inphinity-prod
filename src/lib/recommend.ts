/**
 * AI picks within the user's rules (DECISIONS §11): code lists the options that keep the hard rules, Bankr's decision
 * model chooses one for this person and story, and code checks the result.
 *
 *   1. candidates()   plain code: every compliant existing index that holds at least one of the story's companies,
 *                     a new basket (when two or more companies fit), and "skip". Never-hold stocks, the cap per
 *                     company and Bankr's limits are applied here, so every option is already allowed.
 *   2. pickRequest()  one SystemOne request: a `choice` among the options, plus a yes/no per company ("should it be in
 *                     a new basket for this person?") that adjusts the weights.
 *   3. applyPick()    plain code: turns the answer into a card. Weights go back through allocate(), so the cap and the
 *                     1% floor hold whatever the model says; an unknown option id falls back to the rules' proposal.
 *
 * Off-interest and no-exposure stories never reach the model: the user's interests and the stock list decide those.
 * Runs on the server (api/recommend.ts) and in the browser (to rebuild the card from the pick). No secrets here.
 */
import {
  DEFAULT_MANDATE, MAX_NAMES, STOCK_THRESHOLD, THEMES, THEME_IDS, UNIVERSE, allocate, indexName, overlapBps, propose, shortName,
  violations, type AiPick, type Basket, type Mandate, type Proposal, type Signal, type ThemeId, type Weights,
} from './mandate.js'
import { toWeightsBps } from './mag7.js'

export const PICK_MODEL = 'gemini-decision-1'
/** At most this many existing indexes are offered to the model per story (best overlap first). */
const MAX_BUY_OPTIONS = 4
/** A company the model scores below this is left out of a new basket (if two or more remain). */
const INCLUDE_FLOOR = 0.3

export type Candidate =
  | { id: string; kind: 'buy'; index: Basket; overlapBps: number; holds: string[] }
  | { id: 'create'; kind: 'create'; weights: Weights }
  | { id: 'skip'; kind: 'skip' }

export type Options = { theme: ThemeId; p: number; allowed: Record<string, number>; list: Candidate[] }

/** The rule-keeping options for one story, or null when the rules alone decide (off-interest, no stock, no option). */
export function candidates(signal: Signal, m: Mandate, indexes: Basket[]): Options | null {
  const base = propose(signal, m, indexes)
  if (base.kind === 'off-interest' || base.kind === 'no-exposure' || base.kind === 'pass') return null
  const allowed = Object.fromEntries(Object.entries(signal.stocks).filter(([s, v]) => v >= STOCK_THRESHOLD && !m.exclude.includes(s)))
  const keys = Object.keys(allowed)
  if (!keys.length) return null
  const rel = toWeightsBps(keys.map((k) => allowed[k]), 1)
  const target: Weights = Object.fromEntries(keys.map((s, i) => [s, rel[i]]))
  const buys: Candidate[] = indexes
    .filter((ix) => violations(ix, m).length === 0)
    .map((ix) => ({ ix, ov: overlapBps(target, ix.weights), holds: keys.filter((s) => (ix.weights[s] ?? 0) > 0) }))
    .filter((x) => x.holds.length > 0)
    .sort((a, b) => b.ov - a.ov)
    .slice(0, MAX_BUY_OPTIONS)
    .map((x) => ({ id: `buy:${x.ix.address.toLowerCase()}`, kind: 'buy' as const, index: x.ix, overlapBps: x.ov, holds: x.holds }))
  const a = keys.length >= 2 ? allocate(allowed, m.maxWeightBps) : null
  const list: Candidate[] = [...buys, ...(a?.ok ? [{ id: 'create' as const, kind: 'create' as const, weights: a.weights }] : [])]
  if (!list.length) return null
  return { theme: base.theme, p: base.p, allowed, list: [...list, { id: 'skip', kind: 'skip' }] }
}

const pct = (bps: number) => `${Math.round(bps / 100)}%`
const holdingsText = (w: Weights) => Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s, v]) => `${shortName(s)} ${pct(v)}`).join(', ')

/** Plain-words description of one option, for the model. */
function describe(c: Candidate, m: Mandate, seedUsd: number): string {
  if (c.kind === 'buy') {
    return `Buy $${m.amountUsd} of the existing index ${c.index.symbol} (${c.index.name}). It holds ${holdingsText(c.index.weights)}. `
      + `It covers ${pct(c.overlapBps)} of this story's companies (${c.holds.map(shortName).join(', ')}). One signature.`
  }
  if (c.kind === 'create') {
    return `Create a new index for this story: ${holdingsText(c.weights)}. The first buy must be at least $${seedUsd}`
      + `${m.amountUsd < seedUsd ? `, more than this person's usual $${m.amountUsd} bet` : ''}.`
  }
  return 'Do nothing for this story: it is worth knowing about but not worth spending money on for this person.'
}

/** One SystemOne request: which option, and (when a new basket is possible) which companies belong in it. */
export function pickRequest(
  story: { headline: string; summary: string },
  m: Mandate, opts: Options, seedUsd = 100,
) {
  const person = [
    `Follows: ${m.interests.map((t) => THEMES[t].label).join(', ') || 'nothing yet'}.`,
    `Never holds: ${m.exclude.map(shortName).join(', ') || 'no exclusions'}.`,
    `At most ${pct(m.maxWeightBps)} in any one company. Usual bet: $${m.amountUsd}.`,
  ].join(' ')
  const companies = Object.entries(opts.allowed).sort((a, b) => b[1] - a[1]).map(([s, v]) => `${shortName(s)} (${Math.round(v * 100)}% relevant)`).join(', ')
  const questions: Record<string, { type: 'choice'; instructions: string; criteria: Record<string, string> } | { type: 'noul'; instructions: string }> = {
    action: {
      type: 'choice',
      instructions: 'Which one option best serves this person for this news story, given what they follow and their rules? '
        + 'Prefer direct exposure to the companies the story is mainly about, then fewer unrelated holdings, then less money and fewer steps. '
        + 'Choose "skip" when the story is minor or the options only loosely match it.',
      criteria: Object.fromEntries(opts.list.map((c) => [c.id, describe(c, m, seedUsd)])),
    },
  }
  if (opts.list.some((c) => c.kind === 'create')) {
    for (const s of Object.keys(opts.allowed)) {
      questions[`include_${s}`] = { type: 'noul', instructions: `If this person creates a new index for this story, should ${shortName(s)} be in it?` }
    }
  }
  return {
    model: PICK_MODEL,
    state: `News story\nHeadline: ${story.headline}\n${story.summary}\n\nCompanies in the story: ${companies}\n\nThe person\n${person}`,
    questions,
  }
}

/** What the server returns per story: the choice and the per-company scores. */
export type Pick = { choice: string; confidence: number; probabilities: Record<string, number>; include: Record<string, number> }

type ChoiceAnswer = { type: string; choice?: string; confidence?: number; probabilities?: Record<string, number>; noul?: number }

export function parsePick(res: { answers?: Record<string, ChoiceAnswer> }): Pick | null {
  const a = res.answers?.action
  if (!a || typeof a.choice !== 'string') return null
  const include: Record<string, number> = {}
  for (const [k, v] of Object.entries(res.answers ?? {})) if (k.startsWith('include_') && typeof v.noul === 'number') include[k.slice(8)] = v.noul
  return { choice: a.choice, confidence: a.confidence ?? a.probabilities?.[a.choice] ?? 0, probabilities: a.probabilities ?? {}, include }
}

/** A short label for an option, for "runner-up" lines. */
function label(c: Candidate, name: string): string {
  return c.kind === 'buy' ? `buy ${c.index.symbol}` : c.kind === 'create' ? `create “${name}”` : 'do nothing'
}

/**
 * Turns the model's pick into a card, with the rules re-applied. Returns the rules' own proposal when the pick
 * doesn't match a current option (indexes changed since the server answered, or a malformed reply).
 */
export function applyPick(pick: Pick | undefined, signal: Signal, m: Mandate, indexes: Basket[], topic?: string): Proposal {
  const rules = propose(signal, m, indexes, { topic })
  const opts = candidates(signal, m, indexes)
  if (!pick || !opts) return rules
  const chosen = opts.list.find((c) => c.id === pick.choice)
  if (!chosen) return rules

  // A new basket: the model's per-company scores adjust the weights; allocate() keeps the cap and the 1% floor.
  let createWeights: Weights | undefined
  const createOpt = opts.list.find((c) => c.kind === 'create')
  if (createOpt?.kind === 'create') {
    const scored = Object.fromEntries(Object.entries(opts.allowed)
      .map(([s, v]) => [s, v * (pick.include[s] ?? 1)] as const)
      .filter(([s]) => (pick.include[s] ?? 1) >= INCLUDE_FLOOR)
      .slice(0, MAX_NAMES))
    const a = Object.keys(scored).length >= 2 ? allocate(scored, m.maxWeightBps) : null
    createWeights = a?.ok ? a.weights : createOpt.weights
  }
  const named = createWeights ? indexName(createWeights, opts.theme, topic) : undefined
  const runner = opts.list.filter((c) => c.id !== chosen.id).sort((a, b) => (pick.probabilities[b.id] ?? 0) - (pick.probabilities[a.id] ?? 0))[0]
  const ai: AiPick = { confidence: pick.confidence, options: opts.list.length, runnerUp: runner ? label(runner, named?.name ?? '') : undefined }
  const skipped = 'skipped' in rules ? rules.skipped : []

  if (chosen.kind === 'buy') return { kind: 'buy', theme: opts.theme, p: opts.p, index: chosen.index, overlapBps: chosen.overlapBps, skipped, ai }
  if (chosen.kind === 'create' && createWeights && named) return { kind: 'create', theme: opts.theme, p: opts.p, weights: createWeights, ...named, skipped, ai }
  return { kind: 'pass', theme: opts.theme, p: opts.p, ai }
}

// ── The rule set in a URL (so the CDN can cache picks per rule set) ─────────────────────────────────────────────
//
// The key space is kept small on purpose (each distinct key can cost a run of model calls): the cap is snapped to
// 5% steps, the bet to a few buckets, exclusions to known stock symbols. The server answers only canonical keys.

/** Caps a key can carry: 10%–50% in 5% steps (the rule editor offers 20%–50%). */
export const KEY_CAP_MIN = 1000
export const KEY_CAP_MAX = 5000
export const KEY_CAP_STEP = 500
/** Bet buckets in USDC: a bet is rounded down to one of these (so "under $100" stays under Bankr's $100 seed). */
export const KEY_AMOUNTS = [10, 25, 50, 100, 250, 500, 1000, 5000] as const
/** At most this many never-hold symbols in a key (UNIVERSE has 12). */
export const KEY_MAX_EXCLUDE = 12
const KNOWN = new Set(UNIVERSE.map((u) => u.symbol))

/**
 * The rules as the server sees them: interests de-duplicated and sorted, never-hold limited to known stock symbols
 * (sorted, de-duplicated, at most 12), the cap snapped to a 5% step, the bet rounded down to a bucket. The browser
 * still applies the person's exact rules to each card (applyPick re-checks every option), so snapping only changes
 * what the model is told, never what a card is allowed to propose.
 */
export function canonicalMandate(m: Mandate): Mandate {
  const interests = [...new Set(m.interests)].filter((t) => THEME_IDS.includes(t)).sort()
  const exclude = [...new Set(m.exclude)].filter((s) => KNOWN.has(s)).sort().slice(0, KEY_MAX_EXCLUDE)
  const capIn = Number.isFinite(m.maxWeightBps) ? m.maxWeightBps : DEFAULT_MANDATE.maxWeightBps
  const cap = Math.min(KEY_CAP_MAX, Math.max(KEY_CAP_MIN, Math.round(capIn / KEY_CAP_STEP) * KEY_CAP_STEP))
  const amt = Number.isFinite(m.amountUsd) ? m.amountUsd : DEFAULT_MANDATE.amountUsd
  const amountUsd = [...KEY_AMOUNTS].reverse().find((a) => a <= amt) ?? KEY_AMOUNTS[0]
  return { ...DEFAULT_MANDATE, interests, exclude, maxWeightBps: cap, amountUsd }
}

function encode(m: Mandate): string {
  const canon = { i: m.interests, x: m.exclude, c: m.maxWeightBps, a: m.amountUsd }
  return btoa(JSON.stringify(canon)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A canonical, URL-safe encoding of the rules that affect a pick. Same rules → same string → same cached answer. */
export function mandateKey(m: Mandate): string {
  return encode(canonicalMandate(m))
}

/**
 * Reads a mandateKey. Null for anything malformed, out of range or not canonical (every field must already be in
 * the form mandateKey writes), so each rule set has exactly one URL and junk keys can't multiply cache entries.
 */
export function parseMandateKey(key: string | null): Mandate | null {
  if (!key || key.length > 400 || !/^[A-Za-z0-9_-]+$/.test(key)) return null
  try {
    const raw = JSON.parse(atob(key.replace(/-/g, '+').replace(/_/g, '/'))) as { i?: unknown; x?: unknown; c?: unknown; a?: unknown }
    if (!Array.isArray(raw.i) || !Array.isArray(raw.x) || typeof raw.c !== 'number' || typeof raw.a !== 'number') return null
    if (!raw.i.every((t) => typeof t === 'string') || !raw.x.every((s) => typeof s === 'string')) return null
    const m: Mandate = { ...DEFAULT_MANDATE, interests: raw.i as ThemeId[], exclude: raw.x, maxWeightBps: raw.c, amountUsd: raw.a }
    return encode(canonicalMandate(m)) === key ? canonicalMandate(m) : null
  } catch { return null }
}
