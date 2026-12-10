import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '../lib/router'
import { EXPLORER, usdK, usdN } from '../lib/format'
import { sharePct, toCsv, type Analytics as Data, type Day } from '../lib/analytics-data'

/** The host that shows only this page (DECISIONS §44); the app also serves it at /analytics. */
export const isAnalyticsHost = () => typeof window !== 'undefined' && window.location.hostname.startsWith('analytics.')
const APP = 'https://inphinity.trade'

const num = (n: number) => n.toLocaleString('en-US')
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/**
 * Public analytics: what has gone through Inphinity on Base, from our onchain index (buys and sells carrying the
 * Builder Code) and the creates, redeems and claims the app recorded. Counts and sums, plus the top 10 wallets through Inphinity (public chain data, Ramit's call).
 */
export function Analytics() {
  const q = useQuery({
    queryKey: ['analytics'],
    queryFn: async (): Promise<Data> => {
      const r = await fetch('/api/analytics', { headers: { accept: 'application/json' } })
      if (!r.ok) throw new Error(`analytics ${r.status}`)
      return (await r.json()) as Data
    },
    refetchInterval: 60_000,
  })
  const d = q.data
  const share = d ? sharePct(d.inphinity.volumeUsd, d.all.volumeUsd) : null
  return (
    <div className="an" data-testid="analytics">
      <div className="page-top">
        <h2 className="title">Analytics</h2>
        <div className="sub">
          What has gone through Inphinity on Base, read from the chain: every buy and sell that carries Inphinity's Builder
          Code, and the indexes created, redeemed and fees claimed in the app. Totals, daily figures and the top wallets.
        </div>
      </div>
      {q.error && <div className="alert">Analytics are unavailable right now. Try again in a minute.</div>}

      <section className="an-tiles" aria-label="Through Inphinity">
        <Tile label="Volume through Inphinity" value={d && usdK(d.inphinity.volumeUsd)} big testId="an-volume" />
        <Tile label="Trades" value={d && num(d.inphinity.trades)} big testId="an-trades" />
        <Tile label="Wallets" value={d && num(d.inphinity.wallets)} big testId="an-wallets" />
        <Tile label="Indexes created" value={d && num(d.creates.count)} sub={d && d.creates.usd > 0 ? `${usdK(d.creates.usd)} first buys` : undefined} testId="an-creates" />
        <Tile label="Redeems" value={d && num(d.redeems.count)} sub={d && d.redeems.usd > 0 ? usdK(d.redeems.usd) : undefined} testId="an-redeems" />
        <Tile label="Creator fees claimed" value={d && usdN(d.claims.usd)} sub={d ? `${num(d.claims.count)} claims` : undefined} testId="an-claims" />
      </section>

      <section className="an-ctx" aria-label="All Bankr stock indexes">
        <span className="eyebrow">All Bankr stock indexes, any app</span>
        <span className="mono">{d ? `${usdK(d.all.volumeUsd)} volume · ${num(d.all.trades)} trades · ${num(d.all.wallets)} wallets` : '…'}</span>
        <span className="mono" data-testid="an-share">{share === null ? '' : `Inphinity: ${share.toFixed(1)}% of volume`}</span>
      </section>

      <div className="an-charts">
        <Bars title="Daily volume through Inphinity" days={d?.daily} value={(x) => x.inphinityVolumeUsd} fmt={usdK} testId="an-chart-volume" />
        <Bars title="Daily trades through Inphinity" days={d?.daily} value={(x) => x.inphinityTrades} fmt={num} testId="an-chart-trades" />
      </div>

      <section className="an-sect">
        <div className="an-sect-head">
          <h3 className="eyebrow">Daily through Inphinity</h3>
          {d && <CsvButton name="inphinity-daily" testId="an-daily-csv"
            header={['day_utc', 'trades', 'volume_usd', 'wallets', 'all_bankr_trades', 'all_bankr_volume_usd']}
            rows={[...d.daily].reverse().map((x) => [x.day, x.inphinityTrades, x.inphinityVolumeUsd.toFixed(2), x.inphinityWallets, x.allTrades, x.allVolumeUsd.toFixed(2)])} />}
        </div>
        <table className="board" data-testid="an-daily">
          <thead><tr><th>Day (UTC)</th><th className="r">Trades</th><th className="r">Volume</th><th className="r hide-sm">Wallets</th><th className="r hide-sm">All Bankr trades</th><th className="r">All Bankr volume</th></tr></thead>
          <tbody>
            {!d && <tr><td colSpan={6}><span className="skel" style={{ width: '100%' }} /></td></tr>}
            {d && [...d.daily].reverse().filter((x) => x.allTrades > 0 || x.inphinityTrades > 0).map((x) => (
              <tr key={x.day}>
                <td className="mono">{x.day}</td>
                <td className="r mono">{num(x.inphinityTrades)}</td>
                <td className="r mono">{x.inphinityVolumeUsd > 0 ? usdN(x.inphinityVolumeUsd) : '—'}</td>
                <td className="r mono hide-sm">{num(x.inphinityWallets)}</td>
                <td className="r mono hide-sm">{num(x.allTrades)}</td>
                <td className="r mono">{usdK(x.allVolumeUsd)}</td>
              </tr>
            ))}
            {d && d.daily.every((x) => x.allTrades === 0) && <tr><td colSpan={6} className="muted">No trades in the last 30 days.</td></tr>}
          </tbody>
        </table>
        <div className="note">Last 30 UTC days, newest first; days with no trades anywhere are left out (the CSV has all 30).</div>
      </section>

      <section className="an-sect">
        <div className="an-sect-head">
          <h3 className="eyebrow">Top 10 wallets through Inphinity</h3>
          {d && d.topWallets.length > 0 && <CsvButton name="inphinity-top-wallets" testId="an-top-csv"
            header={['rank', 'wallet', 'trades', 'volume_usd', 'last_trade_utc']}
            rows={d.topWallets.map((w, i) => [i + 1, w.wallet, w.trades, w.volumeUsd.toFixed(2), w.lastAt])} />}
        </div>
        <table className="board" data-testid="an-top-wallets">
          <thead><tr><th className="no">#</th><th>Wallet</th><th className="r">Trades</th><th className="r">Volume</th><th className="r hide-sm">Last trade</th></tr></thead>
          <tbody>
            {!d && <tr><td colSpan={5}><span className="skel" style={{ width: '100%' }} /></td></tr>}
            {d?.topWallets.map((w, i) => (
              <tr key={w.wallet}>
                <td className="no">{i + 1}</td>
                <td><a className="mono" href={`${EXPLORER}/address/${w.wallet}`} target="_blank" rel="noopener noreferrer" title={w.wallet}>{w.wallet.slice(0, 6)}…{w.wallet.slice(-4)}</a></td>
                <td className="r mono">{num(w.trades)}</td>
                <td className="r mono">{usdN(w.volumeUsd)}</td>
                <td className="r mono hide-sm">{dayLabel(w.lastAt.slice(0, 10))}</td>
              </tr>
            ))}
            {d && d.topWallets.length === 0 && <tr><td colSpan={5} className="muted">No trades through Inphinity yet.</td></tr>}
          </tbody>
        </table>
        <div className="note">By volume of buys and sells carrying Inphinity's Builder Code, all time. Addresses link to Basescan.</div>
      </section>

      <section className="an-sect">
        <h3 className="eyebrow">Per index</h3>
        <table className="board" data-testid="an-per-index">
          <thead><tr><th>Index</th><th className="r">Trades</th><th className="r hide-sm">Wallets</th><th className="r">Volume</th><th className="r">Through Inphinity</th></tr></thead>
          <tbody>
            {!d && <tr><td colSpan={5}><span className="skel" style={{ width: '100%' }} /></td></tr>}
            {d?.perIndex.filter((r) => r.trades > 0).map((r) => (
              <tr key={r.vault}>
                <td><a className="sym" href={`${APP}/index/${r.vault}`}>{r.symbol}</a></td>
                <td className="r mono">{num(r.trades)}</td>
                <td className="r mono hide-sm">{num(r.wallets)}</td>
                <td className="r mono">{usdK(r.volumeUsd)}</td>
                <td className="r mono">{r.inphinityVolumeUsd > 0 ? usdK(r.inphinityVolumeUsd) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {d && d.created.length > 0 && (
        <section className="an-sect">
          <h3 className="eyebrow">Created on Inphinity</h3>
          <ul className="an-created" data-testid="an-created">
            {d.created.map((c) => (
              <li key={c.vault}>
                <a className="sym" href={`${APP}/index/${c.vault}`}>{c.symbol ?? `${c.vault.slice(0, 6)}…${c.vault.slice(-4)}`}</a>
                {c.name && c.name !== c.symbol && <span className="muted"> {c.name}</span>}
                <span className="mono muted"> · {dayLabel(c.at.slice(0, 10))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="note">
        Volume is the USDC that moved in each trade (other trades valued at the index's onchain NAV), counted from Bankr's
        swap feed and transaction receipts; creates, redeems and claims are recorded when the app completes them and checked
        onchain. {d?.syncedAt ? `Chain data as of ${new Date(d.syncedAt).toUTCString().replace(' GMT', ' UTC')}.` : ''}{' '}
        Not available to US persons. Not affiliated with or endorsed by Coinbase, Base, Bankr or any listed company.{' '}
        {isAnalyticsHost() ? <a href={APP}>Open Inphinity →</a> : <Link to="/indexes">Back to indexes</Link>}
      </div>
    </div>
  )
}

/** Downloads the rows as a CSV file, built in the browser from data already on the page. */
function CsvButton({ name, header, rows, testId }: { name: string; header: string[]; rows: (string | number)[][]; testId: string }) {
  const save = () => {
    const url = URL.createObjectURL(new Blob([toCsv(header, rows)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <button type="button" className="btn sm" data-testid={testId} onClick={save}>Download CSV</button>
}

function Tile({ label, value, sub, big, testId }: { label: string; value: string | undefined | null | false; sub?: string | false; big?: boolean; testId: string }) {
  return (
    <div className={`an-tile ${big ? 'big' : ''}`} data-testid={testId}>
      <span className="eyebrow">{label}</span>
      <b className="mono">{value || <span className="skel" style={{ width: '5ch' }} />}</b>
      {sub && <span className="mono muted an-tile-sub">{sub}</span>}
    </div>
  )
}

/** One series of daily bars (single colour, so no legend; the title names it), with a hover/focus readout. */
function Bars({ title, days, value, fmt, testId }: { title: string; days: Day[] | undefined; value: (d: Day) => number; fmt: (n: number) => string; testId: string }) {
  const [at, setAt] = useState<number | null>(null)
  const list = days ?? []
  const max = Math.max(0, ...list.map(value))
  const total = list.reduce((s, x) => s + value(x), 0)
  const cur = at !== null ? list[at] : undefined
  return (
    <section className="an-chart" data-testid={testId}>
      <div className="an-chart-head">
        <span className="an-chart-t">{title}</span>
        <span className="mono an-read" aria-live="polite">
          {cur ? `${dayLabel(cur.day)} · ${fmt(value(cur))}` : days ? `30 days · ${fmt(total)}` : ''}
        </span>
      </div>
      {!days ? <div className="an-plot"><span className="skel" style={{ width: '100%', height: '100%' }} /></div> : (
        <div className="an-plot" role="img" aria-label={`${title}, last 30 days: total ${fmt(total)}`} onMouseLeave={() => setAt(null)}>
          {list.map((x, i) => {
            const v = value(x)
            const h = max > 0 ? Math.max(v > 0 ? 3 : 0, (v / max) * 100) : 0
            return (
              <button key={x.day} type="button" className={`an-bar ${at === i ? 'on' : ''}`} aria-label={`${dayLabel(x.day)}: ${fmt(v)}`}
                onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
                <i style={{ height: `${h}%` }} />
              </button>
            )
          })}
        </div>
      )}
      <div className="an-axis mono" aria-hidden="true"><span>{list[0] ? dayLabel(list[0].day) : ''}</span><span>{list.length ? 'Today (UTC)' : ''}</span></div>
      {days && (
        <details className="an-table">
          <summary className="eyebrow">Show as a table</summary>
          <table className="board"><thead><tr><th>Day (UTC)</th><th className="r">{title.replace('Daily ', '').replace(' through Inphinity', '')}</th></tr></thead>
            <tbody>{[...list].reverse().map((x) => <tr key={x.day}><td className="mono">{x.day}</td><td className="r mono">{fmt(value(x))}</td></tr>)}</tbody>
          </table>
        </details>
      )}
    </section>
  )
}
