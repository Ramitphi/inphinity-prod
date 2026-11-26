import { Link } from '../lib/router'
import { EXPLORER, ticker, usdK } from '../lib/format'
import { useIndexes, useStockComponents } from '../hooks/bankr'

/** The tokenized stocks an index can hold on Base right now, from Bankr's component registry. */
export function Stocks() {
  const { data, isLoading, error } = useStockComponents()
  const idx = useIndexes()
  // How many live indexes include each stock (from the list's preview, which shows up to 5 symbols per index).
  const inIndexes = new Map<string, number>()
  for (const i of idx.data ?? []) for (const c of i.componentsPreview) inIndexes.set(c.symbol, (inIndexes.get(c.symbol) ?? 0) + 1)
  return (
    <>
      <div className="page-top">
        <h2 className="title">Stocks</h2>
        <div className="sub">Coinbase tokenized stocks on Base (B20 tokens, 8 decimals) that an index can hold today. Build an index from any of them.</div>
      </div>
      {error && <div className="alert">Could not load stocks: {error.message}</div>}
      <table className="board">
        <thead>
          <tr><th>Stock</th><th className="hide-sm">Price source</th><th className="r" title="Largest trade its pool takes at 2% price impact">Depth 2%</th><th className="r hide-sm">In indexes</th><th></th></tr>
        </thead>
        <tbody>
          {isLoading && <tr><td colSpan={5}><span className="skel" style={{ width: '100%' }} /></td></tr>}
          {(data ?? []).map((c) => (
            <tr key={c.address} data-testid={`stock-${ticker(c.symbol)}`}>
              <td>
                <a className="sym" href={`${EXPLORER}/token/${c.address}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>{ticker(c.symbol)}</a>{' '}
                <span className="name">{c.name}</span>
                {c.sessionOnly && <div className="eyebrow">Trades in NYSE hours only</div>}
              </td>
              <td className="hide-sm mono">{c.priceSource === 'chainlink' ? 'Chainlink' : c.priceSource}</td>
              <td className="r mono">{usdK(c.depth2PctUsd)}</td>
              <td className="r mono hide-sm">{idx.data ? (inIndexes.get(c.symbol) ?? 0) : '—'}</td>
              <td className="r" style={{ whiteSpace: 'nowrap' }}>
                {c.eligible
                  ? <Link className="btn sm" to={`/create?with=${encodeURIComponent(c.symbol)}`}>Build<span className="hide-sm"> an index</span> →</Link>
                  : <span className="muted" title={c.refusal ?? ''}>not eligible</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="note">
        Not available to US persons. Tokenized stocks are tokens issued by a third party, not shares: they give no ownership or
        voting rights in the companies. Inphinity is not affiliated with or endorsed by Coinbase, Base, Bankr or any listed
        company. <Link to="/disclosures">Disclosures</Link>
      </div>
    </>
  )
}
