import { Link } from '../lib/router'
import { units, usdN } from '../lib/format'
import { portfolioTotals, type ResolvedNav } from '../lib/portfolio'
import { useIndexList, usePositions, useUsdcBalance } from '../hooks/bankr'
import { ConnectButton, Num } from '../components/ui'
import { RecurringPlans } from '../components/Recurring'

/** A value, or why there isn't one. Never "$0.00" for a non-zero holding. */
function Value({ usd, nav, pending }: { usd: number | undefined; nav: ResolvedNav; pending: boolean }) {
  if (usd === undefined) return <span className="muted" data-testid="value-updating">{pending ? '…' : 'updating'}</span>
  return (
    <>
      {usdN(usd)}
      {nav.status === 'last-known' && <div className="eyebrow" data-testid="value-last-known" title="Some basket prices are being refreshed, so this uses the last known NAV">last known</div>}
    </>
  )
}

export function Portfolio() {
  const { list, fallback, isLoading: listLoading } = useIndexList()
  const { positions, isLoading, navsPending, balancesError, connected } = usePositions(list)
  const usdc = useUsdcBalance()
  if (!connected) return (
    <>
      <div className="page-top"><h2 className="title">Portfolio</h2></div>
      <div className="empty cta" data-testid="portfolio-connect">
        <div>Connect a wallet to see your index tokens and USDC on Base.</div>
        <ConnectButton className="solid" />
      </div>
    </>
  )
  const { investedUsd, lastKnown, updating, estimated } = portfolioTotals(positions)
  const cash = usdc.data === undefined ? 0 : Number(usdc.data) / 1e6
  const loading = listLoading || isLoading
  return (
    <>
      <div className="page-top"><h2 className="title">Portfolio</h2><div className="sub">Your index tokens and USDC on Base.</div></div>
      {fallback && <div className="alert" data-testid="portfolio-fallback">Couldn't load indexes from Bankr; showing known ones. Balances are read onchain, and each holding links to an onchain Redeem.</div>}
      <div className="navbig">
        <div className="stat wide">Total<b><Num big value={usdN(investedUsd + cash)} /></b></div>
        <div className="stat">Index tokens, at NAV<b>{usdN(investedUsd)}{updating > 0 ? '+' : ''}</b></div>
        <div className="stat">USDC on Base<b>{units(usdc.data, 6)}</b></div>
      </div>
      {estimated && !navsPending && (
        <div className="note" data-testid="portfolio-estimate">
          {lastKnown > 0 && <>{lastKnown === 1 ? 'One value uses' : `${lastKnown} values use`} the last known NAV while basket prices refresh. </>}
          {updating > 0 && <>{updating === 1 ? 'One holding is' : `${updating} holdings are`} still updating and not counted in the total.</>}
        </div>
      )}
      <div className="eyebrow sect">A / holdings</div>
      <div className="scroll-x">
        <table className="board">
          <thead><tr><th className="no hide-sm">No.</th><th>Index</th><th className="r">Held</th><th className="r hide-sm">NAV per token</th><th className="r">Value</th><th className="hide-sm"></th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={6}><span className="skel" style={{ width: '100%' }} /></td></tr>}
            {!loading && balancesError && positions.length === 0 && (
              <tr><td colSpan={6} className="muted">Couldn't read balances from Base right now. Try again shortly.</td></tr>
            )}
            {!loading && !balancesError && positions.length === 0 && (
              <tr><td colSpan={6} className="muted" data-testid="portfolio-empty">
                {fallback
                  ? <>No index tokens found among the known indexes. Others may be missing until Bankr's list loads.</>
                  : <>No index tokens yet. <Link to="/">Browse indexes →</Link></>}
              </td></tr>
            )}
            {positions.map((p) => (
              <tr key={p.index.address} data-testid={`position-${p.index.symbol}`}>
                <td className="no hide-sm"></td>
                <td><Link to={`/index/${p.index.address}`} className="idx-sym">{p.index.symbol}</Link> <span className="name">{p.index.name !== p.index.symbol ? p.index.name : ''}</span></td>
                <td className="r mono">{units(p.shares, 18)}</td>
                <td className="r mono hide-sm">{p.navPerShare === undefined ? '—' : usdN(p.navPerShare)}</td>
                <td className="r mono"><Value usd={p.valueUsd} nav={p.nav} pending={navsPending} /></td>
                <td className="r hide-sm"><Link to={`/index/${p.index.address}`} className="btn">Open →</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <RecurringPlans symbolOf={(a) => list.find((i) => i.address.toLowerCase() === a.toLowerCase())?.symbol ?? `${a.slice(0, 8)}…`} />
      <div className="note">Values are index tokens at NAV (onchain, from Bankr's IndexLens; while basket prices refresh, the last known NAV). Selling pays the index fee and pool costs; redeeming for the basket is free.</div>
    </>
  )
}
