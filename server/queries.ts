/** Read side of the indexer: a wallet's P&L and the traction numbers. */
import { positions, type Move, type MoveKind } from './ledger.js'
import { migrate, type Sql } from './db.js'
import { fillDays, type Analytics } from '../src/lib/analytics-data.js'

export type PnlPosition = {
  vault: string; symbol: string; name: string
  sharesRaw: string; costUsd: number; realisedUsd: number; paidUsd: number; receivedUsd: number
  moves: number; estimated: boolean; incomplete: boolean; firstAt: string; lastAt: string
}

export async function walletPnl(sql: Sql, wallet: string) {
  await migrate(sql)
  const w = wallet.toLowerCase()
  const rows = await sql<{ vault: string; symbol: string; name: string; block: string; tx_index: number; ts: Date; shares_raw: string; usd: number; kind: MoveKind; estimated: boolean }[]>`
    select m.vault, v.symbol, v.name, t.block, t.tx_index, t.ts, m.shares_raw, m.usd, m.kind, m.estimated
    from idx_moves m join idx_txs t on t.hash = m.tx_hash join idx_vaults v on v.address = m.vault
    where m.wallet = ${w}`
  const moves: Move[] = rows.map((r) => ({ vault: r.vault, block: Number(r.block), txIndex: r.tx_index, sharesRaw: BigInt(r.shares_raw), usd: r.usd, kind: r.kind, estimated: r.estimated }))
  const meta = new Map(rows.map((r) => [r.vault, r]))
  const at = new Map(rows.map((r) => [`${r.vault}|${r.block}`, r.ts]))
  const out: PnlPosition[] = positions(moves).map((p) => ({
    vault: p.vault, symbol: meta.get(p.vault)!.symbol, name: meta.get(p.vault)!.name,
    sharesRaw: p.sharesRaw.toString(), costUsd: p.costUsd, realisedUsd: p.realisedUsd, paidUsd: p.paidUsd, receivedUsd: p.receivedUsd,
    moves: p.moves, estimated: p.estimated, incomplete: p.incomplete,
    firstAt: at.get(`${p.vault}|${p.firstBlock}`)!.toISOString(), lastAt: at.get(`${p.vault}|${p.lastBlock}`)!.toISOString(),
  }))
  return { wallet: w, positions: out, ...(await syncedTo(sql)) }
}

/**
 * How far the indexer has read. `caughtUp` is false until a sync round has read every trade up to the feed's head
 * (a fresh database takes a few rounds): until then a wallet's moves are only a prefix of its history, and the app
 * shows no cost or P&L rather than numbers from part of it.
 */
export async function syncedTo(sql: Sql) {
  const [r] = await sql<{ block: string | null; at: string | null; pending: string | null }[]>`
    select (select min(synced_block) from idx_vaults)::text as block, (select value from idx_state where key = 'synced_at') as at,
      (select value from idx_state where key = 'pending') as pending`
  return { syncedBlock: r?.block ? Number(r.block) : null, syncedAt: r?.at ?? null, caughtUp: r?.pending === '0' }
}

/**
 * Traction on stock indexes: trades, unique wallets and USD volume (USDC-pool buys and sells at the USDC that moved,
 * other trades at NAV), all of them and the ones carrying Inphinity's Builder Code. Creation buys count as trades.
 */
export async function stats(sql: Sql) {
  await migrate(sql)
  const rows = await sql<{ scope: string; trades: string; wallets: string; volume_usd: number | null }[]>`
    select 'all' as scope, count(distinct m.tx_hash)::text as trades, count(distinct m.wallet)::text as wallets, sum(m.usd) as volume_usd
      from idx_moves m
    union all
    select 'inphinity', count(distinct m.tx_hash)::text, count(distinct m.wallet)::text, sum(m.usd)
      from idx_moves m join idx_txs t on t.hash = m.tx_hash where t.via_inphinity`
  const perIndex = await sql<{ symbol: string; vault: string; trades: string; wallets: string; volume_usd: number | null }[]>`
    select v.symbol, v.address as vault, count(distinct m.tx_hash)::text as trades, count(distinct m.wallet)::text as wallets, sum(m.usd) as volume_usd
    from idx_vaults v left join idx_moves m on m.vault = v.address group by v.symbol, v.address order by sum(m.usd) desc nulls last`
  const pick = (s: string) => {
    const r = rows.find((x) => x.scope === s)
    return { trades: Number(r?.trades ?? 0), wallets: Number(r?.wallets ?? 0), volumeUsd: r?.volume_usd ?? 0 }
  }
  return {
    all: pick('all'),
    inphinity: pick('inphinity'),
    perIndex: perIndex.map((r) => ({ symbol: r.symbol, vault: r.vault, trades: Number(r.trades), wallets: Number(r.wallets), volumeUsd: r.volume_usd ?? 0 })),
    ...(await syncedTo(sql)),
  }
}

/**
 * The public analytics (DECISIONS §44): Inphinity vs all Bankr stock indexes, the last 30 days, per index, and the
 * creates, redeems and claims the app recorded (`app_activity`). Counts and sums, plus the top 10 wallets by volume
 * through Inphinity (public chain data, shown at Ramit's request).
 */
export async function analytics(sql: Sql, now = new Date()): Promise<Analytics> {
  await migrate(sql)
  const base = await stats(sql)
  const [act, created, daily, perIndex, wallets, top] = await Promise.all([
    sql<{ kind: string; n: string; usd: number | null }[]>`select kind, count(*)::text as n, sum(usd) as usd from app_activity group by kind`,
    sql<{ vault: string; symbol: string | null; name: string | null; ts: Date }[]>`
      select a.vault, v.symbol, v.name, a.ts from app_activity a left join idx_vaults v on v.address = a.vault
      where a.kind = 'create' order by a.ts desc limit 50`,
    sql<{ day: string; it: string; iv: number | null; iw: string; at: string; av: number | null }[]>`
      select to_char(date_trunc('day', t.ts at time zone 'UTC'), 'YYYY-MM-DD') as day,
        (count(distinct m.tx_hash) filter (where t.via_inphinity))::text as it, sum(m.usd) filter (where t.via_inphinity) as iv,
        (count(distinct m.wallet) filter (where t.via_inphinity))::text as iw,
        count(distinct m.tx_hash)::text as at, sum(m.usd) as av
      from idx_moves m join idx_txs t on t.hash = m.tx_hash
      where t.ts >= ${new Date(now.getTime() - 31 * 86_400_000)} group by 1`,
    sql<{ symbol: string; vault: string; trades: string; wallets: string; vol: number | null; ivol: number | null }[]>`
      select v.symbol, v.address as vault, count(distinct m.tx_hash)::text as trades, count(distinct m.wallet)::text as wallets,
        sum(m.usd) as vol, sum(m.usd) filter (where t.via_inphinity) as ivol
      from idx_vaults v left join idx_moves m on m.vault = v.address left join idx_txs t on t.hash = m.tx_hash
      group by v.symbol, v.address order by sum(m.usd) desc nulls last`,
    sql<{ n: string }[]>`
      select count(*)::text as n from (
        select m.wallet from idx_moves m join idx_txs t on t.hash = m.tx_hash where t.via_inphinity
        union select wallet from app_activity) w`,
    sql<{ wallet: string; trades: string; vol: number | null; last: Date }[]>`
      select m.wallet, count(distinct m.tx_hash)::text as trades, sum(m.usd) as vol, max(t.ts) as last
      from idx_moves m join idx_txs t on t.hash = m.tx_hash where t.via_inphinity
      group by m.wallet order by sum(m.usd) desc nulls last limit 10`,
  ])
  const total = (k: string) => { const r = act.find((x) => x.kind === k); return { count: Number(r?.n ?? 0), usd: r?.usd ?? 0 } }
  return {
    inphinity: { ...base.inphinity, wallets: Number(wallets[0]?.n ?? base.inphinity.wallets) },
    all: base.all,
    creates: total('create'), redeems: total('redeem'), claims: total('claim'),
    created: created.map((r) => ({ vault: r.vault, symbol: r.symbol, name: r.name, at: new Date(r.ts).toISOString() })),
    daily: fillDays(daily.map((r) => ({ day: r.day, inphinityTrades: Number(r.it), inphinityVolumeUsd: r.iv ?? 0, inphinityWallets: Number(r.iw), allTrades: Number(r.at), allVolumeUsd: r.av ?? 0 })), 30, now),
    perIndex: perIndex.map((r) => ({ symbol: r.symbol, vault: r.vault, trades: Number(r.trades), wallets: Number(r.wallets), volumeUsd: r.vol ?? 0, inphinityVolumeUsd: r.ivol ?? 0 })),
    topWallets: top.map((r) => ({ wallet: r.wallet, trades: Number(r.trades), volumeUsd: r.vol ?? 0, lastAt: new Date(r.last).toISOString() })),
    syncedAt: base.syncedAt,
    generatedAt: now.toISOString(),
  }
}
