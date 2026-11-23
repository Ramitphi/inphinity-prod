import { Link } from '../lib/router'
import { units, usdN } from '../lib/format'
import { knownIndexes, useIndexes, usePositions, useUsdcBalance } from '../hooks/bankr'
import { Num } from '../components/ui'

export function Portfolio() {
  const { data: indexes, error, isLoading: listLoading } = useIndexes()
  // When Bankr's API fails, fall back to the built-in list plus the last successful API list cached in this browser.
  const apiDown = !!error && !indexes
  const list = indexes ?? (apiDown ? knownIndexes() : undefined)
  const { positions, isLoading, connected } = usePositions(list)
  const usdc = useUsdcBalance()
  if (!connected) return (
    <>
      <h2 className="title">Portfolio</h2>
      <div className="empty">Connect a wallet to see your index tokens and USDC on Base.</div>
    </>
  )
  const invested = positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0)
  const updating = positions.some((p) => p.updating)
  const cash = usdc.data === undefined ? 0 : Number(usdc.data) / 1e6
  const loading = isLoading || (listLoading && !list)
  return (
    <>
      <h2 className="title">Portfolio</h2>
      {apiDown && (
        <div className="alert" data-testid="portfolio-api-down">
          Couldn't load indexes from Bankr; showing known ones. Balances and values are read onchain, and each holding links to an onchain Redeem.
        </div>
      )}
      <div className="navbig">
        <div className="stat">Total<b><Num big value={usdN(invested + cash)} /></b></div>
        <div className="stat">In indexes<b>{usdN(invested)}{updating ? '+' : ''}</b></div>
        <div className="stat">USDC<b>{units(usdc.data, 6)}</b></div>
      </div>
      <table className="board">
        <thead><tr><th>Index</th><th className="r">Held</th><th className="r hide-sm">NAV per token</th><th className="r">Value</th></tr></thead>
        <tbody>
          {loading && <tr><td colSpan={4}><span className="skel" style={{ width: '100%' }} /></td></tr>}
          {!loading && positions.length === 0 && (
            <tr><td colSpan={4} className="muted">
              {apiDown ? 'None of the known indexes are in this wallet.' : <>No index tokens yet. <Link to="/">Browse indexes →</Link></>}
            </td></tr>
          )}
          {positions.map((p) => (
            <tr key={p.index.address} data-testid={`position-${p.index.symbol}`}>
              <td><Link to={`/index/${p.index.address}`} style={{ fontWeight: 700 }}>{p.index.symbol}</Link> <span className="name">{p.index.name !== p.index.symbol ? p.index.name : ''}</span></td>
              <td className="r mono">{units(p.shares, 18)}</td>
              <td className="r mono hide-sm">{p.updating ? <span className="muted">updating</span> : usdN(p.navPerShare)}</td>
              <td className="r mono">{p.updating ? <span className="muted" title="Some basket prices are not fresh, so the onchain NAV is incomplete">updating</span> : usdN(p.valueUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {updating && (
        <div className="note" data-testid="nav-updating">
          Some basket prices are not fresh, so the onchain NAV of the indexes marked "updating" is incomplete. They are left
          out of the totals until prices update; your tokens are unaffected.
        </div>
      )}
      <div className="note">Values are index tokens at NAV (onchain, from Bankr's IndexLens). Selling pays the index fee and pool costs; redeeming for the basket is free.</div>
    </>
  )
}
