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
      <div className="eyebrow">04 / portfolio</div>
      <h2 className="title">Portfolio</h2>
      <div className="empty">Connect a wallet to see your index tokens and USDC on Base.</div>
    </>
  )
  const invested = positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0)
  const cash = usdc.data === undefined ? 0 : Number(usdc.data) / 1e6
  return (
    <>
      <div className="eyebrow">04 / portfolio — on Base</div>
      <h2 className="title" style={{ marginBottom: 28 }}>Portfolio</h2>
      <div className="navbig">
        <div className="stat wide">Total<b><Num big value={usdN(invested + cash)} /></b></div>
        <div className="stat">Index tokens, at NAV<b>{usdN(invested)}</b></div>
        <div className="stat">USDC on Base<b>{units(usdc.data, 6)}</b></div>
      </div>
      <div className="eyebrow sect">A / holdings</div>
      <div className="scroll-x">
        <table className="board">
          <thead><tr><th className="no hide-sm">No.</th><th>Index</th><th className="r">Held</th><th className="r hide-sm">NAV per token</th><th className="r">Value</th><th className="hide-sm"></th></tr></thead>
          <tbody>
            {isLoading && <tr><td colSpan={6}><span className="skel" style={{ width: '100%' }} /></td></tr>}
            {!isLoading && positions.length === 0 && (
              <tr><td colSpan={6} className="muted">No index tokens yet. <Link to="/">Browse indexes →</Link></td></tr>
            )}
            {positions.map((p) => (
              <tr key={p.index.address}>
                <td className="no hide-sm"></td>
                <td><Link to={`/index/${p.index.address}`} className="idx-sym">{p.index.symbol}</Link> <span className="name">{p.index.name !== p.index.symbol ? p.index.name : ''}</span></td>
                <td className="r mono">{units(p.shares, 18)}</td>
                <td className="r mono hide-sm">{usdN(p.navPerShare)}</td>
                <td className="r mono"><b>{usdN(p.valueUsd)}</b></td>
                <td className="r hide-sm"><Link to={`/index/${p.index.address}`} className="btn">Open →</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="note">Values are index tokens at NAV (onchain, from Bankr's IndexLens). Selling pays the index fee and pool costs; redeeming for the basket is free.</div>
    </>
  )
}
