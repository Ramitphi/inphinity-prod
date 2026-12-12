import { Link } from '../lib/router'
import { units, usdN } from '../lib/format'
import { portfolioTotals, type ResolvedNav } from '../lib/portfolio'
import { useAccount } from 'wagmi'
import { useIndexList, useIndexWeights, usePositions, useUsdcBalance } from '../hooks/bankr'
import type { IndexSummary } from '../lib/bankr'
import { usePnl } from '../hooks/pnl'
import { CreatorFeesCard } from '../components/CreatorFees'
import { withPnl } from '../lib/pnl'
import { BasketBar, ConnectButton, Num, tone } from '../components/ui'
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

/** Signed dollars as a chip (a gain green with ▲, a loss red with ▼, nothing either way plain), with the percentage of cost. */
function Pnl({ usd, pct }: { usd: number | undefined; pct?: number | null }) {
  if (usd === undefined || !Number.isFinite(usd)) return <span className="muted">—</span>
  if (Math.abs(usd) < 0.005) return <span className="chg zero">$0.00{pct !== undefined && pct !== null && <> (0.00%)</>}</span>
  const up = usd > 0
  return (
    <span className={`chg ${up ? 'up' : 'down'}`}>
      {up ? '▲ +' : '▼ −'}{usdN(Math.abs(usd))}
      {pct !== undefined && pct !== null && <> ({up ? '+' : '−'}{Math.abs(pct).toFixed(2)}%)</>}
    </span>
  )
}

export function Portfolio() {
  const { address } = useAccount()
  const pnl = usePnl(address)
  const { list, fallback, isLoading: listLoading } = useIndexList()
  const { positions, isLoading, navsPending, balancesError, connected } = usePositions(list)
  const usdc = useUsdcBalance()
  const weights = useIndexWeights(positions.map((p) => p.index))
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
  // Indexes this wallet created (Bankr's list carries the creator), for the creator-fees card.
  const me = address?.toLowerCase()
  const created = (list as (typeof list[number] & Partial<IndexSummary>)[]).filter((i) => !!me && i.creator?.toLowerCase() === me)
  const cash = usdc.data === undefined ? undefined : Number(usdc.data) / 1e6
  const loading = listLoading || isLoading
  // P&L only when /api/pnl answers (it needs the Postgres indexer); otherwise the page shows values alone.
  const haveApi = !!pnl.data
  const t = withPnl(positions, pnl.data?.positions ?? [], pnl.data?.caughtUp !== false)
  // Largest holding first, in the bar and in the cards.
  const rows = [...t.rows].sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
  const split = rows.filter((p) => (p.valueUsd ?? 0) > 0)
  const share = (usd: number | undefined) => (investedUsd > 0 && usd !== undefined ? `${((usd / investedUsd) * 100).toFixed(usd / investedUsd >= 0.1 ? 0 : 1)}%` : '—')
  const why = t.syncing ? 'Reading your trades on Base; this takes about a minute the first time.' : 'Part of this position’s history is missing (a redeem or a transfer the trade feed doesn’t list, or a trade from the last minute not read yet), so its cost is unknown.'
  return (
    <>
      <div className="page-top"><h2 className="title">Portfolio</h2></div>
      {fallback && <div className="alert" data-testid="portfolio-fallback">Couldn't load indexes from Bankr; showing known ones. Balances are read onchain, and each holding links to an onchain Redeem.</div>}

      <div className="pf-top">
        <section className="pf-total">
          <div className="pf-k">Your index tokens</div>
          <Num value={`${usdN(investedUsd)}${updating > 0 ? '+' : ''}`} className="pf-big" />
          {haveApi && (
            <dl className="pf-pnl">
              <div data-testid="pnl-unrealised"><dt>Unrealised</dt><dd>{t.syncing ? <span className="muted">syncing…</span> : <Pnl usd={t.unrealisedUsd} pct={t.costUsd > 0 ? (t.unrealisedUsd / t.costUsd) * 100 : null} />}</dd></div>
              <div data-testid="pnl-realised"><dt>Realised</dt><dd>{t.syncing ? <span className="muted">syncing…</span> : <Pnl usd={t.realisedUsd} />}</dd></div>
            </dl>
          )}
          {estimated && !navsPending && (
            <div className="pf-est" data-testid="portfolio-estimate">
              {lastKnown > 0 && <>{lastKnown === 1 ? 'One value uses' : `${lastKnown} values use`} the last known NAV. </>}
              {updating > 0 && <>{updating === 1 ? 'One holding is' : `${updating} holdings are`} still updating and not counted.</>}
            </div>
          )}
        </section>
        <section className="pf-where">
          {split.length > 0 && (
            <>
              <div className="pf-k">Where it sits</div>
              <div className="bbar" role="img" aria-label={`Your index tokens by value: ${split.map((p) => `${p.index.symbol} ${share(p.valueUsd)}`).join(', ')}`} data-testid="portfolio-split">
                {split.map((p, i) => <span key={p.index.address} style={{ flexGrow: p.valueUsd, background: tone(i, split.length) }}>{(p.valueUsd ?? 0) / investedUsd >= 0.14 && <><b>{p.index.symbol}</b><i>{share(p.valueUsd)}</i></>}</span>)}
              </div>
              <ul className="pf-legend">
                {split.map((p, i) => <li key={p.index.address}><span><i style={{ background: tone(i, split.length) }} />{p.index.symbol}</span><b>{share(p.valueUsd)}</b></li>)}
              </ul>
            </>
          )}
          <div className="pf-cash">
            <div><Num value={cash === undefined ? '—' : usdN(cash)} className="pf-cash-n" /><div className="pf-k">USDC ready to invest</div></div>
            <Link to="/indexes" className="btn signal" data-testid="portfolio-buy">Buy an index</Link>
          </div>
        </section>
      </div>

      <div className="cards pf-cards">
        {loading && <article className="icard"><span className="skel" style={{ width: '40%', height: 22 }} /><span className="skel" style={{ width: '60%', height: 40 }} /><span className="skel" style={{ width: '100%', height: 40 }} /></article>}
        {!loading && balancesError && positions.length === 0 && (
          <article className="icard build"><div className="icard-sub">Couldn't read balances from Base right now. Try again shortly.</div></article>
        )}
        {!loading && !balancesError && positions.length === 0 && (
          <article className="icard build" data-testid="portfolio-empty">
            <div>
              <div className="icard-build-title">No index tokens yet</div>
              <div className="icard-sub">{fallback ? <>None found among the known indexes. Others may be missing until Bankr's list loads.</> : <>Buy one, or build your own.</>}</div>
            </div>
            <div className="icard-foot start"><Link to="/indexes" className="btn solid">Browse indexes</Link><Link to="/create" className="btn">Build your own</Link></div>
          </article>
        )}
        {rows.map((p) => {
          const info = p.index as typeof p.index & Partial<IndexSummary>
          const mine = !!address && !!info.creator && info.creator.toLowerCase() === address.toLowerCase()
          const parts = weights.get(p.index.address.toLowerCase())
          const preview = info.componentsPreview?.map((c) => c.symbol) ?? []
          return (
            <article key={p.index.address} className="icard" data-testid={`position-${p.index.symbol}`}>
              <div className="icard-head">
                <Link to={`/index/${p.index.address}`} className="icard-id">
                  <span className="idx-sym">{p.index.symbol}</span>
                  <span className="icard-sub">{p.index.name !== p.index.symbol ? `${p.index.name} · ` : ''}{units(p.shares, 18)} tokens</span>
                </Link>
                {mine && <span className="tag ink" data-testid="position-yours" title="You created this index">Yours</span>}
              </div>
              <div className="icard-fig">
                <div>
                  <span className="num icard-nav"><Value usd={p.valueUsd} nav={p.nav} pending={navsPending} /></span>
                  <div className="icard-sub">{p.navPerShare === undefined ? 'price updating' : <>at {usdN(p.navPerShare)} a token</>}</div>
                </div>
                {haveApi && (
                  <dl className="icard-meta">
                    <div><dt>P&amp;L</dt><dd data-testid="pnl-cell" title={p.complete ? undefined : why}>{p.complete ? <Pnl usd={p.pnlUsd} pct={p.pnlPct} /> : <span className="muted">{t.syncing ? 'syncing…' : 'history incomplete'}</span>}</dd></div>
                    <div><dt>Cost</dt><dd data-testid="pnl-cost" title={p.sentOut ? 'Some of these tokens left this wallet without a trade (sent or redeemed); the rest keep their average cost.' : undefined}>{p.complete ? <>{usdN(p.costUsd)}{p.estimated ? '*' : ''}</> : '—'}</dd></div>
                  </dl>
                )}
              </div>
              {(parts || preview.length > 0) && <BasketBar parts={parts} tickers={preview} more={Math.max(0, (info.componentCount ?? 0) - preview.length)} />}
              <div className="pf-acts">
                <Link to={`/index/${p.index.address}`} className="btn solid" data-testid={`buy-${p.index.symbol}`}>Buy</Link>
                <Link to={`/index/${p.index.address}?side=sell`} className="btn" data-testid={`sell-${p.index.symbol}`}>Sell</Link>
                <Link to={`/index/${p.index.address}?side=redeem`} className="btn" data-testid={`redeem-${p.index.symbol}`}>Redeem</Link>
              </div>
            </article>
          )
        })}
        {!loading && <CreatorFeesCard created={created} onClaimed={() => void usdc.refetch()} />}
      </div>
      <RecurringPlans symbolOf={(a) => list.find((i) => i.address.toLowerCase() === a.toLowerCase())?.symbol ?? `${a.slice(0, 8)}…`} />
      <div className="note">
        Values are index tokens at NAV (onchain, from Bankr's IndexLens; while basket prices refresh, the last known NAV). Selling pays the index fee and pool costs; redeeming for the basket is free.
        {haveApi && (
          <>
            {' '}P&amp;L uses your average cost, read from your trades on Base: the USDC you paid or received{t.estimated ? '; * marks moves not paid in USDC, valued at NAV at the time' : ''}.
            {' '}A new position starts slightly negative: a buy pays the index fee and pool costs above NAV. Before exit costs; not tax advice.
            {t.incomplete > 0 && ' A position whose history is incomplete shows no P&L.'}
            {t.syncing && ' Your trade history is still being read from Base; P&L appears when it is complete.'}
          </>
        )}
      </div>
    </>
  )
}
