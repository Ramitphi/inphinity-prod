/**
 * Gifted Stock campaign task: "buy an Inphinity index" (DECISIONS §49). Gifted Stock's Partner API task calls our
 * endpoint (api/campaign-check.ts) when a participant presses Verify; we answer 200 (done) or 400 with a message
 * (not yet). Their format is Zealy's: a JSON body with `accounts.wallet` (lowercase) and, when a key is saved in the
 * task, `x-api-key` plus `x-giftedstock-timestamp` and `x-giftedstock-signature` = hex HMAC-SHA256 of
 * "<timestamp>.<raw body>" under that key (docs.giftedstock.com/developers/partner-api-task, read 2 Dec 2026).
 *
 * "Done" means the wallet has a buy of a Bankr stock index carrying Inphinity's Builder Code in our indexer
 * (idx_moves × idx_txs.via_inphinity, the same data as /api/stats), at or after `since` and worth at least `minUsd`.
 * The wallet is the one that received the index shares (from Transfer logs), so smart wallets count correctly.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { campaignRule } from './campaign-lists.js'
import type { Sql } from './db.js'

/** How long a signed call stays valid, in seconds (replays after this are refused). */
export const SIGNATURE_WINDOW_S = 300

/** True when the call is Gifted Stock's: `raw` is the body exactly as received. */
export function signedByGiftedStock(key: string, timestamp: string | null, signature: string | null, raw: string, nowS: number): boolean {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(signature)) return false
  if (Math.abs(nowS - Number(timestamp)) > SIGNATURE_WINDOW_S) return false
  const want = createHmac('sha256', key).update(`${timestamp}.${raw}`).digest()
  const got = Buffer.from(signature, 'hex')
  return want.length === got.length && timingSafeEqual(want, got)
}

export type CheckParams = { since: Date | null; minUsd: number; excluded: ReadonlySet<string> }

/**
 * The task's settings, from the endpoint URL saved in the campaign (so one endpoint serves every campaign):
 * `?since=2026-12-05` (a date or ISO time; buys before it don't count), `?minUsd=1` (default 1), and
 * `?exclude=<name>` (a campaign rule in server/campaign-lists.ts: wallets that can't take part, and the moment buys
 * start counting, which wins over an earlier `since`).
 */
export function checkParams(url: URL): CheckParams | { error: string } {
  const s = url.searchParams.get('since')
  const since = s ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s) : null
  if (since && Number.isNaN(since.getTime())) return { error: 'since must be a date like 2026-12-05' }
  const m = url.searchParams.get('minUsd')
  const minUsd = m === null ? 1 : Number(m)
  if (!Number.isFinite(minUsd) || minUsd < 0 || minUsd > 100_000) return { error: 'minUsd must be a number from 0 to 100000' }
  const x = url.searchParams.get('exclude')
  const rule = x ? campaignRule(x) : { excluded: new Set<string>(), countsFrom: null }
  if (!rule) return { error: `no campaign rule named ${x}` }
  const from = rule.countsFrom && (!since || rule.countsFrom > since) ? rule.countsFrom : since
  return { since: from, minUsd, excluded: rule.excluded }
}

/** The participant's wallet from a Gifted Stock / Zealy body, lowercased, or null. */
export function walletOf(body: unknown): string | null {
  const b = body as { accounts?: { wallet?: unknown }; userId?: unknown } | null
  const w = typeof b?.accounts?.wallet === 'string' ? b.accounts.wallet : typeof b?.userId === 'string' ? b.userId : null
  return w && /^0x[0-9a-fA-F]{40}$/.test(w) ? w.toLowerCase() : null
}

/** The wallet's biggest qualifying buy through Inphinity, in USD, or null when it has none. */
export async function inphinityBuy(sql: Sql, wallet: string, p: CheckParams): Promise<number | null> {
  const rows = await sql<{ usd: number | null }[]>`
    select max(m.usd) as usd from idx_moves m join idx_txs t on t.hash = m.tx_hash
    where m.wallet = ${wallet} and m.kind = 'buy' and t.via_inphinity
      and (${p.since}::timestamptz is null or t.ts >= ${p.since})`
  const usd = rows[0]?.usd
  return usd !== null && usd !== undefined && usd >= p.minUsd ? usd : null
}

/** The message a wallet on the task's exclusion list sees (one line, at most 200 characters). */
export const NOT_ELIGIBLE_MESSAGE = 'This wallet won a prize in an earlier Inphinity campaign, so it can\'t take part in this one. Thanks for joining before!'

/** The message a participant sees when the task isn't done yet (one line, at most 200 characters). */
export function notYetMessage(p: CheckParams): string {
  const amount = p.minUsd > 1 ? ` of at least $${p.minUsd}` : ''
  const iso = p.since?.toISOString()
  // A date alone at midnight UTC; otherwise the time too, so a buy earlier that day isn't mistaken for a qualifying one.
  const when = !iso ? '' : iso.endsWith('T00:00:00.000Z') ? ` since ${iso.slice(0, 10)}` : ` since ${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`
  return `No buy of an index${amount} on inphinity.trade from this wallet${when} yet. Bought just now? Wait a minute, then verify again.`.slice(0, 200)
}
