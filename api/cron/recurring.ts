/**
 * GET /api/cron/recurring: runs every due recurring buy (src/lib/recurring-server.ts), from Vercel Cron every 15
 * minutes (vercel.json). Protected by CRON_SECRET like the ingest job.
 *
 * Needs, server-only: CRON_SECRET; RECURRING_KEEPER_KEY (a key that only pays gas, kept as a Sensitive variable, with
 * a little ETH on Base); RECURRING_ADDRESS until the deployed address is in src/lib/recurring.ts; a Blob store for the
 * Coinbase Smart Wallet permissions; POSTGRES_URL for the history Portfolio shows (optional); RPC_URL (optional). Without the key it does a dry run and reports what it would
 * buy. VITE_BUILDER_CODE, when set, attributes the buys to Inphinity onchain.
 */
import { createPublicClient, createWalletClient, http, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { base } from 'viem/chains'
import { db, migrate } from '../../server/db.js'
import { pausedAccounts, recordAttempts, recordRevert, recordTx, scanEvents } from '../../server/recurring-log.js'
import { authorized, unauthorized } from '../../src/lib/cron-auth.js'
import { recurringAddress, runRecurring } from '../../src/lib/recurring-server.js'
import { storeFromEnv } from '../../src/lib/store.js'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request, process.env.CRON_SECRET)) return unauthorized()
  const spender = recurringAddress(process.env)
  if (!spender) return json({ ok: true, skipped: 'RecurringBuy is not deployed yet' })
  const transport = http(process.env.RPC_URL || undefined)
  const client = createPublicClient({ chain: base, transport })
  const key = process.env.RECURRING_KEEPER_KEY?.trim()
  const wallet = key && /^0x[0-9a-fA-F]{64}$/.test(key)
    ? createWalletClient({ chain: base, transport, account: privateKeyToAccount(key as Hex) })
    : null
  const hasDb = !!(process.env.POSTGRES_URL || process.env.DATABASE_URL)
  // Wallets paused after a real buy failed that had passed its simulation (server/recurring-log.ts).
  const paused = hasDb ? await (async () => { const sql = db(); await migrate(sql); return pausedAccounts(sql, Math.floor(Date.now() / 1000)) })().catch(() => undefined) : undefined
  try {
    const report = await runRecurring({
      client: client as never, wallet, store: storeFromEnv(process.env, request), spender, paused,
      now: Math.floor(Date.now() / 1000), builderCode: process.env.VITE_BUILDER_CODE?.trim() || undefined,
    })
    console.log(`recurring ${JSON.stringify({ dryRun: !wallet, plans: report.plans, permissions: report.permissions, due: report.due, sent: report.sent.length, skipped: report.skipped.length, pruned: report.pruned })}`)
    for (const s of report.skipped) console.warn(`recurring skip ${s.kind} ${s.id}: ${s.why}`)
    // History for Portfolio (server/recurring-log.ts): failed tries, the buys just sent (from their receipts) and any
    // others since the last run. Best effort: a database problem never fails the run.
    let history: string = 'no database'
    if (wallet && hasDb) {
      try {
        const sql = db()
        await migrate(sql)
        await recordAttempts(sql, report.attempts, Math.floor(Date.now() / 1000))
        await Promise.all(report.sent.map(async (s) => {
          const r = await client.waitForTransactionReceipt({ hash: s.hash, timeout: 20_000 }).catch(() => null)
          if (!r) return
          if (r.status === 'success') { await recordTx(sql, client as never, spender, s.hash); return }
          // Reverted although its simulation passed. Only spend-permission buys run the wallet's own code.
          if (s.kind !== 'permission' || !s.account) return
          const tx = await client.getTransaction({ hash: s.hash })
          const paused = await recordRevert(sql, { account: s.account, txHash: s.hash, gasUsed: r.gasUsed, gasLimit: tx.gas, at: Math.floor(Date.now() / 1000) })
          console.warn(`recurring revert ${s.account} ${s.hash}${paused ? ': wallet paused for 7 days' : ''}`)
        }))
        history = (await scanEvents(sql, client as never, spender)) ? 'logged' : 'logged (no event scan)'
      } catch (e) {
        history = `failed: ${(e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 120)}`
      }
    }
    return json({ ok: true, dryRun: !wallet, report, history })
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).split('\n')[0]
    const safe = (key ? msg.split(key).join('[key]') : msg).slice(0, 300)
    console.error(`recurring failed: ${safe}`)
    return json({ ok: false, error: safe }, 500)
  }
}
