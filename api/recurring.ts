/**
 * /api/recurring: the Coinbase Smart Wallet spend permissions behind recurring buys (src/lib/recurring-server.ts).
 *   GET  ?account=0x…              that wallet's stored permissions (public data: anyone could trigger them anyway)
 *   POST { permission, signature } store a signed permission; checks location, terms, smart wallet and signature
 * Approval plans (other wallets) live in the RecurringBuy contract itself and don't come here.
 * Needs a connected Blob store and RECURRING_ADDRESS (or the deployed address in src/lib/recurring.ts).
 */
import { createPublicClient, http, isAddress } from 'viem'
import { base } from 'viem/chains'
import { listPermissions, recurringAddress, savePermission } from '../src/lib/recurring-server.js'
import { NO_STORE, storeFromEnv } from '../src/lib/store.js'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export async function GET(request: Request): Promise<Response> {
  const account = new URL(request.url).searchParams.get('account') ?? ''
  if (!isAddress(account)) return json({ error: 'Pass ?account=0x…' }, 400)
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
