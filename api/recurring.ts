/**
 * /api/recurring: the Coinbase Smart Wallet spend permissions behind recurring buys (src/lib/recurring-server.ts).
 *   GET  ?account=0x…              that wallet's stored permissions (public data: anyone could trigger them anyway)
 *   GET  ?account=0x…&history=1    that wallet's recurring-buy history (server/recurring-log.ts): buys and failed tries
 *   POST { permission, signature } store a signed permission; checks location, terms, smart wallet and signature
 *   POST { buyTx }                 record the recurring buy in a transaction the app just sent ("first buy now"),
 *                                  read from its receipt, so only a real RecurringBought event is stored
 * Approval plans (other wallets) live in the RecurringBuy contract itself and don't come here.
 * Needs a connected Blob store and RECURRING_ADDRESS (or the deployed address in src/lib/recurring.ts).
 */
import { createPublicClient, http, isAddress, type Hex } from 'viem'
import { base } from 'viem/chains'
import { db, migrate } from '../server/db.js'
import { history, recordTx } from '../server/recurring-log.js'
import { createLimiter, tooMany } from '../src/lib/ratelimit.js'
import { listPermissions, recurringAddress, savePermission } from '../src/lib/recurring-server.js'
import { NO_STORE, storeFromEnv } from '../src/lib/store.js'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const hasDb = () => !!(process.env.POSTGRES_URL || process.env.DATABASE_URL)
const limiter = createLimiter(30)

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const account = params.get('account') ?? ''
  if (!isAddress(account)) return json({ error: 'Pass ?account=0x…' }, 400)
  if (params.get('history')) {
    if (!hasDb()) return json({ buys: [], attempts: [] })
    try {
      const sql = db()
      await migrate(sql)
      return json(await history(sql, account))
    } catch (e) {
      console.error(`recurring history failed: ${(e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 200)}`)
      return json({ buys: [], attempts: [], error: 'History is unavailable right now.' })
    }
  }
  const store = storeFromEnv(process.env, request)
  if (!store) return json({ items: [] })
  return json({ items: await listPermissions(store, account) })
}

export async function POST(request: Request): Promise<Response> {
  const spender = recurringAddress(process.env)
  if (!spender) return json({ error: 'Recurring buys are not deployed yet.' }, 503)
  const store = storeFromEnv(process.env, request)
  if (!store) return json({ error: NO_STORE }, 503)
  const text = await request.text()
  if (text.length > 30_000) return json({ error: 'Too large.' }, 413)
  let body: unknown
  try { body = JSON.parse(text) } catch { return json({ error: 'Send JSON.' }, 400) }
  const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || undefined) })
  const buyTx = (body as { buyTx?: unknown } | null)?.buyTx
  if (buyTx !== undefined) {
    if (limiter.limited(request)) return tooMany()
    if (typeof buyTx !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(buyTx)) return json({ error: 'Send { buyTx: 0x… }.' }, 400)
    if (!hasDb()) return json({ ok: true, stored: 0 })
    try {
      const sql = db()
      await migrate(sql)
      // The app posts right after its own receipt arrived; give this RPC a moment to see it too.
      const r = await client.waitForTransactionReceipt({ hash: buyTx as Hex, timeout: 20_000 }).catch(() => null)
      if (!r) return json({ error: 'Transaction not found yet.' }, 404)
      return json({ ok: true, stored: await recordTx(sql, client as never, spender, buyTx as Hex) })
    } catch (e) {
      console.error(`recurring buyTx failed: ${(e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 200)}`)
      return json({ error: 'Could not record the buy right now.' }, 503)
    }
  }
  try {
    const r = await savePermission({
      store, client: client as never, spender, body, now: Math.floor(Date.now() / 1000),
      country: request.headers.get('x-vercel-ip-country'), region: request.headers.get('x-vercel-ip-country-region'),
    })
    return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status)
  } catch (e) {
    console.error(`recurring save failed: ${(e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 200)}`)
    return json({ error: 'Could not save the recurring buy. Try again.' }, 500)
  }
}
