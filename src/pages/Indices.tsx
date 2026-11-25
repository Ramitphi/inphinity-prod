import { type Address } from 'viem'
import { Link } from '../lib/router'
import { EXPLORER, ago, bps, short, ticker, units, usdK, usdN } from '../lib/format'
import { useIndex, useIndexes, useShareBalance } from '../hooks/bankr'
import { Change, KV, Num } from '../components/ui'
import { TradeBox } from '../components/Trade'
import { RedeemBox, RedeemOnchain } from '../components/RedeemOnchain'
import { BankrApiError, isStockOnly, type IndexDetail } from '../lib/bankr'

const SHADES = ['#0a0a0a', '#4a4a4a', '#7a7a7a', '#a5a5a5', '#cfcfcf', '#2a2a2a', '#5f5f5f', '#909090', '#bababa', '#e2e2e2']

export function Indices() {
  const { data, isLoading, error } = useIndexes()
  const shown = data ?? []
  return (
    <>
      <h2 className="title">Index tokens of tokenized stocks</h2>
      <div className="sub">
        One token, a whole basket. Each index holds Coinbase-issued tokenized stocks on Base, mints and burns against its
        basket, and can always be redeemed for the tokenized stocks it holds. <Link to="/create">Build your own →</Link>
      </div>
      {error && <div className="alert">Could not load indexes: {error.message}</div>}
      <table className="board">
        <thead>
          <tr>
            <th>Index</th><th className="hide-sm">Basket</th><th className="r">NAV</th><th className="r">24h</th>
            <th className="r hide-sm">Volume 24h</th><th className="r hide-sm" title="Largest trade the basket takes at 2% price impact">Strength</th>
          </tr>
        </thead>
        <tbody>
          {isLoading && <tr><td colSpan={6}><span className="skel" style={{ width: '100%' }} /></td></tr>}
          {!isLoading && !error && shown.length === 0 && (
            <tr><td colSpan={6} className="muted">No stock indexes yet. <Link to="/create">Create the first one →</Link></td></tr>
          )}
          {shown.map((i) => (
            <tr key={i.address} className="click" data-testid={`index-${i.symbol}`}>
              <td>
                <Link to={`/index/${i.address}`} style={{ textDecoration: 'none' }}>
                  <span style={{ fontWeight: 700, fontSize: 19 }}>{i.symbol}</span>{' '}
                  <span className="name">{i.name !== i.symbol ? i.name : ''}</span>
                </Link>
                <div className="eyebrow">{i.componentCount} stocks · created {ago(i.createdAt)}</div>
              </td>
              <td className="hide-sm mono" style={{ fontSize: 14 }}>
                {i.componentsPreview.map((c) => ticker(c.symbol)).join(' · ')}{i.componentCount > i.componentsPreview.length ? ' …' : ''}
              </td>
              <td className="r mono">{usdK(i.navUsd)}</td>
              <td className="r"><Change v={i.change24hPct ?? undefined} /></td>
              <td className="r mono hide-sm">{usdK(i.vol24hUsd)}</td>
              <td className="r mono hide-sm">{usdK(i.strengthUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="note">
        Only indexes made entirely of tokenized stocks are listed; a listing is not a recommendation. They are created by
        their creators on Bankr's index-token contracts on Base. NAV is the
        basket at Chainlink or Bankr-signed prices. Every buy and sell pays the index's fee (0.25–1%) plus the basket's pool
        costs; redeeming for the basket is free.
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
    <>
      <div className="eyebrow"><Link to="/">Indexes</Link> / {d.symbol}</div>
      <h2 className="title" style={{ marginTop: 4 }}>{d.name} {d.name !== d.symbol && <span className="muted mono" style={{ fontSize: 22 }}>{d.symbol}</span>}</h2>
      {d.description && (
        <div className="sub" style={{ whiteSpace: 'pre-line' }} data-testid="creator-description">
          <span className="eyebrow" style={{ display: 'block', marginBottom: 4 }}>From the index's creator, not Inphinity</span>
          {d.description}
        </div>
      )}
      <div className="navbig">
        <div className="stat">NAV per token<b><Num big value={usdN(d.navPerShareUsd)} /></b></div>
        <div className="stat">24h<b><Change v={d.change24hPct ?? undefined} /></b></div>
        <div className="stat">Total NAV<b>{usdK(d.navUsd)}</b></div>
        <div className="stat">Volume 24h<b>{usdK(d.vol24hUsd)}</b></div>
        <div className="stat">Index fee<b>{bps(d.feeBps)}</b></div>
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
      <div className="split">
        <div>
          <table className="board">
            <thead><tr><th>Token</th><th className="r">Target</th><th className="r">Now</th><th className="r hide-sm">Price</th><th className="r">Value</th></tr></thead>
            <tbody>
              {active.map((c) => (
                <tr key={c.address}>
                  <td>
                    <a className="sym" href={`${EXPLORER}/token/${c.address}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>{c.isStock ? ticker(c.symbol) : c.symbol}</a>{' '}
                    <span className="name hide-sm">{c.name}</span>
                    {c.state !== 'ok' && <span className="chg down" style={{ marginLeft: 6, minWidth: 0 }}>{c.state.replace(/_/g, ' ')}</span>}
                  </td>
                  <td className="r mono">{bps(c.targetBps)}</td>
                  <td className="r mono">{bps(c.currentBps)}</td>
                  <td className="r mono hide-sm" title={`Price source: ${c.priceSource}`}>{usdN(c.priceUsd)}</td>
                  <td className="r mono">{usdK(c.valueUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="wbar" title="Current weights">
            {active.map((c, i) => <span key={c.address} style={{ width: `${c.currentBps / 100}%`, background: SHADES[i % SHADES.length] }} />)}
          </div>
          <div className="box" style={{ marginTop: 16 }}>
            <h3><span>How this index works</span></h3>
            <div className="in">
              <KV k="Rebalancing">{mode}</KV>
              <KV k="Fee split">Bankr {bps(d.fees.bankrBps)} · creator {bps(d.fees.creatorBps)} · holders {bps(d.fees.holdersBps)}</KV>
              <KV k="Strength">{usdK(d.strengthUsd)}</KV>
              <KV k="Creator"><a href={`${EXPLORER}/address/${d.creator}`} target="_blank" rel="noopener noreferrer">{short(d.creator)}</a></KV>
              <KV k="Contract"><a href={`${EXPLORER}/token/${d.address}`} target="_blank" rel="noopener noreferrer">{short(d.address)} ↗</a></KV>
              <KV k="Created">{new Date(d.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</KV>
              <div className="note">
                Rebalances are announced 48 hours ahead and trade through public auctions with a 1% loss budget.
                Prices come from Chainlink where a feed exists, otherwise from prices Bankr signs.
              </div>
            </div>
          </div>
        </div>
        <div>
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
    </>
  )
}
