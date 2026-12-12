/**
 * History of recurring buys for Portfolio (DECISIONS §50): what was bought, and why a period is retrying or was
 * skipped. Two tables:
 *   rec_buys      one row per RecurringBought event, read from a transaction receipt (so a row can't be invented):
 *                 the keeper's own sends, a "first buy now" the app reports, and an event scan when the RPC allows it
 *   rec_attempts  one row per plan per period that had a failed try: how many tries and the last reason
 * A plan is keyed `plan:<id>`, as in src/lib/recurring.ts. Server-only.
 */
import { decodeEventLog, parseAbi, type Address, type Hex, type Log, type PublicClient } from 'viem'
import type { Attempt } from '../src/lib/recurring-server.js'
import type { Sql } from './db.js'

const EVENTS = parseAbi([
  'event RecurringBought(address indexed account, address indexed index, uint256 indexed planId, uint256 usdcIn, uint256 sharesOut, uint256 fee)',
])

export type BoughtRow = {
  contract: string; txHash: string; logIndex: number; key: string; account: string; index: string; usdcRaw: bigint; sharesRaw: bigint; block: bigint
}

/** RecurringBought events emitted by `spender` in these logs. */
export function parseBought(logs: readonly Pick<Log, 'address' | 'topics' | 'data' | 'transactionHash' | 'logIndex' | 'blockNumber'>[], spender: Address): BoughtRow[] {
  const rows: BoughtRow[] = []
  for (const l of logs) {
    if (l.address.toLowerCase() !== spender.toLowerCase()) continue
    try {
      const e = decodeEventLog({ abi: EVENTS, topics: l.topics, data: l.data })
      const a = e.args
      rows.push({
        contract: l.address.toLowerCase(), txHash: (l.transactionHash ?? '').toLowerCase(), logIndex: l.logIndex ?? 0, account: a.account.toLowerCase(), index: a.index.toLowerCase(),
        key: `plan:${a.planId}`,
        usdcRaw: a.usdcIn, sharesRaw: a.sharesOut, block: l.blockNumber ?? 0n,
      })
    } catch { /* another event */ }
  }
  return rows
}

/**
 * A block's time. The RPC sits behind a load balancer, so right after a buy one node can return its receipt while the
 * next doesn't have the block yet ("Block at number … could not be found", staging, 12 Dec): read it again a few times,
 * then fall back to now (a buy is recorded seconds after it lands, so the time is off by seconds at most).
 */
export async function blockTime(client: PublicClient, block: bigint, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now = () => Math.floor(Date.now() / 1000)): Promise<number> {
  for (let i = 0; i < 4; i++) {
    const b = await client.getBlock({ blockNumber: block }).catch(() => null)
    if (b) return Number(b.timestamp)
    if (i < 3) await wait(1_000)
  }
  return now()
}

async function insertBought(sql: Sql, client: PublicClient, rows: BoughtRow[]) {
  if (!rows.length) return 0
  const blocks = [...new Set(rows.map((r) => r.block))]
  const times = new Map(await Promise.all(blocks.map(async (b) => [b, await blockTime(client, b)] as const)))
  for (const r of rows) {
    await sql`insert into rec_buys (contract, tx_hash, log_index, plan_key, account, index_addr, usdc_raw, shares_raw, block, ts)
      values (${r.contract}, ${r.txHash}, ${r.logIndex}, ${r.key}, ${r.account}, ${r.index}, ${r.usdcRaw.toString()}, ${r.sharesRaw.toString()},
        ${r.block.toString()}, to_timestamp(${times.get(r.block)!}))
      on conflict do nothing`
  }
  return rows.length
}

/** Records the recurring buys in one transaction, from its receipt. Returns how many it found (0 if none). */
export async function recordTx(sql: Sql, client: PublicClient, spender: Address, hash: Hex): Promise<number> {
  const receipt = await client.getTransactionReceipt({ hash })
  if (receipt.status !== 'success') return 0
  return insertBought(sql, client, parseBought(receipt.logs, spender))
}

/** The recurring buys in an already-fetched successful receipt (none for a failed one). */
export const boughtIn = (receipt: { status: string; logs: Parameters<typeof parseBought>[0] }, spender: Address) =>
  receipt.status === 'success' ? parseBought(receipt.logs, spender) : []

/** Stores rows already parsed from a receipt. */
export const storeBought = (sql: Sql, client: PublicClient, rows: BoughtRow[]) => insertBought(sql, client, rows)

const cursorKey = (spender: Address) => `recurring_block:${spender.toLowerCase()}`
/**
 * Catches buys the keeper didn't send (the owner's, or anyone's after the executor window) with eth_getLogs from the
 * last block read. Best effort: some public RPCs refuse or rate-limit eth_getLogs; then this returns false and the
 * receipts above still cover the keeper's buys and the app's first buys.
 */
export async function scanEvents(sql: Sql, client: PublicClient, spender: Address, maxBlocks = 5_000n): Promise<boolean> {
  try {
    const latest = await client.getBlockNumber()
    const [row] = await sql<{ value: string }[]>`select value from idx_state where key = ${cursorKey(spender)}`
    const from = row ? BigInt(row.value) + 1n : latest - 2_000n
    if (from > latest) return true
    const to = from + maxBlocks - 1n < latest ? from + maxBlocks - 1n : latest
    const logs = await client.getLogs({ address: spender, event: EVENTS[0], fromBlock: from, toBlock: to })
    await insertBought(sql, client, parseBought(logs, spender))
    await sql`insert into idx_state (key, value) values (${cursorKey(spender)}, ${to.toString()}) on conflict (key) do update set value = excluded.value`
    return true
  } catch {
    return false
  }
}

/**
 * One more failed try per plan and period, with the latest reason. One statement for the whole run (audit, 12 Dec: a
 * row-by-row loop over thousands of rows could use up the cron's time).
 */
export async function recordAttempts(sql: Sql, contract: Address, attempts: Attempt[], at: number) {
  if (!attempts.length) return
  // The same plan and period twice in one run (two reasons) is folded into one row: one insert can't touch a row twice.
  const byKey = new Map<string, { a: Attempt; n: number }>()
  for (const a of attempts) {
    const k = `${a.key}:${a.periodStart}`
    const prev = byKey.get(k)
    byKey.set(k, { a, n: (prev?.n ?? 0) + 1 })
  }
  const rows = [...byKey.values()]
  await sql`insert into rec_attempts (contract, plan_key, period_start, account, tries, last_reason, last_at)
    select ${contract.toLowerCase()}, k, p, acct, n, r, to_timestamp(${at})
    from unnest(${rows.map((x) => x.a.key)}::text[], ${rows.map((x) => x.a.periodStart)}::bigint[],
      ${rows.map((x) => x.a.account.toLowerCase())}::text[], ${rows.map((x) => x.n)}::int[],
      ${rows.map((x) => x.a.reason.slice(0, 300))}::text[]) as t(k, p, acct, n, r)
    on conflict (contract, plan_key, period_start) do update
      set tries = rec_attempts.tries + excluded.tries, last_reason = excluded.last_reason, last_at = excluded.last_at`
}

export type History = {
  buys: { key: string; txHash: string; index: string; usdcRaw: string; sharesRaw: string; at: number }[]
  attempts: { key: string; periodStart: number; tries: number; reason: string; at: number }[]
}

/** One wallet's recurring-buy history, newest first (at most 200 of each). */
export async function history(sql: Sql, contract: Address, account: string): Promise<History> {
  const a = account.toLowerCase()
  const c = contract.toLowerCase()
  const buys = await sql<{ plan_key: string; tx_hash: string; index_addr: string; usdc_raw: string; shares_raw: string; at: number }[]>`
    select plan_key, tx_hash, index_addr, usdc_raw::text, shares_raw::text, extract(epoch from ts)::float8 as at
    from rec_buys where contract = ${c} and account = ${a} order by ts desc, log_index desc limit 200`
  const attempts = await sql<{ plan_key: string; period_start: string; tries: number; last_reason: string; at: number }[]>`
    select plan_key, period_start::text, tries, last_reason, extract(epoch from last_at)::float8 as at
    from rec_attempts where contract = ${c} and account = ${a} order by period_start desc limit 200`
  return {
    buys: buys.map((r) => ({ key: r.plan_key, txHash: r.tx_hash, index: r.index_addr, usdcRaw: r.usdc_raw, sharesRaw: r.shares_raw, at: Math.round(r.at) })),
    attempts: attempts.map((r) => ({ key: r.plan_key, periodStart: Number(r.period_start), tries: r.tries, reason: r.last_reason, at: Math.round(r.at) })),
  }
}

// ── Quarantine (QuillShield re-run, H-1; narrowed 11 Dec) ─────────────────────────────────────────────────────────
// A buy the keeper sent that reverts although its simulation passed is recorded. A wallet is paused for a week only
// when such a buy burned (almost) all its gas, which would mean someone is costing the keeper on purpose. Since 12 Dec
// every plan is an approval plan and a buy never runs the owner's own code, so this is a backstop that should not
// fire; ordinary reverts (the price moving past the cap in the seconds before the block) are only counted. Wallets in
// RECURRING_NO_PAUSE (the team's test wallets) are never paused.

export const PAUSE_SECONDS = 7 * 86_400
const STRIKE_WINDOW_SECONDS = 86_400

/** Records one reverted keeper buy; returns true when the wallet is now paused. */
export async function recordRevert(sql: Sql, r: { account: string; txHash: string; gasUsed: bigint; gasLimit: bigint; at: number; exempt?: boolean }): Promise<boolean> {
  const burned = r.gasLimit > 0n && r.gasUsed * 10n >= r.gasLimit * 9n
  const a = r.account.toLowerCase()
  const [row] = await sql<{ strikes: number; last_at: number }[]>`
    select strikes, extract(epoch from last_at)::float8 as last_at from rec_quarantine where account = ${a}`
  const strikes = row && r.at - row.last_at < STRIKE_WINDOW_SECONDS ? row.strikes + 1 : 1
  const pause = burned && !r.exempt
  const reason = pause ? 'a buy used all its gas and failed' : burned ? 'a buy used all its gas and failed (test wallet: not paused)' : 'a buy failed after passing simulation'
  await sql`insert into rec_quarantine (account, strikes, last_at, paused_until, reason, tx_hash)
    values (${a}, ${strikes}, to_timestamp(${r.at}), ${pause ? sql`to_timestamp(${r.at + PAUSE_SECONDS})` : null}, ${reason}, ${r.txHash.toLowerCase()})
    on conflict (account) do update set strikes = excluded.strikes, last_at = excluded.last_at,
      paused_until = coalesce(excluded.paused_until, rec_quarantine.paused_until), reason = excluded.reason, tx_hash = excluded.tx_hash`
  return pause
}

/** Wallets paused right now (lowercase). */
export async function pausedAccounts(sql: Sql, now: number): Promise<Set<string>> {
  const rows = await sql<{ account: string }[]>`select account from rec_quarantine where paused_until > to_timestamp(${now})`
  return new Set(rows.map((r) => r.account))
}

/** When one wallet's pause ends (unix seconds), or null. */
export async function pausedUntil(sql: Sql, account: string, now: number): Promise<{ until: number; reason: string } | null> {
  const [row] = await sql<{ until: number; reason: string }[]>`
    select extract(epoch from paused_until)::float8 as until, reason from rec_quarantine
    where account = ${account.toLowerCase()} and paused_until > to_timestamp(${now})`
  return row ? { until: Math.round(row.until), reason: row.reason } : null
}

