/**
 * Profit and loss from a wallet's index-token moves, by average cost. Pure: no I/O, so it is unit-tested
 * (`bun test server`) and shared by the API and the scripts.
 *
 * A move is one wallet's net change in one index's shares in one transaction (see `receipt.ts`), with its USD value:
 * the USDC actually paid or received for a USDC-pool buy or sell, otherwise the shares at onchain NAV in that block
 * (`estimated`). Acquiring adds the value to the cost basis; disposing takes out the average cost of the shares sold
 * and books `value − cost` as realised. Unrealised P&L is computed by the caller from the live NAV:
 * `shares × navPerShare − costUsd`.
 */

/** buy/sell: a USDC-pool trade, valued at the USDC that moved. in/out: anything else, valued at NAV in that block. */
export type MoveKind = 'buy' | 'sell' | 'in' | 'out'

export type Move = {
  vault: string
  block: number
  txIndex: number
  sharesRaw: bigint // signed, 18 decimals
  usd: number // always ≥ 0: what was paid (acquire) or received (dispose)
  kind: MoveKind
  estimated: boolean
}

export type Position = {
  vault: string
  sharesRaw: bigint // what the moves add up to; compare with balanceOf onchain
  costUsd: number // cost basis of the shares still held
  realisedUsd: number
  paidUsd: number // everything put in
  receivedUsd: number // everything taken out
  moves: number
  estimated: boolean // some value came from NAV rather than USDC paid or received
  incomplete: boolean // shares left that were never seen arriving: history is missing a move
  firstBlock: number
  lastBlock: number
}

export function positions(moves: Move[]): Position[] {
  const sorted = [...moves].sort((a, b) => a.block - b.block || a.txIndex - b.txIndex)
  const byVault = new Map<string, Position>()
  for (const m of sorted) {
    const v = m.vault.toLowerCase()
    let p = byVault.get(v)
    if (!p) {
      p = { vault: v, sharesRaw: 0n, costUsd: 0, realisedUsd: 0, paidUsd: 0, receivedUsd: 0, moves: 0, estimated: false, incomplete: false, firstBlock: m.block, lastBlock: m.block }
      byVault.set(v, p)
    }
    p.moves++
    p.lastBlock = m.block
    p.estimated ||= m.estimated
    if (m.sharesRaw > 0n) {
      p.sharesRaw += m.sharesRaw
      p.costUsd += m.usd
      p.paidUsd += m.usd
    } else if (m.sharesRaw < 0n) {
      const out = -m.sharesRaw
      // Selling more than the moves say the wallet holds means an earlier arrival was missed.
      const held = p.sharesRaw > 0n ? p.sharesRaw : 0n
      if (out > held) p.incomplete = true
      const fraction = held === 0n ? 0 : Math.min(1, Number(out) / Number(held))
      const costOut = p.costUsd * fraction
      p.realisedUsd += m.usd - costOut
      p.costUsd -= costOut
      p.receivedUsd += m.usd
      p.sharesRaw -= out
      if (p.sharesRaw <= 0n) { p.sharesRaw = 0n; p.costUsd = 0 }
    }
  }
  return [...byVault.values()]
}

/** Unrealised P&L of a position at a live NAV per share, using the onchain balance when given. */
export function unrealised(p: Pick<Position, 'costUsd'>, sharesRaw: bigint, navPerShareUsd: number) {
  const value = (Number(sharesRaw) / 1e18) * navPerShareUsd
  const pnl = value - p.costUsd
  return { valueUsd: value, pnlUsd: pnl, pnlPct: p.costUsd > 0 ? (pnl / p.costUsd) * 100 : null }
}
