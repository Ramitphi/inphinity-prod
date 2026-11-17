/**
 * GET /api/cron/ingest: the Feed's ingest job (src/lib/ingest.ts), run by Vercel Cron every 15 minutes (vercel.json).
 *
 * Protected by CRON_SECRET: Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; anything else gets 401.
 * Needs, in Vercel's environment (server-only, never VITE_): BANKR_LLM_KEY, SEC_CONTACT, CRON_SECRET, and a connected
 * Blob store (BLOB_STORE_ID via OIDC, or BLOB_READ_WRITE_TOKEN). Returns the run record (counts, cost, errors); never a key.
 */
import { authorized, unauthorized } from '../../src/lib/cron-auth.js'
import { runIngest } from '../../src/lib/ingest.js'
import { NO_STORE, storeFromEnv } from '../../src/lib/store.js'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request, process.env.CRON_SECRET)) return unauthorized()
  const store = storeFromEnv(process.env, request)
  if (!store) return json({ ok: false, error: NO_STORE }, 503)
  try {
    const run = await runIngest({ store, env: process.env })
    return json({ ok: true, run })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const key = process.env.BANKR_LLM_KEY
    return json({ ok: false, error: (key ? msg.split(key).join('[key]') : msg).slice(0, 300) }, 500)
  }
}
