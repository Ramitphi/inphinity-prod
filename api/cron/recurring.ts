/**
 * GET /api/cron/recurring: runs every due recurring buy (src/lib/recurring-server.ts), from Vercel Cron every 15
 * minutes (vercel.json). Protected by CRON_SECRET like the ingest job.
 *
 * Needs, server-only: CRON_SECRET; RECURRING_KEEPER_KEY (a key that only pays gas, kept as a Sensitive variable, with
 * a little ETH on Base); RECURRING_ADDRESS until the deployed address is in src/lib/recurring.ts; Postgres (POSTGRES_URL) for the
 * Coinbase Smart Wallet permissions; POSTGRES_URL for the history Portfolio shows (optional); RPC_URL (optional). Without the key it does a dry run and reports what it would
 * buy. VITE_BUILDER_CODE, when set, attributes the buys to Inphinity onchain.
 */
import { createPublicClient, createWalletClient, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { base } from 'viem/chains'
import { db, migrate } from '../../server/db.js'
import { pausedAccounts, recordAttempts, recordRevert, recordTx, scanEvents } from '../../server/recurring-log.js'
import { authorized, unauthorized } from '../../src/lib/cron-auth.js'
import { KEEPER_LOW_WEI, configuredKeeper, parseKeeperKey, recurringAddress, runRecurring } from '../../src/lib/recurring-server.js'
import { pgPermissionStore } from '../../server/recurring-permissions.js'
import { planCandidates, savePlanScan, type Candidates } from '../../server/recurring-plans.js'
import { bankrApi } from '../../src/lib/bankr.js'
import { RECURRING_ABI } from '../../src/lib/recurring.js'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request, process.env.CRON_SECRET)) return unauthorized()
  const spender = recurringAddress(process.env)
  if (!spender) return json({ ok: true, skipped: 'RecurringBuy is not deployed yet' })
  const transport = http(process.env.RPC_URL || undefined)
  const client = createPublicClient({ chain: base, transport })
  const { key, problem } = parseKeeperKey(process.env.RECURRING_KEEPER_KEY)
  if (problem) { console.error(`recurring: ${problem}`); return json({ ok: false, error: problem }, 500) }
  const wallet = key ? createWalletClient({ chain: base, transport, account: privateKeyToAccount(key) }) : null
  // The key must belong to the keeper that plans name as executor, or every buy waits out the 2-hour window and the
  // window protects nothing. Checked every run; a mismatch is logged loudly and reported (the run still goes on).
  const keeper = wallet?.account?.address
  const configured = configuredKeeper(process.env)
  const warnings: string[] = []
  if (keeper && !configured) warnings.push('no keeper address configured (RECURRING_KEEPER / VITE_RECURRING_KEEPER): new plans get no executor window')
  if (keeper && configured && keeper.toLowerCase() !== configured.toLowerCase()) {
    warnings.push(`keeper key is for ${keeper} but plans name ${configured} as executor: fix RECURRING_KEEPER_KEY or the keeper address`)
  }
  if (keeper) {
    const wei = await client.getBalance({ address: keeper }).catch(() => null)
    if (wei !== null && wei < KEEPER_LOW_WEI) warnings.push(`keeper ${keeper} is low on ETH: ${Number(wei) / 1e18} ETH left; top it up`)
  }
  for (const w of warnings) console.error(`recurring: ${w}`)
  const hasDb = !!(process.env.POSTGRES_URL || process.env.DATABASE_URL)
  const now = Math.floor(Date.now() / 1000)
  // From the database (all optional; the run works without them, just less efficiently): wallets paused after a real
  // buy failed that had passed its simulation, the plan ids worth reading, and failed tries per period for back-off.
  let paused: Set<string> | undefined
  let candidates: Candidates | undefined
  let tries: Map<string, number> | undefined
  const sql = hasDb ? db() : null
  if (sql) {
    try {
      await migrate(sql)
      paused = await pausedAccounts(sql, now)
      const count = Number(await client.readContract({ address: spender, abi: RECURRING_ABI, functionName: 'planCount' }))
      candidates = await planCandidates(sql, spender, count, now)
      const rows = await sql<{ k: string; tries: number }[]>`
        select plan_key || ':' || period_start as k, tries from rec_attempts
        where contract = ${spender.toLowerCase()} and last_at > now() - interval '31 days'`
      tries = new Map(rows.map((r) => [r.k, r.tries]))
    } catch (e) {
      console.error(`recurring db read failed: ${(e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 200)}`)
    }
  }
  // Index fees, so plans whose cost cap is below the fee (they can never fill) aren't simulated every run.
  const list = await bankrApi.listIndexes().catch(() => [])
  const details = await Promise.allSettled(list.map((i) => bankrApi.getIndex(i.address)))
  const fees = new Map(details.flatMap((d) => (d.status === 'fulfilled' ? [[d.value.address.toLowerCase(), d.value.feeBps] as const] : [])))
  try {
    const report = await runRecurring({
      client: client as never, wallet, permissions: sql ? pgPermissionStore(sql, spender) : null, spender, paused, tries,
      planIds: candidates ? () => candidates.ids : undefined, feeBps: (index) => fees.get(index.toLowerCase()),
      now: Math.floor(Date.now() / 1000), builderCode: process.env.VITE_BUILDER_CODE?.trim() || undefined,
    })
    console.log(`recurring ${JSON.stringify({ dryRun: !wallet, plans: report.plans, permissions: report.permissions, due: report.due, sent: report.sent.length, skipped: report.skipped.length, pruned: report.pruned })}`)
    for (const s of report.skipped) console.warn(`recurring skip ${s.kind} ${s.id}: ${s.why}`)
    // History for Portfolio (server/recurring-log.ts): failed tries, the buys just sent (from their receipts) and any
    // others since the last run. Best effort: a database problem never fails the run.
    let history: string = 'no database'
    if (sql && candidates) await savePlanScan(sql, spender, candidates, report.planStates).catch((e: unknown) => console.error(`recurring plan scan save failed: ${String(e).slice(0, 200)}`))
    if (wallet && sql) {
      try {
        await recordAttempts(sql, spender, report.attempts, Math.floor(Date.now() / 1000))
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
    return json({ ok: true, dryRun: !wallet, keeper: keeper ?? null, warnings, report, history })
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).split('\n')[0]
    const safe = (key ? msg.split(key).join('[key]') : msg).slice(0, 300)
    console.error(`recurring failed: ${safe}`)
    return json({ ok: false, error: safe }, 500)
  }
}
