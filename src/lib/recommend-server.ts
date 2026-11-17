/**
 * Server side of the AI picks (api/recommend.ts): for each stored story, list the rule-keeping options
 * (recommend.ts › candidates), ask Bankr's decision model to choose for this rule set, and return the picks.
 *
 * Cost control: one cheap decision-model call per story that has a real choice (about 1–2k input tokens at
 * $0.10 per 1M, output free); the CDN caches the response per rule set; and a daily spend cap
 * (`RECOMMEND_DAILY_USD`, default $1) kept in Blob stops calls for the rest of the UTC day. Stories without a pick
 * fall back to the rules' proposal in the browser. Server-only; the key never leaves the request.
 */
import { DECISION_URL } from './news.js'
import type { NewsItem } from './news.js'
import type { Basket, Mandate } from './mandate.js'
import { costOf, fetchPricing, scrub, type Pricing } from './gateway.js'
import { KEYS, type Store } from './store.js'
import { PICK_MODEL, candidates, parsePick, pickRequest, type Pick } from './recommend.js'

export type PicksResponse = {
  picks: Record<string, Pick>
  model: string
  /** Stories decided by the rules alone, and why (no real choice, a failed call, the spend cap). */
  rulesOnly: number
  note?: string
  generatedAt: string
}

type Spend = { day: string; usd: number; calls: number }

const PARALLEL = 4
const MAX_STORIES = 40
const DEFAULT_DAILY_USD = 1

export async function picksFor(deps: {
  stories: NewsItem[]; baskets: Basket[]; m: Mandate; key: string; store: Store | null
  env: Record<string, string | undefined>; fetcher?: typeof fetch; now?: () => Date; pricing?: Pricing
}): Promise<PicksResponse> {
  const fetcher = deps.fetcher ?? fetch
  const now = deps.now ?? (() => new Date())
  const day = now().toISOString().slice(0, 10)
  const cap = Number(deps.env.RECOMMEND_DAILY_USD) || DEFAULT_DAILY_USD
  const out: PicksResponse = { picks: {}, model: PICK_MODEL, rulesOnly: 0, generatedAt: now().toISOString() }

  const work = deps.stories.filter((s) => !s.sample).slice(0, MAX_STORIES)
    .map((s) => ({ s, opts: candidates(s.signal, deps.m, deps.baskets) }))
  const ask = work.filter((w) => w.opts && w.opts.list.length > 1)
  out.rulesOnly = work.length - ask.length
  if (!ask.length) return out

  const spent = (await deps.store?.read<Spend>(KEYS.recommendSpend).catch(() => null)) ?? null
  const spend: Spend = spent?.day === day ? spent : { day, usd: 0, calls: 0 }
  if (spend.usd >= cap) {
    out.rulesOnly = work.length
    out.note = `Daily AI budget ($${cap}) reached; cards follow the rules until tomorrow (UTC).`
    return out
  }

  const pricing = deps.pricing ?? await fetchPricing(deps.key, fetcher)
  const errors: string[] = []
  let cost = 0
  let calls = 0
  for (let i = 0; i < ask.length; i += PARALLEL) {
    await Promise.all(ask.slice(i, i + PARALLEL).map(async ({ s, opts }) => {
      try {
        calls++
        const res = await fetcher(DECISION_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': deps.key },
          body: JSON.stringify(pickRequest(s, deps.m, opts!)),
          signal: AbortSignal.timeout(10_000),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as Parameters<typeof parsePick>[0] & { usage?: { input_tokens?: number; output_tokens?: number } }
        cost += costOf(pricing, PICK_MODEL, json.usage?.input_tokens, json.usage?.output_tokens) ?? 0
        const pick = parsePick(json)
        if (pick && opts!.list.some((c) => c.id === pick.choice)) out.picks[s.id] = pick
        else out.rulesOnly++
      } catch (e) {
        out.rulesOnly++
        errors.push(scrub(e instanceof Error ? e.message : String(e), deps.key))
      }
    }))
  }
  if (errors.length) out.note = `${errors.length} AI pick(s) failed (${[...new Set(errors)].slice(0, 2).join('; ')}); those cards follow the rules.`
  try { await deps.store?.write(KEYS.recommendSpend, { day, usd: spend.usd + cost, calls: spend.calls + calls } satisfies Spend) } catch { /* best effort */ }
  return out
}
