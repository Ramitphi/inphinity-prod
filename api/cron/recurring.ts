/**
 * GET /api/cron/recurring: runs every due recurring buy the app registered (src/lib/recurring-server.ts), from Vercel
 * Cron every 15 minutes (vercel.json). Protected by CRON_SECRET like the ingest job.
 *
 * Needs, server-only: CRON_SECRET; RECURRING_KEEPER_KEY (a key that only pays gas, an operator of the KeeperRelay, kept
 * as a Sensitive variable, with a little ETH on Base); POSTGRES_URL for registrations, history and the run lease;
 * RPC_URL (optional); RECURRING_NO_PAUSE (optional: wallets never paused). The contract addresses are in
 * src/lib/recurring.ts. Without the key, or without the database, it does a dry run. VITE_BUILDER_CODE, when set,
 * attributes the buys to Inphinity onchain.
 *
 * Bankr's API is optional for the run itself (business-logic audit, 11 Dec); the database is not: without it the run
 * only reports what it would do (security review, 12 Dec); without Bankr's API, fees and the stock-only filter
 * come from registration.
 */
import { createPublicClient, createWalletClient, nonceManager, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { base } from 'viem/chains'
import { db, migrate } from '../../server/db.js'
import { serverTransport } from '../../server/rpc.js'
import { pausedAccounts, recordAttempts, recordRevert, recordTx, scanEvents } from '../../server/recurring-log.js'
import { pgRegistrationStore, releaseRunLease, takeRunLease } from '../../server/recurring-registrations.js'
import { authorized, unauthorized } from '../../src/lib/cron-auth.js'
import {
  KEEPER_LOW_WEI, MAX_TOTAL, configuredKeeper, noPauseList, parseKeeperKey, recurringAddress, relayAddress, runRecurring, type Registration,
} from '../../src/lib/recurring-server.js'
import { bankrApi, isStockOnly } from '../../src/lib/bankr.js'
import { RELAY_ABI } from '../../src/lib/recurring.js'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 200)

/** The run lease outlasts the function (maxDuration 120 s), so a crashed run frees it on its own. */
const LEASE_SECONDS = 150
/** Bankr's API must answer within this, or the run goes on without fees and the stock-only list (audit, 12 Dec). */
const BANKR_TIMEOUT_MS = 5_000
const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`timed out after ${ms} ms`)), ms))])

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request, process.env.CRON_SECRET)) return unauthorized()
  const spender = recurringAddress(process.env)
  const relay = relayAddress(process.env)
  if (!spender || !relay) return json({ ok: true, skipped: 'RecurringBuy and its KeeperRelay are not deployed yet' })
  const transport = serverTransport()
  const client = createPublicClient({ chain: base, transport })
  const { key, problem } = parseKeeperKey(process.env.RECURRING_KEEPER_KEY)
  if (problem) { console.error(`recurring: ${problem}`); return json({ ok: false, error: problem }, 500) }
  // One nonce counter for the run's sends, so back-to-back buys never reuse a nonce on a lagging RPC node (audit, 12 Dec).
  const signer = key ? createWalletClient({ chain: base, transport, account: privateKeyToAccount(key, { nonceManager }) }) : null
  const keeper = signer?.account?.address
  const warnings: string[] = []
  // The key must be an operator of the relay, or every buy waits for the last two hours of its period.
  if (keeper) {
    const op = await client.readContract({ address: relay, abi: RELAY_ABI, functionName: 'isOperator', args: [keeper] }).catch(() => null)
    if (op === false) warnings.push(`keeper key ${keeper} is not an operator of the relay ${relay}: the relay owner must call setOperator`)
    const wei = await client.getBalance({ address: keeper }).catch(() => null)
    if (wei !== null && wei < KEEPER_LOW_WEI) warnings.push(`keeper ${keeper} is low on ETH: ${Number(wei) / 1e18} ETH left; top it up`)
  }
  const now = Math.floor(Date.now() / 1000)

  // Database (optional for the run): migrate (retried next run if it fails), the lease, registrations, pauses, tries.
  const hasDb = !!(process.env.POSTGRES_URL || process.env.DATABASE_URL)
  let sql = hasDb ? db() : null
  let registrations: Registration[] | null = null
  let lease = 0 // the expiry this run took (0: none, e.g. a dry run)
  let paused: Set<string> | undefined
  let tries: Map<string, number> | undefined
  if (sql) {
    try {
      await migrate(sql)
      // Only a run that can send takes the lease: a dry run (no key: staging, a preview) never blocks the real one.
      if (signer) {
        const l = await takeRunLease(sql, spender, now, now + LEASE_SECONDS)
        if (!l.ok) {
          const stuck = l.heldUntil > now + LEASE_SECONDS
          if (stuck) console.error(`recurring: the run lease is held until ${new Date(l.heldUntil * 1000).toISOString()}, beyond any run: check idx_state`)
          return json({ ok: !stuck, skipped: stuck ? 'run lease stuck in the future' : 'another keeper run is in progress' }, stuck ? 500 : 200)
        }
        lease = now + LEASE_SECONDS
      }
      registrations = await pgRegistrationStore(sql, spender).listAll(MAX_TOTAL)
      paused = await pausedAccounts(sql, now)
      const rows = await sql<{ k: string; tries: number }[]>`
        select plan_key || ':' || period_start as k, tries from rec_attempts
        where contract = ${spender.toLowerCase()} and last_at > now() - interval '31 days'`
      tries = new Map(rows.map((r) => [r.k, r.tries]))
    } catch (e) {
      warnings.push(`database unavailable: dry run only, nothing sent: ${short(e)}`)
      sql = null
      registrations = null
    }
  } else warnings.push('no database: dry run only, nothing sent')
  // Without the database there is no run lease (two runs could send at once), no registrations (every plan naming
  // the relay would run, skipping the location and stock checks), no pauses and no back-off: never send then, only
  // report what would run (security review, 12 Dec, finding 4). The next run with the database sends as usual.
  const wallet = sql ? signer : null

  // Bankr's API: index fees (to skip buys that can never fill) and which indexes are stock-only. Optional.
  const list = await withTimeout(bankrApi.listIndexes(), BANKR_TIMEOUT_MS).catch(() => [])
  const details = await Promise.allSettled(list.map((i) => withTimeout(bankrApi.getIndex(i.address), BANKR_TIMEOUT_MS)))
  const fees = new Map<string, number>()
  const stockOnly = new Map<string, boolean>()
  for (const d of details) {
    if (d.status !== 'fulfilled') continue
    fees.set(d.value.address.toLowerCase(), d.value.feeBps)
    stockOnly.set(d.value.address.toLowerCase(), isStockOnly(d.value, d.value.address))
  }
  for (const w of warnings) console.error(`recurring: ${w}`)

  try {
    const report = await runRecurring({
      client: client as never, wallet, spender, relay, now, registrations, paused, tries,
      operator: keeper ?? configuredKeeper(process.env), feeBps: (index) => fees.get(index.toLowerCase()),
      allowedIndex: (index: Address) => stockOnly.get(index.toLowerCase()),
      builderCode: process.env.VITE_BUILDER_CODE?.trim() || undefined,
    })
    console.log(`recurring ${JSON.stringify({ dryRun: !wallet, fallback: report.fallback, plans: report.plans, due: report.due, sent: report.sent.length, skipped: report.skipped.length, closed: report.closed.length, closedOnchain: report.closedOnchain.length })}`)
    for (const s of report.skipped) console.warn(`recurring skip ${s.id}: ${s.why}`)
    // History for Portfolio (server/recurring-log.ts) and clean-up. Best effort: a database problem never fails the run.
    let history = sql ? 'logged' : 'no database'
    if (sql) {
      const noPause = noPauseList(process.env)
      try {
        // Receipts first (buys done, and sends that reverted), then the run's tries, so history is written even when
        // the run is long (audit, 12 Dec).
        const failedSends: typeof report.attempts = []
        // Each send is recorded on its own, so one RPC hiccup never skips the others, the run's tries or the scan
        // (staging, 12 Dec); a buy missed here is caught by the event scan below or the next run's.
        const recordErrors: string[] = []
        await Promise.all(report.sent.map(async (s) => { try {
          const r = await client.waitForTransactionReceipt({ hash: s.hash, timeout: 20_000 }).catch(() => null)
          if (!r) return
          if (r.status === 'success') { await recordTx(sql, client as never, spender, s.hash); return }
          // Reverted although its simulation passed: a failed try (history, and the hourly back-off), and recorded for
          // the quarantine (a wallet is paused only if the buy burned its gas).
          failedSends.push({ key: s.key, account: s.account, periodStart: s.periodStart, reason: 'the buy failed onchain' })
          const tx = await client.getTransaction({ hash: s.hash })
          const pausedNow = await recordRevert(sql, {
            account: s.account, txHash: s.hash, gasUsed: r.gasUsed, gasLimit: tx.gas, at: Math.floor(Date.now() / 1000), exempt: noPause.has(s.account.toLowerCase()),
          })
          console.warn(`recurring revert ${s.account} ${s.hash}${pausedNow ? ': wallet paused for 7 days' : ''}`)
        } catch (e) { recordErrors.push(`${s.id}: ${short(e).slice(0, 80)}`) } }))
        await recordAttempts(sql, spender, [...report.attempts, ...failedSends], Math.floor(Date.now() / 1000))
        if (registrations && report.closed.length) await pgRegistrationStore(sql, spender).remove([...new Set(report.closed)])
        if (!(await scanEvents(sql, client as never, spender))) history = 'logged (no event scan)'
        if (recordErrors.length) history = `${history}; not recorded from receipts: ${recordErrors.join('; ')}`
      } catch (e) {
        history = `failed: ${short(e).slice(0, 120)}`
      }
      if (lease) await releaseRunLease(sql, spender, lease).catch(() => {})
    }
    return json({ ok: true, dryRun: !wallet, keeper: keeper ?? null, warnings, report, history })
  } catch (e) {
    if (sql && lease) await releaseRunLease(sql, spender, lease).catch(() => {})
    const msg = short(e)
    const safe = (key ? msg.split(key).join('[key]') : msg).slice(0, 300)
    console.error(`recurring failed: ${safe}`)
    return json({ ok: false, error: safe }, 500)
  }
}
