/**
 * Server side of the AI picks (api/recommend.ts): for each stored story, list the rule-keeping options
 * (recommend.ts › candidates), ask Bankr's decision model to choose for this rule set, and return the picks.
 *
 * Cost control (DECISIONS §11 and §17):
 * - one cheap decision-model call per story with a real choice, at most MAX_ASK per request;
 * - the CDN caches each canonical (rule set, stories version) URL; the route refuses anything else;
 * - a global throttle: at most one uncached run per MIN_INTERVAL_MS across all instances, claimed through a lock
 *   document in Blob (write, wait, read back: Blob has no compare-and-set, so this is best effort, but it turns N
 *   concurrent runs into one in practice);
 * - a daily cap (`RECOMMEND_DAILY_USD`, default $1) kept in Blob: the batch's worst-case cost is reserved before any
 *   call and settled to the counted cost afterwards. Unknown prices count at FALLBACK_PRICE, never 0.
 * Stories without a pick fall back to the rules' proposal in the browser. Server-only; the key never leaves here.
 */
import { DECISION_URL } from './news.js'
import type { NewsItem } from './news.js'
import type { Basket, Mandate } from './mandate.js'
import { costForCap, fetchPricing, isTransient, type Pricing } from './gateway.js'
import { KEYS, type Store } from './store.js'
import { PICK_MODEL, candidates, parsePick, pickRequest, type Pick } from './recommend.js'

export type PicksResponse = {
  picks: Record<string, Pick>
  model: string
  /** Stories decided by the rules alone, and why (no real choice, a failed call, the spend cap, the throttle). */
  rulesOnly: number
  note?: string
  /** The stories version the server holds, when the request's `v` didn't match it (the browser asks again with it). */
  version?: string
  /** Busy: another rule set is being answered; ask again after this long. */
  retryAfterMs?: number
  generatedAt: string
}

type Spend = { day: string; usd: number; calls: number }
type Lock = { id: string; at: string }

const PARALLEL = 4
const MAX_STORIES = 40
/** Model calls per request at most; the remaining stories follow the rules. */
export const MAX_ASK = 12
/** At most one uncached run per this interval across all instances: MAX_ASK per 15 s stays under Bankr's 60/min. */
export const MIN_INTERVAL_MS = 15_000
/** How long a run waits after claiming the lock before reading it back. */
const LOCK_SETTLE_MS = 300
/** Worst-case tokens per pick call, for the reservation (real calls are about 1–2k input, output free). */
const EST_INPUT_TOKENS = 4_000
const EST_OUTPUT_TOKENS = 500
const DEFAULT_DAILY_USD = 1

/** The amount reserved per call: worst-case tokens at the higher of the list price and FALLBACK_PRICE. */
export function estimatePerCall(pricing: Pricing = {}): number {
  return Math.max(
    costForCap(pricing, PICK_MODEL, EST_INPUT_TOKENS, EST_OUTPUT_TOKENS),
    costForCap({}, PICK_MODEL, EST_INPUT_TOKENS, EST_OUTPUT_TOKENS),
  )
}

const round = (x: number) => Math.round(x * 1e9) / 1e9
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const BUSY = 'Busy answering other rules; trying again shortly.'

export async function picksFor(deps: {
  stories: NewsItem[]; baskets: Basket[]; m: Mandate; key: string; store: Store | null
  env: Record<string, string | undefined>; fetcher?: typeof fetch; now?: () => Date; pricing?: Pricing
  /** Test hooks. */
  lockSettleMs?: number; minIntervalMs?: number
}): Promise<PicksResponse> {
  const fetcher = deps.fetcher ?? fetch
  const now = deps.now ?? (() => new Date())
  const day = now().toISOString().slice(0, 10)
  const cap = Number(deps.env.RECOMMEND_DAILY_USD) || DEFAULT_DAILY_USD
  const minInterval = deps.minIntervalMs ?? MIN_INTERVAL_MS
  const out: PicksResponse = { picks: {}, model: PICK_MODEL, rulesOnly: 0, generatedAt: now().toISOString() }

  const work = deps.stories.filter((s) => !s.sample).slice(0, MAX_STORIES)
    .map((s) => ({ s, opts: candidates(s.signal, deps.m, deps.baskets) }))
  const ask = work.filter((w) => w.opts && w.opts.list.length > 1).slice(0, MAX_ASK)
  out.rulesOnly = work.length - ask.length
  if (!ask.length) return out
  const rulesOnly = (note: string, retryAfterMs?: number): PicksResponse =>
    ({ ...out, rulesOnly: work.length, note, ...(retryAfterMs ? { retryAfterMs } : {}) })
  const store = deps.store
  if (!store) return rulesOnly('No store for the daily budget; cards follow the rules.')

  const readSpend = async (): Promise<Spend> => {
    const s = await store.read<Spend>(KEYS.recommendSpend)
    return s?.day === day && Number.isFinite(s.usd) ? s : { day, usd: 0, calls: 0 }
  }
  const perCall = estimatePerCall(deps.pricing)
  const estimate = round(ask.length * perCall)
  const overBudget = (s: Spend) => s.usd + estimate > cap
  const budgetNote = `Daily AI budget ($${cap}) reached; cards follow the rules until tomorrow (UTC).`

  // 1. Budget, cheaply, before taking the lock.
  if (overBudget(await readSpend())) return rulesOnly(budgetNote)

  // 2. Global throttle: one uncached run per interval. Claim, wait, read back; the last writer wins.
  const lock = await store.read<Lock>(KEYS.recommendLock)
  const since = lock ? now().getTime() - new Date(lock.at).getTime() : Infinity
  if (since >= 0 && since < minInterval) return rulesOnly(BUSY, minInterval - since)
  const id = crypto.randomUUID()
  await store.write(KEYS.recommendLock, { id, at: now().toISOString() } satisfies Lock)
  await sleepMs(deps.lockSettleMs ?? LOCK_SETTLE_MS)
  if ((await store.read<Lock>(KEYS.recommendLock))?.id !== id) return rulesOnly(BUSY, minInterval)

  // 3. Reserve the worst case, then call.
  const before = await readSpend()
  if (overBudget(before)) return rulesOnly(budgetNote)
  await store.write(KEYS.recommendSpend, { day, usd: round(before.usd + estimate), calls: before.calls + ask.length } satisfies Spend)

  const pricing = deps.pricing ?? await fetchPricing(deps.key, fetcher)
  let failed = 0
  let cost = 0
  for (let i = 0; i < ask.length; i += PARALLEL) {
    await Promise.all(ask.slice(i, i + PARALLEL).map(async ({ s, opts }) => {
      try {
        const res = await fetcher(DECISION_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': deps.key },
          body: JSON.stringify(pickRequest(s, deps.m, opts!)),
          signal: AbortSignal.timeout(10_000),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as Parameters<typeof parsePick>[0] & { usage?: { input_tokens?: number; output_tokens?: number } }
        // No usage reported: count the worst case. Unknown price: FALLBACK_PRICE (costForCap never returns 0 for that).
        cost += json.usage ? costForCap(pricing, PICK_MODEL, json.usage.input_tokens, json.usage.output_tokens) : perCall
        const pick = parsePick(json)
        if (pick && opts!.list.some((c) => c.id === pick.choice)) out.picks[s.id] = pick
        else out.rulesOnly++
      } catch (e) {
        out.rulesOnly++
        failed++
        // A timed-out call may still be billed; an HTTP error is not.
        if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) cost += perCall
        // Upstream text goes to the server log only, never into the public response.
        const msg = (e instanceof Error ? e.message : String(e)).split(deps.key).join('[key]').slice(0, 200)
        console.error(`recommend pick failed: ${msg}${isTransient(e) ? ' (transient)' : ''}`)
      }
    }))
  }
  if (failed) out.note = `${failed} AI pick(s) failed; those cards follow the rules.`

  // 4. Settle: swap the reservation for the counted cost, on a fresh read (other runs may have written meanwhile).
  try {
    const cur = await readSpend()
    await store.write(KEYS.recommendSpend, { day, usd: round(Math.max(0, cur.usd - estimate + cost)), calls: cur.calls } satisfies Spend)
  } catch { /* the reservation stands, which over-counts: safe */ }
  return out
}
