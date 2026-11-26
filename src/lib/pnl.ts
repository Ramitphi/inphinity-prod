/**
 * Joins the wallet's live positions (balance × onchain NAV) with its cost basis from /api/pnl (the average-cost ledger
 * in server/ledger.ts). A position counts only when the ledger adds up to the onchain balance; otherwise a move is
 * missing (a redeem or a transfer the trade feed doesn't list) and its cost can't be trusted.
 */
export type LedgerPosition = { vault: string; sharesRaw: string; costUsd: number; realisedUsd: number; estimated: boolean; incomplete: boolean }

export function withPnl<P extends { index: { address: string }; shares: bigint; valueUsd?: number }>(positions: P[], ledger: LedgerPosition[]) {
  const byVault = new Map(ledger.map((l) => [l.vault.toLowerCase(), l]))
  const rows = positions.map((p) => {
    const l = byVault.get(p.index.address.toLowerCase())
    const complete = !!l && BigInt(l.sharesRaw) === p.shares && !l.incomplete
    const pnlUsd = complete && p.valueUsd !== undefined ? p.valueUsd - l.costUsd : undefined
    return {
      ...p, complete, costUsd: l?.costUsd ?? 0, estimated: !!l?.estimated, pnlUsd,
      pnlPct: pnlUsd !== undefined && l!.costUsd > 0 ? (pnlUsd / l!.costUsd) * 100 : null,
    }
  })
  const counted = rows.filter((r) => r.pnlUsd !== undefined)
  return {
    rows,
    unrealisedUsd: counted.reduce((s, r) => s + r.pnlUsd!, 0),
    costUsd: counted.reduce((s, r) => s + r.costUsd, 0),
    realisedUsd: ledger.reduce((s, l) => s + l.realisedUsd, 0),
    estimated: rows.some((r) => r.estimated) || ledger.some((l) => l.estimated && l.realisedUsd !== 0),
    incomplete: rows.filter((r) => !r.complete).length,
  }
}
