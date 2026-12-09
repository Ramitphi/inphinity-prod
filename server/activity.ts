/**
 * Creates, redeems and fee claims sent through Inphinity, for the public analytics (DECISIONS §44). Buys and sells are
 * already indexed from the chain (`sync.ts`); these three are not, because Bankr's swap feed doesn't list them and the
 * public RPC refuses `eth_getLogs`. The app posts the hash of each one it completes (`api/activity.ts`); this module
 * checks it against the chain before anything is stored, so a row can't be invented:
 *  - the transaction succeeded and its calldata carries Inphinity's Builder Code (anywhere, so smart-account and
 *    MetaMask-delegation wrappers count too);
 *  - create: Bankr's IndexFactory emitted IndexCreated (the index and its creator come from that event);
 *  - redeem: index shares were burned (a Transfer to the zero address from a contract the caller then confirms is a
 *    Bankr index);
 *  - claim: Bankr's FeeSplitter took part and paid out.
 * The wallet is read from the chain and stored, but the analytics API only ever returns counts and sums.
 */
import { decodeEventLog, parseAbi, type Hex } from 'viem'
import type { Sql } from './db.js'

export const ACTIVITY_KINDS = ['create', 'redeem', 'claim'] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]
export const isActivityKind = (v: unknown): v is ActivityKind => typeof v === 'string' && (ACTIVITY_KINDS as readonly string[]).includes(v)

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const ZERO_TOPIC = `0x${'0'.repeat(64)}`
const factoryEvents = parseAbi([
  'event IndexCreated(address indexed vault, address indexed creator, string name, string symbol, address[] components, uint16[] weightsBps, bytes32 stablePoolId, bytes32 wethPoolId, (uint16 feeBps, uint16 holderShareBps) fees, uint16 creatorShareBps, (uint8 mode, uint8 rule, uint16 driftBps) rebalance, bool passRequired, bool stockBearing, uint256 deadShares, uint256 creatorShares)',
])

export type TxFacts = { status: 'success' | 'reverted'; input: Hex; from: string; logs: readonly { address: string; topics: readonly Hex[]; data: Hex }[] }
export type Contracts = { factory: string; feeSplitter: string; usdc: string }
export type Parsed = { wallet: string; vault: string | null; usdcRaw: bigint; sharesRaw: bigint }

const lc = (a: string) => a.toLowerCase()
const topicAddress = (t: Hex | undefined) => (t ? `0x${t.slice(26)}`.toLowerCase() : '')
const amount = (data: Hex) => { try { return BigInt(data) } catch { return 0n } }

/** What a transaction shows for `kind`, or why it doesn't count. Pure: the route supplies the chain facts. */
export function parseActivity(kind: ActivityKind, tx: TxFacts, suffixHex: string, c: Contracts): Parsed | { error: string } {
  if (tx.status !== 'success') return { error: 'the transaction did not succeed' }
  if (!tx.input.toLowerCase().includes(suffixHex)) return { error: 'the transaction was not sent through Inphinity' }
  const transfers = tx.logs.filter((l) => l.topics[0] === TRANSFER && l.topics.length === 3)
  const usdcFrom = (who: string) => transfers.filter((l) => lc(l.address) === lc(c.usdc) && topicAddress(l.topics[1]) === lc(who)).reduce((s, l) => s + amount(l.data), 0n)

  if (kind === 'create') {
    for (const l of tx.logs) {
      if (lc(l.address) !== lc(c.factory)) continue
      try {
        const ev = decodeEventLog({ abi: factoryEvents, data: l.data, topics: l.topics as [Hex, ...Hex[]] })
        const creator = lc(ev.args.creator)
        return { wallet: creator, vault: lc(ev.args.vault), usdcRaw: usdcFrom(creator), sharesRaw: ev.args.creatorShares }
      } catch { /* another factory event */ }
    }
    return { error: 'no IndexCreated event from Bankr\'s factory' }
  }

  if (kind === 'redeem') {
    const burn = transfers.find((l) => lc(l.address) !== lc(c.usdc) && l.topics[2] === ZERO_TOPIC && amount(l.data) > 0n)
    if (!burn) return { error: 'no index shares were burned' }
    return { wallet: topicAddress(burn.topics[1]), vault: lc(burn.address), usdcRaw: 0n, sharesRaw: amount(burn.data) }
  }

  // claim
  // The splitter either logs its own event or shows up as the sender of the payout; either proves it took part.
  const paid = transfers.filter((l) => topicAddress(l.topics[1]) === lc(c.feeSplitter))
  if (!paid.length && !tx.logs.some((l) => lc(l.address) === lc(c.feeSplitter))) return { error: 'Bankr\'s fee splitter was not involved' }
  if (!paid.length) return { error: 'nothing was paid out' }
  const usdcPaid = paid.filter((l) => lc(l.address) === lc(c.usdc)).reduce((s, l) => s + amount(l.data), 0n)
  return { wallet: topicAddress(paid[0].topics[2]), vault: null, usdcRaw: usdcPaid, sharesRaw: 0n }
}

export type ActivityRow = { hash: string; kind: ActivityKind; vault: string | null; wallet: string; usd: number; block: bigint; ts: Date }

/** Stores one verified action. False when the hash was already stored (a retry or a second tab). */
export async function saveActivity(sql: Sql, r: ActivityRow): Promise<boolean> {
  const rows = await sql`
    insert into app_activity (tx_hash, kind, vault, wallet, usd, block, ts)
    values (${r.hash}, ${r.kind}, ${r.vault}, ${r.wallet}, ${r.usd}, ${r.block.toString()}, ${r.ts})
    on conflict (tx_hash) do nothing returning tx_hash`
  return rows.length > 0
}

export async function hasActivity(sql: Sql, hash: string): Promise<boolean> {
  const rows = await sql`select 1 from app_activity where tx_hash = ${hash}`
  return rows.length > 0
}
