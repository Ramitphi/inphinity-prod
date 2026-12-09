/**
 * The Create form's rules, as plain functions: weights, validation messages, the fee split, the request sent to Bankr,
 * and the `/create?…` link that pre-fills the form. Used by `src/pages/Create.tsx`, by the Feed's "Create with" link, and
 * mirrored in Swift by the iOS app (`ios/InphinityKit/Sources/InphinityKit/CreateDraft.swift`, DECISIONS §46), whose
 * tests compare against fixtures made from this file by `scripts/ios-create-fixtures.ts`.
 *
 * No browser-only code: scripts and tests import it.
 */
import type { CreateBody } from './bankr'

export type Rebalance = 'auto-monthly' | 'auto-drift' | 'manual' | 'off'
export const REBALANCES: Rebalance[] = ['auto-monthly', 'auto-drift', 'manual', 'off']
export type Pick = { address: string; bps: number }

/** Bankr's limits on a basket (docs.bankr.bot; enforced again by quote-create). */
export const MIN_COMPONENTS = 2
export const MAX_COMPONENTS = 20
/** Every component needs at least 1% (100 bps). */
export const MIN_WEIGHT_BPS = 100
export const TICKER_RE = /^[A-Z0-9]{2,10}$/
export const NAME_MAX = 32
/** The index fee choices, in basis points. */
export const FEE_CHOICES = [25, 50, 75, 100]
/** Bankr keeps this share of every index fee (DECISIONS §5); the creator splits the rest with holders. */
export const BANKR_FEE_SHARE_PCT = 40
/** Drift slider: 10–200% of a target weight, in steps of 10. */
export const DRIFT = { min: 10, max: 200, step: 10, initial: 50 }
export const FIRST_BUY_DEFAULT = '105'

/** Splits 100% into `n` weights in basis points that add up to exactly 10000 (the first ones get the remainder). */
export const equal = (n: number) => Array.from({ length: n }, (_, i) => Math.floor(10000 / n) + (i < 10000 % n ? 1 : 0))
export const splitEqually = (list: string[]): Pick[] => list.map((address, i) => ({ address, bps: equal(list.length)[i] }))

/** A typed or stepped weight, kept between 0 and 100%. */
export const clampBps = (v: number) => Math.max(0, Math.min(10000, Math.round(v)))

/** What the ticker field keeps of what is typed: upper case letters and digits, at most 10. */
export const cleanTicker = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)

/** Why the basket can't go on yet, in the order the user can fix it; null when it can. */
export function basketProblem(picks: Pick[]): string | null {
  const total = picks.reduce((s, p) => s + p.bps, 0)
  return picks.length < MIN_COMPONENTS ? 'Pick at least 2 stocks to continue.'
    : picks.length > MAX_COMPONENTS ? 'An index holds at most 20 stocks. Remove some to continue.'
      : !picks.every((p) => p.bps >= MIN_WEIGHT_BPS) ? 'Every stock needs at least 1%. Raise it or remove the stock.'
        : total !== 10000 ? `Weights add up to ${(total / 100).toFixed(2)}%. They need to total 100%.`
          : null
}

/** Why the name and ticker can't go on yet; null when they can. `tickerFree` is Bankr's answer (undefined while asking). */
export function nameProblem(name: string, symbol: string, tickerFree: boolean | undefined): string | null {
  const sym = symbol.trim().toUpperCase()
  return name.trim().length === 0 ? 'Give your index a name to continue.'
    : !TICKER_RE.test(sym) ? 'The ticker needs 2 to 10 letters or digits.'
      : tickerFree === false ? `The ticker ${sym} is taken. Try another.`
        : null
}

/** The TOTAL line under the weights: "100.00% ■ fully allocated" or "95.00% (under by 5.00%)". */
export function totalText(total: number): string {
  return `${(total / 100).toFixed(2)}% ${total === 10000 ? '■ fully allocated' : `(${total > 10000 ? 'over' : 'under'} by ${(Math.abs(10000 - total) / 100).toFixed(2)}%)`}`
}

/** The fee split in hundredths of a basis point, so the parts always add up to the fee. */
export function feeSplit(feeBps: number, holderPct: number) {
  const bankr = feeBps * BANKR_FEE_SHARE_PCT
  const holders = Math.round(((feeBps * 100 - bankr) * holderPct) / 100)
  return { bankr, creator: feeBps * 100 - bankr - holders, holders }
}

/** Percent text for a fee part given in hundredths of a basis point: 2000 → "0.20%", 15 → "0.0015%". */
export const feePart = (h: number) => `${(h / 10000).toFixed(h % 100 === 0 ? 2 : 4)}%`

export function rebalanceBody(rebalance: Rebalance, drift: number): CreateBody['rebalance'] {
  return rebalance === 'auto-monthly' ? { mode: 'auto', rule: 'monthly', driftBps: 0 }
    : rebalance === 'auto-drift' ? { mode: 'auto', rule: 'drift', driftBps: drift * 100 }
      : { mode: rebalance, rule: 'none', driftBps: 0 }
}

/** The request quote-create and build-create receive (without `chain` and `account`). */
export function createBody(f: {
  name: string; symbol: string; components: Pick[]; rebalance: Rebalance; drift: number; feeBps: number; holderPct: number; firstBuyRaw: bigint
}): CreateBody {
  return {
    name: f.name.trim(), symbol: f.symbol.trim().toUpperCase(),
    components: f.components.map((c) => ({ address: c.address as `0x${string}`, weightBps: c.bps })),
    rebalance: rebalanceBody(f.rebalance, f.drift),
    firstBuy: { token: 'stable', amountRaw: f.firstBuyRaw.toString() },
    fees: { feeBps: f.feeBps, holderShareBps: f.holderPct * 100 },
  }
}

// ── /create?… links ─────────────────────────────────────────────────────────────────────────────────────────────
/**
 * What a `/create` link can pre-fill. Every field is optional; anything out of range is dropped (the form keeps its
 * default). `basket` holds Bankr symbols (`NVDAc`) with weights in bps, matched against the eligible list on the page.
 */
export type CreateParams = {
  name?: string; symbol?: string; with?: string; basket?: { symbol: string; bps: number }[]; firstBuy?: string
  rebalance?: Rebalance; drift?: number; feeBps?: number; holderPct?: number
  /** Open on step 3 (Review) once the basket and the name check out. */
  review?: boolean
}

const intIn = (v: string | null, min: number, max: number) => {
  if (v === null || !/^\d+$/.test(v)) return undefined
  const n = Number(v)
  return n >= min && n <= max ? n : undefined
}

export function parseCreateParams(search: string | URLSearchParams): CreateParams {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search
  const out: CreateParams = {}
  const name = p.get('name')?.slice(0, 64)
  if (name) out.name = name
  const symbol = p.get('symbol') ? cleanTicker(p.get('symbol')!) : ''
  if (symbol) out.symbol = symbol
  const w = p.get('with')?.trim()
  if (w) out.with = w
  const rows = (p.get('basket') ?? '').split(',').filter(Boolean).map((r) => r.split(':'))
  const basket = rows.map(([s, b]) => ({ symbol: s ?? '', bps: Number(b) }))
  if (basket.length && basket.every((r) => r.symbol && Number.isInteger(r.bps) && r.bps > 0)) out.basket = basket
  const v = Number(p.get('firstBuy'))
  if (p.get('firstBuy') !== null && Number.isFinite(v) && v > 0 && v <= 1_000_000) out.firstBuy = String(Math.round(v * 100) / 100)
  const r = p.get('rebalance')
  if (r && (REBALANCES as string[]).includes(r)) out.rebalance = r as Rebalance
  const drift = intIn(p.get('drift'), DRIFT.min, DRIFT.max)
  if (drift !== undefined && drift % DRIFT.step === 0) out.drift = drift
  const fee = intIn(p.get('fee'), 1, 10_000)
  if (fee !== undefined && FEE_CHOICES.includes(fee)) out.feeBps = fee
  const holders = intIn(p.get('holders'), 0, 100)
  if (holders !== undefined) out.holderPct = holders
  if (p.get('review') === '1') out.review = true
  return out
}

/**
 * A `/create?…` link that pre-fills the whole form (the iOS app's hand-off, DECISIONS §46). Parameters in a fixed
 * order, so the app and the web build the same string.
 */
export function createLink(base: string, f: CreateParams): string {
  const q: [string, string][] = []
  if (f.basket?.length) q.push(['basket', f.basket.map((r) => `${r.symbol}:${r.bps}`).join(',')])
  if (f.with) q.push(['with', f.with])
  if (f.name) q.push(['name', f.name])
  if (f.symbol) q.push(['symbol', f.symbol])
  if (f.rebalance) q.push(['rebalance', f.rebalance])
  if (f.rebalance === 'auto-drift' && f.drift !== undefined) q.push(['drift', String(f.drift)])
  if (f.feeBps !== undefined) q.push(['fee', String(f.feeBps)])
  if (f.holderPct !== undefined) q.push(['holders', String(f.holderPct)])
  if (f.firstBuy) q.push(['firstBuy', f.firstBuy])
  if (f.review) q.push(['review', '1'])
  return `${base.replace(/\/+$/, '')}/create${q.length ? `?${new URLSearchParams(q).toString()}` : ''}`
}
