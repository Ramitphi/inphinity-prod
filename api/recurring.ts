/**
 * /api/recurring: registering recurring buys made in the app, and their history (src/lib/recurring-server.ts).
 *   GET  ?account=0x…              that wallet's registered spend permissions (public terms, no signatures)
 *   GET  ?account=0x…&history=1    that wallet's recurring-buy history (server/recurring-log.ts): buys and failed tries
 *   POST { permission, signature } register a signed spend permission; checks location, terms, smart wallet and
 *                                  signature. The signature is not stored: the keeper reads it from Coinbase.
 *   POST { plan: "<id>" }          register an approval plan the app just created; checks location and the plan onchain
 *   POST { buyTx }                 record the recurring buy in a transaction the app just sent ("first buy now"),
 *                                  read from its receipt, so only a real RecurringBought event is stored
 * Only registered plans are run by Inphinity's keeper (DECISIONS §50, v2). Needs Postgres (POSTGRES_URL),
 * RECURRING_ADDRESS and RECURRING_RELAY (or the deployed addresses in src/lib/recurring.ts).
 */
import { createPublicClient, http, isAddress, type Address, type Hex } from 'viem'
import { base } from 'viem/chains'
import { db, migrate } from '../server/db.js'
import { boughtIn, history, pausedUntil, storeBought } from '../server/recurring-log.js'
import { pgRegistrationStore } from '../server/recurring-registrations.js'
import { bankrApi, isStockOnly } from '../src/lib/bankr.js'
import { createLimiter, tooMany } from '../src/lib/ratelimit.js'
import { recurringAddress, registerPermission, registerPlan, relayAddress } from '../src/lib/recurring-server.js'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 200)

const hasDb = () => !!(process.env.POSTGRES_URL || process.env.DATABASE_URL)
// Per IP and instance: registrations and buy reports are rare per user; reads come from Portfolio and the index page.
const writeLimiter = createLimiter(20)
const readLimiter = createLimiter(120)

/** Stock-only indexes get recurring buys (Bankr's API, as on the index page). */
const allowedIndex = async (index: Address) => isStockOnly(await bankrApi.getIndex(index), index)

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const account = params.get('account') ?? ''
  if (!isAddress(account)) return json({ error: 'Pass ?account=0x…' }, 400)
  if (readLimiter.limited(request)) return tooMany()
  const spender = recurringAddress(process.env)
  if (params.get('history')) {
    if (!hasDb() || !spender) return json({ buys: [], attempts: [] })
    try {
      const sql = db()
      await migrate(sql)
      return json(await history(sql, spender, account))
    } catch (e) {
      console.error(`recurring history failed: ${short(e)}`)
      return json({ buys: [], attempts: [], error: 'History is unavailable right now.' })
    }
  }
  if (!hasDb() || !spender) return json({ items: [] })
  try {
    const sql = db()
    await migrate(sql)
    // A wallet the keeper paused (a real buy burned its gas after its simulation passed), so Portfolio can say why.
    const paused = await pausedUntil(sql, account, Math.floor(Date.now() / 1000)).catch(() => null)
    const rows = await pgRegistrationStore(sql, spender).listFor(account)
    return json({ items: rows.filter((r) => r.kind === 'permission' && r.permission).map((r) => ({ permission: r.permission, createdAt: r.createdAt })), paused })
  } catch (e) {
    console.error(`recurring list failed: ${short(e)}`)
    return json({ items: [], error: 'Recurring buys are unavailable right now.' }, 503)
  }
}

export async function POST(request: Request): Promise<Response> {
  const spender = recurringAddress(process.env)
  const relay = relayAddress(process.env)
  if (!spender || !relay) return json({ error: 'Recurring buys are not deployed yet.' }, 503)
  if (writeLimiter.limited(request)) return tooMany()
  if (!hasDb()) return json({ error: 'Recurring buys need the database (POSTGRES_URL).' }, 503)
  const text = await request.text()
  if (text.length > 30_000) return json({ error: 'Too large.' }, 413)
  let body: unknown
  try { body = JSON.parse(text) } catch { return json({ error: 'Send JSON.' }, 400) }
  const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || undefined) })
  const b = body as { buyTx?: unknown; plan?: unknown } | null
  if (b?.buyTx !== undefined) {
    const buyTx = b.buyTx
    if (typeof buyTx !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(buyTx)) return json({ error: 'Send { buyTx: 0x… }.' }, 400)
    try {
      // The app posts right after its own receipt arrived: one lookup, and one more after 3 s if this RPC lags. No
      // long wait, and the database is only opened for a receipt that really holds a RecurringBought event.
      const get = () => client.getTransactionReceipt({ hash: buyTx as Hex }).catch(() => null)
      const r = (await get()) ?? (await new Promise((ok) => setTimeout(ok, 3_000)).then(get))
      if (!r) return json({ error: 'Transaction not found yet.' }, 404)
      const rows = boughtIn(r, spender)
      if (!rows.length) return json({ ok: true, stored: 0 })
      const sql = db()
      await migrate(sql)
      return json({ ok: true, stored: await storeBought(sql, client as never, rows) })
    } catch (e) {
      console.error(`recurring buyTx failed: ${short(e)}`)
      return json({ error: 'Could not record the buy right now.' }, 503)
    }
  }
  const common = {
    client: client as never, spender, relay, allowedIndex, now: Math.floor(Date.now() / 1000),
    country: request.headers.get('x-vercel-ip-country'), region: request.headers.get('x-vercel-ip-country-region'),
  }
  try {
    const sql = db()
    await migrate(sql)
    const store = pgRegistrationStore(sql, spender)
    const r = b?.plan !== undefined ? await registerPlan({ ...common, store, id: b.plan }) : await registerPermission({ ...common, store, body })
    return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status)
  } catch (e) {
    console.error(`recurring register failed: ${short(e)}`)
    return json({ error: 'Could not save the recurring buy. Try again.' }, 500)
  }
}
