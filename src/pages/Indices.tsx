import { useState } from 'react'
import { type Address } from 'viem'
import { Link } from '../lib/router'
import { EXPLORER, bps, short, ticker, units, usdK, usdN } from '../lib/format'
import { useIndex, useIndexes, useIndexWeights, useShareBalance } from '../hooks/bankr'
import { BasketBar, Change, KV, Num } from '../components/ui'
import { TradeBox } from '../components/Trade'
import { RedeemBox, RedeemOnchain } from '../components/RedeemOnchain'
import { BankrApiError, isStockOnly, type IndexDetail } from '../lib/bankr'
import { MAG7 } from '../lib/mag7'

type Sort = 'held' | 'move' | 'new'
const SORTS: { id: Sort; label: string }[] = [
  { id: 'held', label: 'Most held' },
  { id: 'move', label: 'Biggest move' },
  { id: 'new', label: 'Newest' },
]
/** Mag 7 at equal weights as a Create link: basis points that sum to 10000 (1429 ×4, 1428 ×3). */
const MAG7_LINK = `/create?basket=${MAG7.map((s, i) => `${s.symbol}:${Math.floor(10000 / MAG7.length) + (i < 10000 % MAG7.length ? 1 : 0)}`).join(',')}`

export function Indices() {
  const { data, isLoading, error } = useIndexes()
  const [sort, setSort] = useState<Sort>('held')
  const shown = [...(data ?? [])].sort((a, b) =>
    sort === 'held' ? (b.navUsd ?? -1) - (a.navUsd ?? -1)
      : sort === 'move' ? Math.abs(b.change24hPct ?? 0) - Math.abs(a.change24hPct ?? 0)
        : Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const weights = useIndexWeights(shown)
  return (
    <>
      <div className="page-top">
        <h2 className="title">One token, a whole basket.</h2>
        <div className="sub">{data ? `${shown.length} ${shown.length === 1 ? 'index' : 'indexes'} of tokenized stocks, live on Base` : 'Indexes of tokenized stocks, live on Base'}</div>
        <div className="chips sort" role="group" aria-label="Sort indexes">
          {SORTS.map((s) => (
            <button key={s.id} type="button" className={`chip ${sort === s.id ? 'on' : ''}`} aria-pressed={sort === s.id} data-testid={`sort-${s.id}`} onClick={() => setSort(s.id)}>{s.label}</button>
          ))}
        </div>
      </div>
      {error && <div className="alert">Could not load indexes: {error.message}</div>}
      <div className="cards" data-testid="index-cards">
        {isLoading && [0, 1, 2].map((n) => (
          <div key={n} className="icard" aria-hidden="true">
            <span className="skel" style={{ width: '40%', height: 24 }} />
            <span className="skel" style={{ width: '60%', height: 40 }} />
            <span className="skel" style={{ width: '100%', height: 40 }} />
          </div>
        ))}
        {shown.map((i) => (
          <article key={i.address} className="icard" data-testid={`index-${i.symbol}`}>
            <div className="icard-head">
              <Link to={`/index/${i.address}`} className="icard-id">
                <span className="idx-sym">{i.symbol}</span>
                <span className="icard-sub">{i.name !== i.symbol ? `${i.name} · ` : ''}{i.componentCount} {i.componentCount === 1 ? 'stock' : 'stocks'}</span>
              </Link>
              <Change v={i.change24hPct ?? undefined} />
            </div>
            <div className="icard-fig">
              <div>
                <Num value={usdK(i.navUsd)} className="icard-nav" />
                <div className="icard-sub">held in the basket</div>
              </div>
              <dl className="icard-meta">
                <div><dt>24h volume</dt><dd>{usdK(i.vol24hUsd)}</dd></div>
                <div title="Largest trade the basket takes at 2% price impact"><dt>Strength</dt><dd>{usdK(i.strengthUsd)}</dd></div>
              </dl>
            </div>
            <BasketBar
              parts={weights.get(i.address.toLowerCase())}
              tickers={i.componentsPreview.map((c) => c.symbol)}
              more={Math.max(0, i.componentCount - i.componentsPreview.length)}
            />
            <div className="icard-foot">
              <Link to={`/index/${i.address}`}>What's inside →</Link>
              {i.tradingPaused
                ? <Link to={`/index/${i.address}`} className="btn">Paused · view</Link>
                : <Link to={`/index/${i.address}`} className="btn signal" data-testid={`buy-${i.symbol}`}>Buy</Link>}
            </div>
          </article>
        ))}
        {!isLoading && !error && (
          <article className="icard build" data-testid="build-card">
            <div>
              <div className="icard-build-title">{shown.length === 0 ? 'No stock indexes yet. Build the first one' : 'Build your own'}</div>
              <div className="icard-sub">Pick the stocks, set the weights, launch it as one token.</div>
            </div>
            <div className="bbar pending" aria-hidden="true"><span style={{ flexGrow: 3 }}>+</span><span style={{ flexGrow: 2 }}>+</span><span style={{ flexGrow: 2 }}>+</span><span>+</span></div>
            <div className="icard-foot start">
              <Link to={MAG7_LINK} className="btn solid" data-testid="build-mag7">Start with Mag 7</Link>
              <Link to="/create" className="btn" data-testid="build-blank">Start blank</Link>
            </div>
          </article>
        )}
      </div>
      <div className="note">
        Only indexes made entirely of tokenized stocks are listed; a listing is not a recommendation. They are created by
        their creators on Bankr's index-token contracts on Base. NAV is the
        basket at Chainlink or Bankr-signed prices. Every buy and sell pays the index's fee (0.25–1%) plus the basket's pool
        costs; redeeming for the basket is free. Each index can always be redeemed for the tokenized stocks it holds.
      </div>
    </>
  )
}

const MODE: Record<IndexDetail['rebalance']['mode'], string> = { off: 'Off (weights drift)', manual: 'Manual (creator proposes)', auto: 'Auto' }

/**
 * `/index/<address>`. Full page and TradeBox only for stock-only indexes whose API address matches the route; other
 * Bankr indexes are read-only with Redeem; when the API fails, an onchain Redeem view (which checks the address is a
 * Bankr vault and otherwise shows not-found).
 */
export function IndexPage({ address }: { address: string }) {
  const { data: d, isLoading, error } = useIndex(address)
  const shares = useShareBalance(address as Address)
  if (isLoading) return <div className="empty"><span className="skel" style={{ width: '60%' }} /></div>
  if (error || !d) {
    const notListed = error instanceof BankrApiError && error.status === 404
    return (
      <RedeemOnchain
        address={address as Address}
        notice={notListed ? (
          <div className="info" data-testid="api-not-listed">Bankr's API does not list this index, so Inphinity shows only Redeem, read directly from the contract on Base.</div>
        ) : (
          <div className="alert" data-testid="api-down">
            Bankr's API is unavailable right now{error ? ` (${error.message})` : ''}, so prices, the basket table and trading are off.
            Redeem still works directly against the index contract on Base.
          </div>
        )}
      />
    )
  }
  if (d.address.toLowerCase() !== address.toLowerCase()) {
    return (
      <RedeemOnchain
        address={address as Address}
        notice={<div className="alert" data-testid="api-mismatch">Bankr's API returned data for a different address, so trading is off. Redeem works directly against the contract at this address.</div>}
      />
    )
  }
  const tradable = isStockOnly(d, address)
  const mode = d.rebalance.mode === 'auto' ? `Auto (${d.rebalance.rule === 'drift' ? `on ${bps(d.rebalance.driftBps)} drift` : 'monthly'})` : MODE[d.rebalance.mode]
  const active = d.components.filter((c) => c.lifecycle === 'active')
  const position = shares.data !== undefined && d.navPerShareUsd !== null ? (Number(shares.data) / 1e18) * d.navPerShareUsd : undefined
  return (
    <div className="panes">
      <div className="pane">
      <div className="eyebrow"><Link to="/">Indexes</Link> / {d.symbol}</div>
      <div className="hero">
        <div>
          <h2 className="title">{d.name} {d.name !== d.symbol && <span className="tag ink" style={{ verticalAlign: 'middle', letterSpacing: '.04em' }}>{d.symbol}</span>}</h2>
          <div className="eyebrow">{active.length} tokenized stocks · rebalancing: {mode}</div>
        </div>
        <div className="hero-fig">
          <div className="eyebrow">NAV per token</div>
          <Num big value={usdN(d.navPerShareUsd)} />
          <Change v={d.change24hPct ?? undefined} />
        </div>
      </div>
      {d.description && (
        <div className="sub" style={{ whiteSpace: 'pre-line' }} data-testid="creator-description">
          <span className="eyebrow" style={{ display: 'block', marginBottom: 4 }}>From the index's creator, not Inphinity</span>
          {d.description}
        </div>
      )}
      <div className="navbig">
        <div className="stat">Total NAV<b>{usdK(d.navUsd)}</b></div>
        <div className="stat">Volume 24h<b>{usdK(d.vol24hUsd)}</b></div>
        <div className="stat">Index fee<b>{bps(d.feeBps)}</b></div>
        <div className="stat" title="Largest trade the basket takes at 2% price impact">Strength<b>{usdK(d.strengthUsd)}</b></div>
      </div>
      {tradable && d.status.buysBlocked && <div className="alert">Buys are paused: {d.status.buysBlocked}. Redeeming still works.</div>}
      {tradable && d.status.sellsBlocked && <div className="alert">Sells are paused: {d.status.sellsBlocked}. Redeeming still works.</div>}
      {/* One message when prices are stale: Bankr's contracts refuse buys and sells (PriceStale), so the "trades still fill"
          line below would contradict it. The flag is set per index by Bankr; when it's up, it's usually up on every index. */}
      {tradable && d.status.navStale && (
        <div className="alert" data-testid="prices-stale">
          {d.status.marketOpen
            ? <>Some stock prices haven’t updated yet, so Bankr has paused buying and selling for now.</>
            : <>Stock prices haven’t updated since the US market closed, so Bankr has paused buying and selling. This usually affects every stock index at once.</>}
          {' '}Trading resumes when prices refresh. You can redeem for the basket now.
        </div>
      )}
      {!tradable && (
        <div className="info" data-testid="not-stock-only">
          Inphinity lists only indexes made entirely of tokenized stocks; this one also holds other tokens, so buying and
          selling it are not offered here. If you hold it, you can still redeem it for its basket.
        </div>
      )}
      {!d.status.marketOpen && d.stockBearing && !d.status.navStale && (
        <div className="info">US market closed: stocks are priced from 24-hour-market quotes (or, at weekends, their own onchain pools). Trades still fill within each stock's off-hours price band.</div>
      )}
          <div className="eyebrow sect">A / what one token holds</div>
          <table className="board">
            <thead><tr><th className="no hide-sm">No.</th><th>Token</th><th className="r">Target</th><th className="r">Now</th><th className="hide-sm">Share of basket</th><th className="r hide-sm">Price</th><th className="r">Value</th></tr></thead>
            <tbody>
              {active.map((c) => (
                <tr key={c.address}>
                  <td className="no hide-sm"></td>
                  <td>
                    <a className="sym" href={`${EXPLORER}/token/${c.address}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>{c.isStock ? ticker(c.symbol) : c.symbol}</a>{' '}
                    <span className="name hide-sm">{c.name}</span>
                    {c.state !== 'ok' && <span className="chg down" style={{ marginLeft: 6, minWidth: 0 }}>{c.state.replace(/_/g, ' ')}</span>}
                  </td>
                  <td className="r mono muted">{bps(c.targetBps)}</td>
                  <td className="r mono"><b>{bps(c.currentBps)}</b></td>
                  <td className="hide-sm">
                    <div className="bar dz" title={`${bps(c.currentBps)} of the basket`}><span style={{ width: `${Math.max(0, Math.min(100, c.currentBps / 100))}%` }} /></div>
                  </td>
                  <td className="r mono hide-sm" title={`Price source: ${c.priceSource}`}>{usdN(c.priceUsd)}</td>
                  <td className="r mono">{usdK(c.valueUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="box" style={{ marginTop: 28 }}>
            <h3><span>B / how this index works</span></h3>
            <div className="in">
              <KV k="Rebalancing">{mode}</KV>
              <KV k="Fee split">Bankr {bps(d.fees.bankrBps)} · creator {bps(d.fees.creatorBps)} · holders {bps(d.fees.holdersBps)}</KV>
              <KV k="Creator"><a href={`${EXPLORER}/address/${d.creator}`} target="_blank" rel="noopener noreferrer">{short(d.creator)}</a></KV>
              <KV k="Contract"><a href={`${EXPLORER}/token/${d.address}`} target="_blank" rel="noopener noreferrer">{short(d.address)} ↗</a></KV>
              <KV k="Created">{new Date(d.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</KV>
              <div className="note">
                Rebalances are announced 48 hours ahead and trade through public auctions with a 1% loss budget.
                Prices come from Chainlink where a feed exists, otherwise from prices Bankr signs.
              </div>
            </div>
          </div>
        {/* Phones: the ticket sits below the holdings, so a bar that stays in view jumps to it. */}
        <a href="#trade" className="btn signal jump" data-testid="jump-to-trade">{tradable ? `Buy or sell ${d.symbol}` : `Redeem ${d.symbol}`} ↓</a>
      </div>
        <div className="pane side aside" id="trade">
          {tradable ? <TradeBox detail={d} /> : <RedeemBox index={d.address} symbol={d.symbol} decimals={18} />}
          <div className="box">
            <h3>Your position</h3>
            <div className="in">
              <KV k={`${d.symbol} held`}>{units(shares.data, 18)}</KV>
              <KV k="Value at NAV">{usdN(position)}</KV>
            </div>
          </div>
        </div>
    </div>
  )
}
