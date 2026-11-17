/**
 * Aggregates the ingest job's records (feed/metrics.json) for /api/metrics: freshness, model latency, cost, proposal
 * kinds and dedupe rate. Pure functions; no browser-only code.
 */
import type { MetricsDoc, Outcome, StoryMetric } from './ingest.js'

/** Nearest-rank percentile; undefined for an empty list. */
export function percentile(xs: number[], p: number): number | undefined {
  if (!xs.length) return undefined
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]
}

const pp = (xs: number[]) => ({ n: xs.length, p50: percentile(xs, 50), p95: percentile(xs, 95) })
const round = (x: number, d = 6) => Math.round(x * 10 ** d) / 10 ** d

export function aggregate(doc: MetricsDoc, now: Date, days = 7) {
  const since = now.getTime() - days * 86_400_000
  const stories = doc.stories.filter((s) => new Date(s.ingestedAt).getTime() >= since)
  const runs = doc.runs.filter((r) => new Date(r.at).getTime() >= since)
  const stored = stories.filter((s) => s.outcome === 'stored')

  const calls = stories.flatMap((s) => s.calls)
  const byEndpoint = (e: string) => calls.filter((c) => c.endpoint === e)
  const latency = (e: string) => pp(byEndpoint(e).map((c) => c.latencyMs))
  const tokens = (e: string) => ({
    input: byEndpoint(e).reduce((s, c) => s + (c.inputTokens ?? 0), 0),
    output: byEndpoint(e).reduce((s, c) => s + (c.outputTokens ?? 0), 0),
    models: [...new Set(byEndpoint(e).map((c) => c.model))],
  })

  const totalCost = stories.reduce((s, x) => s + (x.costUsd ?? 0), 0)
  const perDay: Record<string, number> = {}
  for (const s of stories) {
    const d = s.ingestedAt.slice(0, 10)
    perDay[d] = round((perDay[d] ?? 0) + (s.costUsd ?? 0))
  }

  const outcomes = stories.reduce((o, s) => ({ ...o, [s.outcome]: (o[s.outcome] ?? 0) + 1 }), {} as Partial<Record<Outcome, number>>)
  const proposalKinds = stored.reduce((o, s) => (s.proposalKind ? { ...o, [s.proposalKind]: (o[s.proposalKind] ?? 0) + 1 } : o), {} as Record<string, number>)
  const exact = runs.reduce((s, r) => s + r.exactDuplicates, 0)
  const near = outcomes.duplicate ?? 0
  const looked = stories.length + exact

  const bySource = (k: StoryMetric['sourceKind']) => {
    const xs = stored.filter((s) => s.sourceKind === k).map((s) => s.freshnessSec)
    return pp(xs)
  }

  return {
    windowDays: days,
    generatedAt: now.toISOString(),
    lastRun: doc.runs[doc.runs.length - 1] ?? null,
    runs: { count: runs.length, durationMs: pp(runs.map((r) => r.durationMs)), withErrors: runs.filter((r) => r.errors.length).length },
    items: { processed: stories.length, outcomes, deferredLastRun: doc.runs[doc.runs.length - 1]?.deferred ?? 0 },
    /** Seconds from the source's publish time to storage. */
    freshnessSec: { all: pp(stored.map((s) => s.freshnessSec)), sec: bySource('sec'), newsroom: bySource('newsroom') },
    latencyMs: { tag: latency('/v1/systemone'), summary: latency('/v1/messages') },
    tokens: { tag: tokens('/v1/systemone'), summary: tokens('/v1/messages') },
    /** Estimated from list prices (GET /v1/models); discounts not included. */
    costUsd: {
      total: round(totalCost),
      perStoredStory: stored.length ? round(totalCost / stored.length) : null,
      perDay,
      unpriced: calls.filter((c) => c.costUsd === undefined).length,
    },
    proposalKinds,
    dedupe: { exact, near, rate: looked ? round((exact + near) / looked, 4) : null },
  }
}
