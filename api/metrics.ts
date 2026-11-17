/**
 * GET /api/metrics?days=7: aggregates of the ingest job's eval records (src/lib/metrics.ts): freshness p50/p95,
 * model latency p50/p95, tokens, estimated cost per story and per day, proposal kinds, dedupe rate.
 * Protected by CRON_SECRET (`Authorization: Bearer …`), like the cron route. Not cached.
 */
import { authorized, unauthorized } from '../src/lib/cron-auth.js'
import { aggregate } from '../src/lib/metrics.js'
import { KEYS, storeFromEnv } from '../src/lib/store.js'
import type { MetricsDoc } from '../src/lib/ingest.js'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request, process.env.CRON_SECRET)) return unauthorized()
  const store = storeFromEnv()
  if (!store) return json({ error: 'No Blob store connected (BLOB_READ_WRITE_TOKEN is not set)' }, 503)
  const days = Math.min(90, Math.max(1, Number(new URL(request.url).searchParams.get('days')) || 7))
  const doc = (await store.read<MetricsDoc>(KEYS.metrics)) ?? { stories: [], runs: [] }
  return json(aggregate(doc, new Date(), days))
}
