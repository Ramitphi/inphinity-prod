import { Link } from '../lib/router'
import { units, usdN } from '../lib/format'
import { useIndexes, usePositions, useUsdcBalance } from '../hooks/bankr'
import { Num } from '../components/ui'

export function Portfolio() {
  const { data: indexes } = useIndexes()
  const { positions, isLoading, connected } = usePositions(indexes)
  const usdc = useUsdcBalance()
  if (!connected) return (
    <>
      <h2 className="title">Portfolio</h2>
      <div className="empty">Connect a wallet to see your index tokens and USDC on Base.</div>
    </>
  )
  const invested = positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0)
  const cash = usdc.data === undefined ? 0 : Number(usdc.data) / 1e6
  return (
    <>
      <h2 className="title">Portfolio</h2>
      <div className="navbig">
        <div className="stat">Total<b><Num big value={usdN(invested + cash)} /></b></div>
        <div className="stat">In indexes<b>{usdN(invested)}</b></div>
        <div className="stat">USDC<b>{units(usdc.data, 6)}</b></div>
      </div>
      <table className="board">
        <thead><tr><th>Index</th><th className="r">Held</th><th className="r hide-sm">NAV per token</th><th className="r">Value</th></tr></thead>
        <tbody>
          {isLoading && <tr><td colSpan={4}><span className="skel" style={{ width: '100%' }} /></td></tr>}
          {!isLoading && positions.length === 0 && (
            <tr><td colSpan={4} className="muted">No index tokens yet. <Link to="/">Browse indexes →</Link></td></tr>
          )}
          {positions.map((p) => (
            <tr key={p.index.address}>
              <td><Link to={`/index/${p.index.address}`} style={{ fontWeight: 700 }}>{p.index.symbol}</Link> <span className="name">{p.index.name !== p.index.symbol ? p.index.name : ''}</span></td>
              <td className="r mono">{units(p.shares, 18)}</td>
              <td className="r mono hide-sm">{usdN(p.navPerShare)}</td>
              <td className="r mono">{usdN(p.valueUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="note">Values are index tokens at NAV (onchain, from Bankr's IndexLens). Selling pays the index fee and pool costs; redeeming for the basket is free.</div>
    </>
  )
}
