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
