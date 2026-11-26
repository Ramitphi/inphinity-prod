/**
 * Shared pieces for calling the Bankr LLM Gateway (https://llm.bankr.bot) from server code: per-call metrics and
 * list-price cost. Docs: https://docs.bankr.bot/docs/llm-gateway/api-reference.md
 *
 * The gateway does not return a per-call cost, so cost is estimated from the per-token list prices in `GET /v1/models`
 * (fetched once per ingest run). Discounts are not reflected; `GET /v1/usage` remains the billed truth.
 *
 * The key is passed in by the caller (from process.env on Vercel) and never logged. No browser-only code.
 */
export const LLM_BASE = 'https://llm.bankr.bot'

/** One model call, as recorded for evals. */
export type CallMetric = {
  model: string
  endpoint: '/v1/systemone' | '/v1/messages'
  latencyMs: number
  inputTokens?: number
  outputTokens?: number
  /** Estimated from list prices; undefined when the model's price is unknown. */
  costUsd?: number
  ok: boolean
  /** HTTP status or error kind on failure. */
  error?: string
}

/** USD per million tokens, by model id. */
export type Pricing = Record<string, { input: number; output: number }>

/** List prices from the gateway's model catalogue. Returns {} on any failure (cost is then left blank). */
export async function fetchPricing(key: string, fetcher: typeof fetch = fetch): Promise<Pricing> {
  try {
    const res = await fetcher(`${LLM_BASE}/v1/models`, { headers: { 'x-api-key': key }, signal: AbortSignal.timeout(8_000) })
    if (!res.ok) return {}
    const { data } = (await res.json()) as { data: { id: string; pricing?: { input?: number; output?: number; unit?: string } }[] }
    return Object.fromEntries(data.filter((m) => m.pricing && (m.pricing.unit ?? 'million_tokens') === 'million_tokens')
      .map((m) => [m.id, { input: m.pricing!.input ?? 0, output: m.pricing!.output ?? 0 }]))
  } catch { return {} }
}

export function costOf(p: Pricing, model: string, inputTokens = 0, outputTokens = 0): number | undefined {
  const r = p[model]
  return r ? (inputTokens * r.input + outputTokens * r.output) / 1e6 : undefined
}

/** Error text without the key, trimmed for storage. */
export function scrub(msg: string, key: string): string {
  return (key ? msg.split(key).join('[key]') : msg).slice(0, 200)
}

/**
 * A deliberately high price for spend caps when the model's list price is unknown (pricing fetch failed or the model
 * isn't listed): about 10× the decision model's input price and a mid-tier chat model's output price. Never 0, so a
 * cap still trips when pricing is missing.
 */
export const FALLBACK_PRICE = { input: 1, output: 5 } as const

/** Cost for a spend cap: list price when known, FALLBACK_PRICE otherwise. Never undefined. */
export function costForCap(p: Pricing, model: string, inputTokens = 0, outputTokens = 0): number {
  const r = p[model] ?? FALLBACK_PRICE
  return (inputTokens * r.input + outputTokens * r.output) / 1e6
}

/**
 * Whether a failed call is worth retrying later rather than counting against an item. Temporary: rate limits (429),
 * server errors (5xx), request timeouts (408, 425), timeouts, aborts and network failures, and anything that is about
 * the account rather than the item: out of credits or over a budget (402, or a credits/budget message), and a key the
 * gateway refuses (401/403), which stops every item until the key or its budget is fixed. Permanent: other 4xx (bad
 * request, not found) and replies that fail the checks. Errors carry their status as "HTTP 503" or "SEC 429" (see
 * news.ts, summarize.ts, sources.ts). Giving up on a temporary failure loses the story for good (the Feed stored
 * nothing from 20 to 23 Nov 2026), so when unsure this says temporary: the item still leaves the lookback window.
 */
export function isTransient(e: unknown): boolean {
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) return true
  const msg = e instanceof Error ? e.message : String(e)
  if (/\b(?:HTTP|SEC) (?:40[1238]|425|429|5\d\d)\b/.test(msg)) return true
  if (/insufficient (?:credit|balance|fund)|out of credit|credits? (?:exhausted|depleted|exceeded|ran out)|no credits|(?:budget|spend(?:ing)? limit|quota) (?:exceeded|reached|exhausted)|rate.?limit/i.test(msg)) return true
  return /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network/i.test(msg)
}
