/**
 * Runs the P&L indexer against a Postgres database and checks it against the chain. Read-only onchain; writes only
 * to the database you point it at.
 *   DATABASE_URL=postgres://… bun scripts/pnl-sync.ts [wallet]
 * Syncs Bankr's swap feed into the database (server/sync.ts), then, for every wallet that holds or held a stock
 * index, compares the shares its moves add up to with `balanceOf` onchain, and prints the P&L. With a wallet
 * argument, prints only that wallet.
 */
import { formatUnits, type Address } from 'viem'
import { BANKR, bankrApi, lensAbi, vaultAbi } from '../src/lib/bankr'
import { db } from '../server/db'
import { unrealised } from '../server/ledger'
import { stats, walletPnl } from '../server/queries'
import { rpcClient, sync } from '../server/sync'

const sql = db()
const client = rpcClient()

let r = await sync(sql, { maxTxs: 1000, deadline: Date.now() + 10 * 60_000 })
console.log(`sync: blocks ${r.fromBlock}–${r.toBlock}, ${r.vaults} stock indexes, ${r.newTxs} new transactions, ${r.pending} pending`)
r = await sync(sql)
console.log(`re-run: ${r.newTxs} new transactions (expect 0 unless a trade just landed)`)

const only = process.argv[2]?.toLowerCase()
const wallets = only ? [only] : (await sql<{ wallet: string }[]>`select distinct wallet from idx_moves order by wallet`).map((x) => x.wallet)
const navs = new Map<string, number>()
for (const i of await bankrApi.listIndexes({ kind: 'stocks' })) {
  const n = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [i.address] })
  navs.set(i.address.toLowerCase(), Number(n[2]) / 1e18)
}

let ok = 0, mismatched = 0
console.log('\nwallet       index    ledger shares     onchain shares    cost $   value $    unreal $  realised $  flags')
for (const w of wallets) {
  const { positions } = await walletPnl(sql, w)
  for (const p of positions) {
    const onchain = await client.readContract({ address: p.vault as Address, abi: vaultAbi, functionName: 'balanceOf', args: [w as Address] })
    const match = onchain === BigInt(p.sharesRaw)
    if (match) ok++
    else mismatched++
    const u = unrealised(p, onchain, navs.get(p.vault) ?? 0)
    const flags = [match ? 'ok' : 'MISMATCH', p.estimated && 'estimated', p.incomplete && 'incomplete'].filter(Boolean).join(',')
    console.log(`${w.slice(0, 10)}…  ${p.symbol.padEnd(8)} ${formatUnits(BigInt(p.sharesRaw), 18).slice(0, 16).padStart(16)}  ${formatUnits(onchain, 18).slice(0, 16).padStart(16)}  ${p.costUsd.toFixed(2).padStart(8)}  ${u.valueUsd.toFixed(2).padStart(8)}  ${u.pnlUsd.toFixed(2).padStart(9)}  ${p.realisedUsd.toFixed(2).padStart(9)}  ${flags}`)
  }
}
console.log(`\npositions matching balanceOf: ${ok}; mismatched: ${mismatched}`)
console.log('\nstats:', JSON.stringify(await stats(sql), null, 1))
await sql.end()
