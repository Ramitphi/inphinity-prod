/**
 * Fills Postgres from the chain. Read-only: it never signs or sends anything.
 *
 * 1. Discover trades: Bankr's public DEX-Screener feed (`/indexes/dex/base/events`) lists every swap on every index
 *    pool, with its transaction hash. The public Base RPC refuses `eth_getLogs`, so this is the source that works
 *    without an RPC key.
 * 2. Read the truth: for each new transaction, its receipt (who sent and received index shares and USDC, see
 *    `receipt.ts`) and its calldata (whether it carries Inphinity's Builder Code anywhere, which also works for
 *    ERC-4337 bundles). Moves that are not a plain USDC trade are valued at onchain NAV in that block.
 * 3. Advance a cursor. Rows are keyed by transaction, so a re-run or an overlap never duplicates.
 *
 * Not seen by the feed: redeems for the basket and wallet-to-wallet transfers that are not in a swap transaction. The
 * P&L API reconciles against `balanceOf` and marks such positions incomplete.
 */
import { createPublicClient, http, type Address, type Hex, type PublicClient } from 'viem'
import { base } from 'viem/chains'
import { Attribution } from 'ox/erc8021'
import { API, BANKR, CHAIN, bankrApi, lensAbi } from '../src/lib/bankr.js'
import { migrate, type Sql } from './db.js'
import { classify, movesFromLogs } from './receipt.js'
import { upstreamFrom } from '../src/lib/rpc-proxy.js'

/** Before the first Bankr index pool on Base (block 53,176,739). */
export const FEED_START_BLOCK = 53_000_000
/** Base makes about five blocks a second; stay ~30 s behind the feed's head. */
const CONFIRMATIONS = 150
/** Uniswap v4 PoolManager on Base: shares and USDC pass through it on every hook trade. */
const POOL_MANAGER = '0x498581ff718922c3f8e6a244956af099b2652b2b'
const INFRA = new Set([POOL_MANAGER, ...Object.values(BANKR)].map((a) => a.toLowerCase()))

type FeedEvent = { block: { blockNumber: number; blockTimestamp: number }; eventType: string; txnId: Hex; txnIndex: number; pairId: string }
type Pair = { id: string; asset0Id: string; asset1Id: string }

async function feed<T>(path: string): Promise<T> {
  const res = await fetch(`${API}/indexes/dex/${CHAIN}${path}`)
  if (!res.ok) throw new Error(`Bankr feed ${res.status} on ${path}`)
  return res.json() as Promise<T>
}

/**
 * Base RPC for the indexer: the server-side `RPC_URL` Secret (with `RPC_SECRET` as Basic auth, as `/api/rpc` sends it,
 * DECISIONS §18), or the public RPC when unset.
 */
export function rpcClient(): PublicClient {
  const up = upstreamFrom(process.env)
  return createPublicClient({
    chain: base, transport: http(up.url, { retryCount: 4, retryDelay: 500, fetchOptions: { headers: up.headers } }),
  }) as PublicClient
}

/** Inphinity's ERC-8021 suffix as lowercase hex without 0x, or null when no Builder Code is configured. */
export function builderSuffixHex(): string | null {
  const code = (process.env.BUILDER_CODE ?? process.env.VITE_BUILDER_CODE)?.trim()
  return code ? Attribution.toDataSuffix({ codes: [code] }).slice(2).toLowerCase() : null
}

async function getState(sql: Sql, key: string) {
  const [row] = await sql<{ value: string }[]>`select value from idx_state where key = ${key}`
  return row?.value
}
const setState = (sql: Sql, key: string, value: string) =>
  sql`insert into idx_state (key, value) values (${key}, ${value}) on conflict (key) do update set value = excluded.value`

export type SyncResult = { fromBlock: number; toBlock: number; cursor: number; newTxs: number; pending: number; vaults: number }

export async function sync(sql: Sql, opts: { client?: PublicClient; maxTxs?: number; deadline?: number } = {}): Promise<SyncResult> {
  await migrate(sql)
  const client = opts.client ?? rpcClient()
  const deadline = opts.deadline ?? Date.now() + 8_000
  const suffix = builderSuffixHex()

  // The stock indexes, from Bankr. Each has its own cursor (`synced_block`), so an index that appears later is read
  // from the start of the feed without re-reading the others.
  const listed = await bankrApi.listIndexes({ kind: 'stocks' })
  for (const i of listed) {
    const inserted = await sql`insert into idx_vaults (address, symbol, name, created_at) values (${i.address.toLowerCase()}, ${i.symbol}, ${i.name}, ${i.createdAt})
      on conflict (address) do update set symbol = excluded.symbol, name = excluded.name returning (xmax = 0) as inserted`
    // A pair cached as "not a stock index" may belong to this new vault: look those up again.
    if (inserted[0]?.inserted) await sql`delete from idx_pairs where vault is null`
  }
  const vaults = new Set(listed.map((i) => i.address.toLowerCase()))
  const cursors = new Map((await sql<{ address: string; synced_block: string | null }[]>`select address, synced_block from idx_vaults`)
    .filter((r) => vaults.has(r.address)).map((r) => [r.address, r.synced_block === null ? FEED_START_BLOCK - 1 : Number(r.synced_block)]))
  const cursor = Math.min(...cursors.values())

  const head = (await feed<{ block: { blockNumber: number } }>('/latest-block')).block.blockNumber - CONFIRMATIONS
  const from = cursor + 1
  if (from > head) return { fromBlock: from, toBlock: head, cursor, newTxs: 0, pending: 0, vaults: vaults.size }

  const events: FeedEvent[] = []
  for (let a = from; a <= head; a += 2_000_000) {
    const b = Math.min(a + 2_000_000 - 1, head)
    events.push(...(await feed<{ events: FeedEvent[] }>(`/events?fromBlock=${a}&toBlock=${b}`)).events)
  }

  // Pair id → vault (null for pairs of non-stock indexes), cached in the database.
  const pairVault = new Map((await sql<{ pair_id: string; vault: string | null }[]>`select pair_id, vault from idx_pairs`).map((r) => [r.pair_id, r.vault]))
  for (const id of new Set(events.map((e) => e.pairId))) {
    if (pairVault.has(id)) continue
    const { pair } = await feed<{ pair: Pair }>(`/pair?id=${encodeURIComponent(id)}`)
    const v = [pair.asset0Id, pair.asset1Id].map((a) => a.toLowerCase()).find((a) => vaults.has(a)) ?? null
    await sql`insert into idx_pairs (pair_id, vault) values (${id}, ${v}) on conflict (pair_id) do update set vault = excluded.vault`
    pairVault.set(id, v)
  }

  const byTx = new Map<string, FeedEvent>()
  for (const e of events) {
    const v = pairVault.get(e.pairId)
    if (e.eventType !== 'swap' || !v || e.block.blockNumber <= (cursors.get(v) ?? head)) continue
    if (!byTx.has(e.txnId.toLowerCase())) byTx.set(e.txnId.toLowerCase(), e)
  }
  const ordered = [...byTx.values()].sort((a, b) => a.block.blockNumber - b.block.blockNumber || a.txnIndex - b.txnIndex)
  const hashes = ordered.map((e) => e.txnId.toLowerCase())
  const done = new Set(hashes.length ? (await sql<{ hash: string }[]>`select hash from idx_txs where hash = any(${hashes})`).map((r) => r.hash) : [])
  const todo = ordered.filter((e) => !done.has(e.txnId.toLowerCase()))

  let processed = 0
  let stoppedAt: number | null = null
  for (const e of todo) {
    if (processed >= (opts.maxTxs ?? 200) || Date.now() > deadline) { stoppedAt = e.block.blockNumber; break }
    await indexTx(sql, client, e, vaults, suffix)
    processed++
  }

  // Transactions are processed in block order, so every block before `stoppedAt` is complete for every vault.
  const reached = stoppedAt === null ? head : stoppedAt - 1
  await sql`update idx_vaults set synced_block = greatest(coalesce(synced_block, 0), ${reached}) where address = any(${[...vaults]})`
  await setState(sql, 'synced_at', new Date().toISOString())
  return { fromBlock: from, toBlock: head, cursor: reached, newTxs: processed, pending: todo.length - processed, vaults: vaults.size }
}

async function indexTx(sql: Sql, client: PublicClient, e: FeedEvent, vaults: ReadonlySet<string>, suffix: string | null) {
  const hash = e.txnId
  const [receipt, tx] = await Promise.all([client.getTransactionReceipt({ hash }), client.getTransaction({ hash })])
  const block = Number(receipt.blockNumber)
  const via = suffix !== null && tx.input.toLowerCase().includes(suffix)
  const raw = receipt.status === 'success' ? movesFromLogs(receipt.logs, vaults, BANKR.usdc, INFRA) : []

  const navAt = new Map<string, number>()
  const rows: { tx_hash: string; vault: string; wallet: string; shares_raw: string; usdc_raw: string; usd: number; nav_per_share: number | null; kind: string; estimated: boolean }[] = []
  for (const m of raw) {
    const c = classify(m)
    let nav: number | null = null
    if (c.usdFromUsdc === null || !navAt.has(m.vault)) {
      try {
        const r = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [m.vault as Address], blockNumber: receipt.blockNumber })
        nav = Number(r[2]) / 1e18
        navAt.set(m.vault, nav)
      } catch { nav = null }
    } else nav = navAt.get(m.vault) ?? null
    const shares = Number(m.sharesRaw < 0n ? -m.sharesRaw : m.sharesRaw) / 1e18
    const usd = c.usdFromUsdc ?? (nav === null ? 0 : shares * nav)
    rows.push({
      tx_hash: hash.toLowerCase(), vault: m.vault, wallet: m.wallet, shares_raw: m.sharesRaw.toString(), usdc_raw: m.usdcRaw.toString(),
      usd, nav_per_share: nav, kind: c.kind, estimated: c.usdFromUsdc === null,
    })
  }

  await sql.begin(async (t) => {
    await t`insert into idx_txs (hash, block, tx_index, ts, sender, via_inphinity)
      values (${hash.toLowerCase()}, ${block}, ${receipt.transactionIndex}, ${new Date(e.block.blockTimestamp * 1000)}, ${tx.from.toLowerCase()}, ${via})
      on conflict (hash) do nothing`
    if (rows.length) await t`insert into idx_moves ${t(rows)} on conflict do nothing`
  })
}

/**
 * Sync if the last one is older than `maxAgeMs`, holding a short lease so concurrent requests don't all sync. Works
 * through a transaction pooler (no session advisory locks). Never throws: a failed sync leaves the old data served.
 */
export async function maybeSync(sql: Sql, maxAgeMs = 60_000) {
  try {
    await migrate(sql)
    const last = await getState(sql, 'synced_at')
    if (last && Date.now() - Date.parse(last) < maxAgeMs) return null
    const now = new Date()
    const lease = await sql`insert into idx_state (key, value) values ('lease', ${now.toISOString()})
      on conflict (key) do update set value = excluded.value
      where idx_state.value::timestamptz < ${new Date(now.getTime() - 30_000).toISOString()}::timestamptz
      returning key`
    if (lease.length === 0) return null
    return await sync(sql, { maxTxs: 60, deadline: Date.now() + 7_000 })
  } catch (e) {
    console.error('sync failed', e)
    return null
  }
}
