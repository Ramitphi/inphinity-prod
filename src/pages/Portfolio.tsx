import { useAccount } from 'wagmi'
import { Link } from '../lib/router'
import { units, usdN } from '../lib/format'
import { useIndexes, usePositions, useUsdcBalance } from '../hooks/bankr'
import { usePnl } from '../hooks/pnl'
import { Num } from '../components/ui'

/** Signed dollars, green or red, with the percentage when there is a cost to compare with. */
function Pnl({ usd, pct }: { usd: number | undefined; pct?: number | null }) {
  if (usd === undefined || !Number.isFinite(usd)) return <span className="muted">—</span>
  const up = usd > -0.005
  return (
    <span className={`chg ${up ? 'up' : 'down'}`}>
      {up ? '+' : '−'}{usdN(Math.abs(usd))}
      {pct !== undefined && pct !== null && <> ({up ? '+' : '−'}{Math.abs(pct).toFixed(2)}%)</>}
    </span>
  )
}

export function Portfolio() {
  const { address } = useAccount()
  const { data: indexes } = useIndexes()
  const { positions, isLoading, connected } = usePositions(indexes)
  const usdc = useUsdcBalance()
  const pnl = usePnl(address)
  if (!connected) return (
    <>
      <h2 className="title">Portfolio</h2>
      <div className="empty">Connect a wallet to see your index tokens and USDC on Base.</div>
    </>
  )
  const invested = positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0)
  const cash = usdc.data === undefined ? 0 : Number(usdc.data) / 1e6
  const ledger = new Map((pnl.data?.positions ?? []).map((p) => [p.vault, p]))
  const rows = positions.map((p) => {
    const l = ledger.get(p.index.address.toLowerCase())
    // The ledger must add up to the onchain balance; if not, a move is missing (e.g. a redeem or a transfer the
    // swap feed doesn't list) and the cost basis can't be trusted.
    const complete = !!l && BigInt(l.sharesRaw) === p.shares && !l.incomplete
    const pnlUsd = complete && p.valueUsd !== undefined ? p.valueUsd - l.costUsd : undefined
    return { ...p, l, complete, pnlUsd, pnlPct: pnlUsd !== undefined && l!.costUsd > 0 ? (pnlUsd / l!.costUsd) * 100 : null }
  })
  const haveApi = !!pnl.data
  const allComplete = rows.every((r) => r.complete)
  const unrealised = rows.reduce((s, r) => s + (r.pnlUsd ?? 0), 0)
  const cost = rows.reduce((s, r) => s + (r.complete ? r.l!.costUsd : 0), 0)
  const realised = (pnl.data?.positions ?? []).reduce((s, p) => s + p.realisedUsd, 0)
  const estimated = rows.some((r) => r.l?.estimated) || (pnl.data?.positions ?? []).some((p) => p.estimated && p.realisedUsd !== 0)
  return (
    <>
      <h2 className="title">Portfolio</h2>
      <div className="navbig">
        <div className="stat">Total<b><Num big value={usdN(invested + cash)} /></b></div>
        <div className="stat">In indexes<b>{usdN(invested)}</b></div>
        <div className="stat">USDC<b>{units(usdc.data, 6)}</b></div>
        {haveApi && (
          <>
            <div className="stat" data-testid="pnl-unrealised">Unrealised P&amp;L<b><Pnl usd={rows.length ? unrealised : 0} pct={cost > 0 ? (unrealised / cost) * 100 : null} /></b></div>
            <div className="stat" data-testid="pnl-realised">Realised P&amp;L<b><Pnl usd={realised} /></b></div>
          </>
        )}
      </div>
      <table className="board">
        <thead>
          <tr>
            <th>Index</th><th className="r">Held</th><th className="r hide-sm">NAV per token</th><th className="r">Value</th>
            {haveApi && <><th className="r hide-sm">Cost</th><th className="r">P&amp;L</th></>}
          </tr>
        </thead>
        <tbody>
          {isLoading && <tr><td colSpan={haveApi ? 6 : 4}><span className="skel" style={{ width: '100%' }} /></td></tr>}
          {!isLoading && rows.length === 0 && (
            <tr><td colSpan={haveApi ? 6 : 4} className="muted">No index tokens yet. <Link to="/">Browse indexes →</Link></td></tr>
          )}
          {rows.map((p) => (
            <tr key={p.index.address} data-testid="pnl-row">
              <td><Link to={`/index/${p.index.address}`} style={{ fontWeight: 700 }}>{p.index.symbol}</Link> <span className="name">{p.index.name !== p.index.symbol ? p.index.name : ''}</span></td>
              <td className="r mono">{units(p.shares, 18)}</td>
              <td className="r mono hide-sm">{usdN(p.navPerShare)}</td>
              <td className="r mono">{usdN(p.valueUsd)}</td>
              {haveApi && (
                <>
                  <td className="r mono hide-sm">{p.complete ? <>{usdN(p.l!.costUsd)}{p.l!.estimated ? '*' : ''}</> : '—'}</td>
                  <td className="r mono" title={p.complete ? undefined : 'Part of this position’s history is missing (a redeem or transfer the trade feed doesn’t list), so its cost is unknown.'}>
                    {p.complete ? <Pnl usd={p.pnlUsd} pct={p.pnlPct} /> : <span className="muted">history incomplete</span>}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="note">
        Values are index tokens at NAV (onchain, from Bankr's IndexLens). Selling pays the index fee and pool costs; redeeming for the basket is free.
        {haveApi && (
          <>
            {' '}P&amp;L uses your average cost, from your trades on Base (the USDC you paid or received{estimated ? '; * marks moves not paid in USDC, valued at NAV at the time' : ''}).
            {' '}It is before exit costs, and not tax advice.{!allComplete && ' A position whose history is incomplete shows no P&L.'}
          </>
        )}
      </div>
    </>
  )
}
