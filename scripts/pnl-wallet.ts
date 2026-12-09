/**
 * One wallet's P&L on stock indexes, straight from the chain, with no database: the same discovery, receipt decoding
 * and average-cost ledger as the indexer (server/sync.ts, server/receipt.ts, server/ledger.ts), then the live onchain
 * NAV and balance. Read-only: it never signs or sends anything.
 *
 *   bun scripts/pnl-wallet.ts 0xWallet
 *
 * Trades are found through Bankr's public swap feed. Redeems and plain transfers are not in that feed, so each
 * position is checked against `balanceOf`; a mismatch is reported as "history incomplete" instead of a number.
 */
import { createPublicClient, erc20Abi, formatUnits, http, isAddress, type Address, type Hex } from 'viem'
import { base } from 'viem/chains'
import { API, BANKR, CHAIN, bankrApi, lensAbi } from '../src/lib/bankr.js'
import { classify, movesFromLogs } from '../server/receipt.js'
import { positions, unrealised, type Move } from '../server/ledger.js'

const wallet = (process.argv[2] ?? '').toLowerCase()
if (!isAddress(wallet)) { console.error('Usage: bun scripts/pnl-wallet.ts 0xWallet'); process.exit(1) }

const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || undefined, { retryCount: 4, retryDelay: 500 }) })
const POOL_MANAGER = '0x498581ff718922c3f8e6a244956af099b2652b2b'
const INFRA = new Set([POOL_MANAGER, ...Object.values(BANKR)].map((a) => a.toLowerCase()))
const FEED_START_BLOCK = 53_000_000

type FeedEvent = { block: { blockNumber: number; blockTimestamp: number }; eventType: string; txnId: Hex; txnIndex: number; pairId: string }
const feed = async <T,>(path: string): Promise<T> => {
  const r = await fetch(`${API}/indexes/dex/${CHAIN}${path}`)
  if (!r.ok) throw new Error(`Bankr feed ${r.status} on ${path}`)
  return r.json() as Promise<T>
}

const listed = await bankrApi.listIndexes({ kind: 'stocks' })
const vaults = new Set(listed.map((i) => i.address.toLowerCase()))
const meta = new Map(listed.map((i) => [i.address.toLowerCase(), i]))

const head = (await feed<{ block: { blockNumber: number } }>('/latest-block')).block.blockNumber
const events: FeedEvent[] = []
for (let a = FEED_START_BLOCK; a <= head; a += 2_000_000) {
  events.push(...(await feed<{ events: FeedEvent[] }>(`/events?fromBlock=${a}&toBlock=${Math.min(a + 2_000_000 - 1, head)}`)).events)
}
const pairVault = new Map<string, string | null>()
for (const id of new Set(events.map((e) => e.pairId))) {
  const { pair } = await feed<{ pair: { asset0Id: string; asset1Id: string } }>(`/pair?id=${id}`)
  pairVault.set(id, [pair.asset0Id, pair.asset1Id].map((a) => a.toLowerCase()).find((a) => vaults.has(a)) ?? null)
}
const txs = new Map<string, FeedEvent>()
for (const e of events) if (e.eventType === 'swap' && pairVault.get(e.pairId)) txs.set(e.txnId.toLowerCase(), e)
console.log(`${listed.length} stock indexes; ${txs.size} stock-index swap transactions on Base up to block ${head}. Reading receipts…`)

// Read every receipt (the wallet can't be told from the feed: smart wallets trade through bundlers), keep this wallet's moves.
const moves: (Move & { hash: string; ts: number; shares: number })[] = []
const list = [...txs.values()]
for (let i = 0; i < list.length; i += 10) {
  await Promise.all(list.slice(i, i + 10).map(async (e) => {
    const receipt = await client.getTransactionReceipt({ hash: e.txnId })
    if (receipt.status !== 'success') return
    for (const m of movesFromLogs(receipt.logs, vaults, BANKR.usdc, INFRA)) {
      if (m.wallet !== wallet) continue
      const c = classify(m)
      let usd = c.usdFromUsdc
      if (usd === null) {
        const r = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [m.vault as Address], blockNumber: receipt.blockNumber })
        usd = (Number(m.sharesRaw < 0n ? -m.sharesRaw : m.sharesRaw) / 1e18) * (Number(r[2]) / 1e18)
      }
      moves.push({
        vault: m.vault, block: Number(receipt.blockNumber), txIndex: receipt.transactionIndex, sharesRaw: m.sharesRaw, usd,
        kind: c.kind, estimated: c.usdFromUsdc === null, hash: e.txnId, ts: e.block.blockTimestamp, shares: Number(m.sharesRaw) / 1e18,
      })
    }
  }))
}

moves.sort((a, b) => a.block - b.block || a.txIndex - b.txIndex)
console.log(`\nWallet ${wallet}: ${moves.length} trade(s) found`)
for (const m of moves) {
  const sym = meta.get(m.vault)?.symbol ?? m.vault
  console.log(`  ${new Date(m.ts * 1000).toISOString().slice(0, 16)}Z  ${m.kind.padEnd(4)} ${m.shares >= 0 ? '+' : ''}${m.shares.toFixed(6)} ${sym}  $${m.usd.toFixed(2)}${m.estimated ? ' (at NAV)' : ''}  ${m.hash}`)
}

// Every stock index the wallet holds now, even with no trade found (then its history is incomplete).
const held = await Promise.all(listed.map(async (i) => ({
  vault: i.address.toLowerCase(),
  balance: await client.readContract({ address: i.address, abi: erc20Abi, functionName: 'balanceOf', args: [wallet] }),
})))
const ledger = new Map(positions(moves).map((p) => [p.vault, p]))
const vaultsToShow = new Set([...ledger.keys(), ...held.filter((h) => h.balance > 0n).map((h) => h.vault)])

let totCost = 0, totValue = 0, valueComplete = 0, totReal = 0, incomplete = 0
console.log('\nIndex      Held           NAV/token   Value      Cost       Unrealised            Realised   Check')
for (const v of vaultsToShow) {
  const p = ledger.get(v)
  const bal = held.find((h) => h.vault === v)?.balance ?? 0n
  const r = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [v as Address] })
  const nav = Number(r[2]) / 1e18
  const sym = (meta.get(v)?.symbol ?? v).padEnd(10)
  const complete = !!p && p.sharesRaw === bal && !p.incomplete
  const u = unrealised(p ?? { costUsd: 0 }, bal, nav)
  totValue += u.valueUsd
  if (p) totReal += p.realisedUsd
  if (complete) { totCost += p.costUsd; valueComplete += u.valueUsd }
  else incomplete++
  const pnl = complete ? `${u.pnlUsd >= 0 ? '+' : '−'}$${Math.abs(u.pnlUsd).toFixed(2)} (${u.pnlPct === null ? '—' : `${u.pnlPct >= 0 ? '+' : ''}${u.pnlPct.toFixed(2)}%`})` : '—'
  console.log(`${sym} ${formatUnits(bal, 18).slice(0, 12).padEnd(14)} $${nav.toFixed(4).padEnd(9)} $${u.valueUsd.toFixed(2).padEnd(9)} ${complete ? `$${p.costUsd.toFixed(2)}` : '—'.padEnd(1)}`.padEnd(70) +
    ` ${pnl.padEnd(21)} ${p ? `${p.realisedUsd < 0 ? '−' : ''}$${Math.abs(p.realisedUsd).toFixed(2)}` : '$0.00'}    ${complete ? 'matches balanceOf' : `history incomplete (ledger ${p ? formatUnits(p.sharesRaw, 18).slice(0, 10) : 0} vs onchain ${formatUnits(bal, 18).slice(0, 10)})`}`)
}
const totUnreal = valueComplete - totCost
console.log(`\nTotal value $${totValue.toFixed(2)} · unrealised ${incomplete ? '(complete positions only) ' : ''}${totUnreal >= 0 ? '+' : '−'}$${Math.abs(totUnreal).toFixed(2)} on cost $${totCost.toFixed(2)} · realised ${totReal >= 0 ? '+' : '−'}$${Math.abs(totReal).toFixed(2)}`)
