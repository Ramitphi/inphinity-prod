import { useEffect, useState } from 'react'
import { type Address } from 'viem'
import { Link } from '../lib/router'
import { pageTitle } from '../lib/og'
import { EXPLORER, bps, short, ticker, units, usdK, usdN } from '../lib/format'
import { useIndex, useIndexes, useIndexWeights, useNavChange24h, useNavHistory, usePrefetchIndexPage, useShareBalance, type NavRange } from '../hooks/bankr'
import { BasketBar, Change, KV, Num, shade } from '../components/ui'
import { TradeBox } from '../components/Trade'
import { RecurringBox } from '../components/Recurring'
import { RedeemBox, RedeemOnchain } from '../components/RedeemOnchain'
import { BankrApiError, isStockOnly, type IndexDetail } from '../lib/bankr'

type Sort = 'held' | 'move' | 'new'
const SORTS: { id: Sort; label: string }[] = [
  { id: 'held', label: 'Most held' },
  { id: 'move', label: 'Biggest move' },
  { id: 'new', label: 'Newest' },
]

export function Indices() {
  const { data, isLoading, error } = useIndexes()
  const [sort, setSort] = useState<Sort>('held')
  // 24h change of NAV per token, read from the chain (not Bankr's pool-price change), so it agrees with the index page.
  const moves = useNavChange24h((data ?? []).map((i) => i.address))
  const move = (address: string) => moves.data?.[address.toLowerCase()]
  const shown = [...(data ?? [])].sort((a, b) =>
    sort === 'held' ? (b.navUsd ?? -1) - (a.navUsd ?? -1)
      : sort === 'move' ? Math.abs(move(b.address) ?? 0) - Math.abs(move(a.address) ?? 0)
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
              {moves.isLoading ? <span className="chg flat">…</span> : <Change v={move(i.address)} />}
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
              <Link to="/create" className="btn solid" data-testid="build-blank">Build an index →</Link>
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
  usePrefetchIndexPage(address)
  const { data: d, isLoading, error } = useIndex(address)
  const shares = useShareBalance(address as Address)
  useEffect(() => { if (d?.symbol) document.title = pageTitle(`/index/${address}`, d.symbol) }, [d?.symbol, address])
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
  const reb = d.rebalance.mode === 'auto'
    ? { word: d.rebalance.rule === 'drift' ? `${bps(d.rebalance.driftBps)} drift` : 'Monthly', text: 'rebalanced back to target, announced 48h ahead' }
    : d.rebalance.mode === 'manual' ? { word: 'Manual', text: 'rebalanced when the creator proposes, announced 48h ahead' }
      : { word: 'Off', text: 'no rebalancing: the weights drift with prices' }
  return (
    <div className="panes ix">
      <div className="pane">
      <div className="ix-top">
      <Link to="/indexes" className="ix-back" data-testid="back-to-indexes">← All indexes</Link>
      <div className="hero ix-hero">
        <div>
          <h2 className="title ix-sym">{d.symbol}</h2>
          <div className="ix-name">{d.name !== d.symbol && <>{d.name} · </>}{active.length} tokenized stocks in one token</div>
        </div>
        <div className="hero-fig">
          <Num big value={usdN(d.navPerShareUsd)} />
          <NavChip address={d.address} />
        </div>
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
      <NavChart address={d.address} createdAt={d.createdAt} />
      <section className="ix-sect">
        <div className="ix-h"><span>What one token holds</span><span className="ix-k">Each block is a stock, sized by its share</span></div>
        <BasketMap parts={active} />
      </section>
        {/* Phones: the ticket sits below the holdings, so a bar that stays in view jumps to it. */}
        <a href="#trade" className="btn signal jump" data-testid="jump-to-trade">{tradable ? `Buy or sell ${d.symbol}` : `Redeem ${d.symbol}`} ↓</a>
      </div>
      <div className="ix-rest">
      <div className="ix-facts">
        <div><b>{reb.word}</b><span>{reb.text}</span></div>
        <div><b>{bps(d.feeBps)}</b><span>fee on each buy and sell</span></div>
        <div><b>Free</b><span>to redeem for the stocks, anytime</span></div>
        <div><b>{usdK(d.navUsd)}</b><span>held in the basket · <a href={`${EXPLORER}/token/${d.address}`} target="_blank" rel="noopener noreferrer">contract ↗</a></span></div>
      </div>
      {d.description && (
        <details className="ix-fold" data-testid="creator-description">
          <summary>About this index <span>from its creator, not Inphinity</span></summary>
          <div className="ix-desc">{d.description}</div>
        </details>
      )}
      <details className="ix-fold" data-testid="index-details">
        <summary>Weights, prices and how it works</summary>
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
          <div className="box" style={{ marginTop: 20 }}>
            <h3><span>How this index works</span></h3>
            <div className="in">
              <KV k="Rebalancing">{mode}</KV>
              <KV k="Volume 24h">{usdK(d.vol24hUsd)}</KV>
              <KV k="Strength"><span title="Largest trade the basket takes at 2% price impact">{usdK(d.strengthUsd)}</span></KV>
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
      </details>
      </div>
      </div>
        <div className="pane side aside" id="trade">
          {tradable ? <TradeBox detail={d} /> : <RedeemBox index={d.address} symbol={d.symbol} decimals={18} />}
          {tradable && <RecurringBox detail={d} />}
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

/**
 * The basket as a picture: a block per stock, as large as its current share. Two or three rows, largest first, each
 * row as tall as the share it holds.
 */
function BasketMap({ parts }: { parts: IndexDetail['components'] }) {
  const list = [...parts].filter((c) => c.currentBps > 0).sort((a, b) => b.currentBps - a.currentBps)
  if (list.length === 0) return <div className="empty">No holdings to show yet.</div>
  const total = list.reduce((n, c) => n + c.currentBps, 0)
  const want = list.length <= 3 ? 1 : list.length <= 8 ? 2 : 3
  const rows: (typeof list)[] = []
  let row: typeof list = []
  let acc = 0
  for (const c of list) {
    row.push(c); acc += c.currentBps
    if (rows.length < want - 1 && acc >= (total / want) * (rows.length + 1)) { rows.push(row); row = [] }
  }
  if (row.length) rows.push(row)
  let n = 0
  return (
    <div className="ix-map" data-testid="basket-map" role="img" aria-label={`Basket: ${list.map((c) => `${c.isStock ? ticker(c.symbol) : c.symbol} ${bps(c.currentBps)}`).join(', ')}`}>
      {rows.map((r, i) => (
        <div key={i} className="ix-map-row" style={{ flexGrow: r.reduce((x, c) => x + c.currentBps, 0) }}>
          {r.map((c) => (
            <div key={c.address} className="ix-blk" style={{ flexGrow: c.currentBps, ...shade(n++, list.length) }} title={`${c.name}: ${bps(c.currentBps)} now, target ${bps(c.targetBps)}, ${usdN(c.priceUsd)}`}>
              <b>{c.isStock ? ticker(c.symbol) : c.symbol}</b>
              <span><i>{bps(c.currentBps)}</i>{c.currentBps >= 1000 && <em>{usdN(c.priceUsd)}</em>}</span>
              {c.state !== 'ok' && <u>{c.state.replace(/_/g, ' ')}</u>}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

const RANGES: { id: NavRange; label: string; span: string }[] = [
  { id: 'hours', label: 'Hour', span: 'hourly, last 48 hours' },
  { id: 'days', label: 'Day', span: 'daily, last 60 days' },
  { id: 'weeks', label: 'Week', span: 'weekly, last 52 weeks' },
]

/** The 24h change of NAV per token, from the chain (useNavChange24h); a dash when the index has under a day of NAV. */
function NavChip({ address }: { address: Address }) {
  const q = useNavChange24h([address])
  return (
    <div className="ix-chg" data-testid="nav-24h">
      {q.isLoading ? <span className="chg flat">…</span> : <Change v={q.data?.[address.toLowerCase()]} />} <span>24h · NAV per token</span>
    </div>
  )
}
const when = (t: number, range: NavRange) => new Date(t).toLocaleString('en-GB', range === 'hours' ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: range === 'weeks' ? '2-digit' : undefined })

/**
 * NAV per token as a chart (design canvas B2): a boxed panel with the range switch, the line over a dotted fill,
 * dotted guide lines, and a reader: move the pointer (or a finger) across and a vertical line shows the exact price
 * and time at that point. Read onchain (useNavHistory); with fewer than two points it says so instead of drawing.
 */
function NavChart({ address, createdAt }: { address: Address; createdAt: string }) {
  const [range, setRange] = useState<NavRange>('hours')
  const [at, setAt] = useState<number | null>(null)
  const q = useNavHistory(address, createdAt, range)
  const pts = q.data ?? []
  const lo = Math.min(...pts.map((p) => p.nav))
  const hi = Math.max(...pts.map((p) => p.nav))
  const pad = (hi - lo || hi * 0.01 || 1) * 0.15
  // Positions as percentages of the plot, so the line, the fill and the reader share one scale.
  const x = (i: number) => (pts.length > 1 ? (i / (pts.length - 1)) * 100 : 50)
  const y = (v: number) => 100 - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100
  const first = pts[0]
  const last = pts[pts.length - 1]
  const move = first && last && first.nav > 0 ? ((last.nav - first.nav) / first.nav) * 100 : undefined
  const span = RANGES.find((r) => r.id === range)!.span
  const cur = at !== null ? pts[Math.min(at, pts.length - 1)] : undefined
  const exact = (v: number) => `$${v.toFixed(4)}`
  const seek = (e: { clientX: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect()
    if (r.width > 0 && pts.length > 1) setAt(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))))
  }
  return (
    <section className="ix-sect ix-chart" data-testid="nav-chart">
      <div className="ix-chart-head">
        <span className="ix-chart-t">
          Price per token
          {cur
            ? <b data-testid="nav-chart-read">{exact(cur.nav)} <i>{when(cur.t, range)}</i></b>
            : move !== undefined && pts.length > 1 && <i data-testid="nav-chart-move"><span className={Math.abs(move) < 0.005 ? '' : move > 0 ? 'gain' : 'loss'}>{Math.abs(move) < 0.005 ? '' : move > 0 ? '▲ +' : '▼ −'}{Math.abs(move).toFixed(2)}%</span> over this chart</i>}
        </span>
        <div className="chips ix-range" role="group" aria-label="Chart resolution">
          {RANGES.map((r) => <button key={r.id} type="button" className={`chip ${range === r.id ? 'on' : ''}`} aria-pressed={range === r.id} data-testid={`nav-range-${r.id}`} onClick={() => { setRange(r.id); setAt(null) }}>{r.label}</button>)}
        </div>
      </div>
      {q.isLoading || q.isPlaceholderData ? (
        <>
          <div className="ix-plot ix-loading" data-testid="nav-chart-loading" aria-busy="true"><div className="ix-grid" aria-hidden="true"><i /><i /><i /></div><span>Loading {span}…</span></div>
          <div className="ix-axis" aria-hidden="true"><span className="skel" /><span className="skel" /></div>
        </>
      )
        : pts.length < 2 ? <div className="ix-plot ix-noplot" data-testid="nav-chart-empty">{q.error ? 'Couldn’t read the price history from Base right now.' : 'Not enough history to draw yet.'}</div>
          : (
            <>
              <div className="ix-plot" data-testid="nav-chart-plot" onPointerMove={seek} onPointerDown={seek} onPointerLeave={() => setAt(null)} onPointerCancel={() => setAt(null)}>
                <div className="ix-grid" aria-hidden="true"><i /><i /><i /></div>
                <div className="ix-area" aria-hidden="true" style={{ clipPath: `polygon(0% 100%, ${pts.map((p, i) => `${x(i).toFixed(2)}% ${y(p.nav).toFixed(2)}%`).join(', ')}, 100% 100%)` }} />
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
                  aria-label={`NAV per token, ${span}: from ${usdN(first.nav)} to ${usdN(last.nav)}, low ${usdN(lo)}, high ${usdN(hi)}`}>
                  <polyline points={pts.map((p, i) => `${x(i).toFixed(2)},${y(p.nav).toFixed(2)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                </svg>
                {cur && at !== null
                  ? (
                    <>
                      <span className="ix-cross" style={{ left: `${x(at)}%` }} />
                      <span className="ix-dot" style={{ left: `${x(at)}%`, top: `${y(cur.nav)}%` }} />
                      <span className={`ix-tip ${x(at) > 60 ? 'left' : ''}`} style={{ left: `${x(at)}%` }}><b>{exact(cur.nav)}</b>{when(cur.t, range)}</span>
                    </>
                  )
                  : <><span className="ix-hi">{usdN(hi)}</span><span className="ix-lo">{usdN(lo)}</span></>}
              </div>
              <div className="ix-axis"><span>{when(first.t, range)}</span><span>{pts.length} points · NAV, {span}</span><span>{when(last.t, range)}</span></div>
            </>
          )}
    </section>
  )
}
