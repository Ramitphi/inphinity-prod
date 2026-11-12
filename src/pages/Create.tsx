import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAccount } from 'wagmi'
import { toast } from 'sonner'
import { bankrApi, describeBlocker, type CreateBody } from '../lib/bankr'
import { useTx } from '../lib/tx'
import { friendlyError } from '../lib/errors'
import { EligibilityBox, useEligibility } from '../lib/compliance'
import { navigate, Link } from '../lib/router'
import { bps, parse, ticker, units, usdK } from '../lib/format'
import { useCreateConfig, useMag7Weights, useStockComponents, useUsdcBalance } from '../hooks/bankr'
import { MAG7 } from '../lib/mag7'
import { AmountInput, KV, useDebounced } from '../components/ui'

type Rebalance = 'auto-monthly' | 'auto-drift' | 'manual' | 'off'
const MAG7_SYMBOLS = MAG7.map((s) => s.symbol)

/** Splits 100% into `n` weights in basis points that add up to exactly 10000. */
const equal = (n: number) => Array.from({ length: n }, (_, i) => Math.floor(10000 / n) + (i < 10000 % n ? 1 : 0))
const toBps = (pctText: string) => Math.round(Number(pctText || '0') * 100)

export function Create() {
  const { address } = useAccount()
  const comps = useStockComponents()
  const config = useCreateConfig()
  const usdc = useUsdcBalance()
  const tx = useTx()
  const elig = useEligibility()

  const eligible = useMemo(() => (comps.data ?? []).filter((c) => c.eligible), [comps.data])
  const [picks, setWeights] = useState<Record<string, string> | null>(null) // address → percent text; null = untouched
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [rebalance, setRebalance] = useState<Rebalance>('auto-monthly')
  const [drift, setDrift] = useState(50)
  const [feeBps, setFeeBps] = useState(50)
  const [holderPct, setHolderPct] = useState(0)
  const [firstBuy, setFirstBuy] = useState('105')
  const [preset, setPreset] = useState<'mag7-cap' | null>(null)

  // /create?with=NVDAc (from the Stocks page) pre-selects that stock until the user changes the basket.
  const [want] = useState(() => new URLSearchParams(window.location.search).get('with')?.toLowerCase())
  const wanted = want ? eligible.find((x) => x.symbol.toLowerCase() === want) : undefined
  const weights: Record<string, string> = picks ?? (wanted ? { [wanted.address]: '100' } : {})

  const picked = eligible.filter((c) => c.address in weights)
  const setEqual = (addrs: string[]) => setWeights(Object.fromEntries(addrs.map((a, i) => [a, (equal(addrs.length)[i] / 100).toString()])))
  const toggle = (a: string) => {
    const next = picked.map((c) => c.address as string)
    setPreset(null)
    setEqual(a in weights ? next.filter((x) => x !== a) : [...next, a])
  }

  // Magnificent 7 at live market-cap weights: Chainlink price × shares outstanding (src/lib/mag7.ts).
  const mag7 = useMag7Weights()
  const applyMag7Cap = () => {
    if (!mag7.rows) return
    const bySymbol = new Map(eligible.map((c) => [c.symbol, c.address as string]))
    if (mag7.rows.some((r) => !bySymbol.has(r.symbol))) { toast.error('Not all Mag 7 stocks are eligible on Bankr right now.'); return }
    setWeights(Object.fromEntries(mag7.rows.map((r) => [bySymbol.get(r.symbol)!, (r.bps / 100).toString()])))
    if (!name.trim()) setName('Magnificent 7')
    // Bankr's Auto mode restores these starting weights; a cap-weighted index should be refreshed by proposal instead.
    setRebalance('manual')
    setPreset('mag7-cap')
  }

  const components = picked.map((c) => ({ address: c.address, weightBps: toBps(weights[c.address]) }))
  const total = components.reduce((s, c) => s + c.weightBps, 0)
  const sym = symbol.trim().toUpperCase()
  const problems = [
    picked.length < 2 && 'Pick at least 2 stocks.',
    picked.length > 20 && 'At most 20 tokens.',
    components.some((c) => c.weightBps < 100) && 'Every weight must be at least 1%.',
    picked.length >= 2 && total !== 10000 && `Weights add up to ${bps(total)}, not 100%.`,
    !name.trim() && 'Name the index.',
    !/^[A-Z0-9]{2,10}$/.test(sym) && 'Ticker: 2 to 10 letters or digits.',
  ].filter(Boolean) as string[]

  const firstBuyRaw = parse(firstBuy, 6)
  const body: CreateBody = {
    name: name.trim(), symbol: sym, components,
    rebalance: rebalance === 'auto-monthly' ? { mode: 'auto', rule: 'monthly', driftBps: 0 }
      : rebalance === 'auto-drift' ? { mode: 'auto', rule: 'drift', driftBps: drift * 100 }
      : { mode: rebalance, rule: 'none', driftBps: 0 },
    firstBuy: { token: 'stable', amountRaw: firstBuyRaw.toString() },
    fees: { feeBps, holderShareBps: holderPct * 100 },
  }
  const key = useDebounced(JSON.stringify(body), 600)
  const symKey = useDebounced(sym, 400)

  const tickerFree = useQuery({
    queryKey: ['ticker', symKey], enabled: /^[A-Z0-9]{2,10}$/.test(symKey), retry: false,
    queryFn: () => bankrApi.tickerAvailable(symKey),
  })
  const quote = useQuery({
    queryKey: ['quote-create', address, key], enabled: !!address && problems.length === 0 && firstBuyRaw > 0n, retry: false,
    queryFn: () => bankrApi.quoteCreate(address!, JSON.parse(key) as CreateBody),
  })

  const lowUsdc = usdc.data !== undefined && firstBuyRaw > usdc.data
  const ready = !!address && problems.length === 0 && tickerFree.data !== false && !!quote.data && quote.data.blockers.length === 0 && !lowUsdc

  async function create() {
    if (!address) return
    let built
    try { built = await bankrApi.buildCreate(address, body) } catch (e) { toast.error(friendlyError(e)); return }
    for (const t of built.transactions) {
      const r = await tx.sendRaw(t.description.length > 60 ? `Create ${sym}` : t.description, { to: t.to, data: t.data, value: BigInt(t.value) })
      if (!r) return
    }
    toast.success(`${sym} is live. Your own ${sym} is locked for 24 hours.`)
    navigate(`/index/${built.indexAddress}`)
  }

  const fees = config.data?.bounds.feeBps ?? { min: 25, max: 100, step: 5 }
  const seed = config.data?.seedFloorUsd.stocks ?? 100

  return (
    <>
      <h2 className="title">Build an index</h2>
      <div className="sub">Pick tokenized stocks and weights. One transaction deploys your index token on Base, opens its pools and makes your first buy.</div>
      {config.data && config.data.creation.status !== 'open' && <div className="alert">Bankr has paused index creation for now.</div>}
      <div className="split">
        <div>
          <div className="lbl"><span>Basket ({picked.length} picked)</span>
            <span>
              <button data-testid="preset-mag7-cap" disabled={!mag7.rows || eligible.length === 0} onClick={applyMag7Cap}>Mag 7, live market cap</button>{' · '}
              <button onClick={() => { setPreset(null); setEqual(eligible.filter((c) => MAG7_SYMBOLS.includes(c.symbol)).map((c) => c.address)) }}>Mag 7, equal</button>{' · '}
              <button disabled={picked.length < 2} onClick={() => { setPreset(null); setEqual(picked.map((c) => c.address)) }}>Equal weights</button>
            </span>
          </div>
          <table className="board">
            <thead><tr><th></th><th>Stock</th><th className="r hide-sm" title="Largest trade its pool takes at 2% price impact">Depth 2%</th><th className="r">Weight</th></tr></thead>
            <tbody>
              {comps.isLoading && <tr><td colSpan={4}><span className="skel" style={{ width: '100%' }} /></td></tr>}
              {eligible.map((c) => {
                const on = c.address in weights
                return (
                  <tr key={c.address} className={on ? 'sel' : ''}>
                    <td><input type="checkbox" aria-label={`Pick ${c.symbol}`} checked={on} onChange={() => toggle(c.address)} /></td>
                    <td><span className="sym">{ticker(c.symbol)}</span> <span className="name hide-sm">{c.name}</span>{c.sessionOnly && <span className="name"> · NYSE hours only</span>}</td>
                    <td className="r mono hide-sm">{usdK(c.depth2PctUsd)}</td>
                    <td className="r" style={{ width: 120 }}>
                      {on && (
                        <div className="field" style={{ margin: 0 }}>
                          <input className="txt mono" style={{ textAlign: 'right', padding: '4px 6px', fontSize: 15 }} inputMode="decimal" aria-label={`${c.symbol} weight`}
                            value={weights[c.address]} onChange={(e) => /^\d{0,3}(\.\d{0,2})?$/.test(e.target.value) && setWeights({ ...weights, [c.address]: e.target.value })} />
                          <span className="unit">%</span>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="note">Total {bps(total)} · each weight at least 1% · the basket needs a Strength of $5,000 (its thinnest pool, scaled by weight).</div>
          {preset === 'mag7-cap' && mag7.rows && (
            <div className="info" data-testid="mag7-cap-note">
              <b>Live market-cap weights</b>: each stock's Chainlink price on Base × shares outstanding from its latest SEC filing
              (Oct 2026; NVIDIA Aug 2026). Total {usdK(mag7.rows.reduce((s, r) => s + r.cap, 0))}.
              <div className="mono" style={{ margin: '6px 0' }}>
                {mag7.rows.map((r) => `${ticker(r.symbol)} ${bps(r.bps)}`).join(' · ')}
              </div>
              Rebalancing is set to <b>Manual</b>: Bankr's Auto mode would restore these starting weights, while market caps keep
              moving. To stay cap-weighted, propose fresh weights (48-hour notice) every month or so.
            </div>
          )}
        </div>

        <div className="box">
          <h3>Your index</h3>
          <div className="in">
            <div className="lbl"><span>Name</span></div>
            <div className="field"><input className="txt" maxLength={32} placeholder="Magnificent 7" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="lbl"><span>Ticker</span><span>{tickerFree.data === false ? 'taken' : tickerFree.data ? 'available' : ''}</span></div>
            <div className={`field ${tickerFree.data === false ? 'bad' : ''}`}><input className="txt mono" maxLength={10} placeholder="MAG7" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} /></div>

            <div className="lbl"><span>Rebalancing</span></div>
            <div className="field">
              <select className="txt" value={rebalance} onChange={(e) => setRebalance(e.target.value as Rebalance)}>
                <option value="auto-monthly">Auto, monthly (back to these weights)</option>
                <option value="auto-drift">Auto, when a weight drifts</option>
                <option value="manual">Manual (I propose new weights)</option>
                <option value="off">Off (weights drift with prices)</option>
              </select>
            </div>
            {rebalance === 'auto-drift' && (
              <div className="field"><input className="txt" type="range" min={10} max={200} step={10} value={drift} onChange={(e) => setDrift(Number(e.target.value))} /><span className="unit">{drift}% of target</span></div>
            )}

            <div className="lbl"><span>Index fee on every trade</span><span>{bps(feeBps)}</span></div>
            <input type="range" min={fees.min} max={fees.max} step={fees.step} value={feeBps} onChange={(e) => setFeeBps(Number(e.target.value))} style={{ width: '100%' }} />
            <div className="lbl"><span>Share of your fee to holders</span><span>{holderPct}%</span></div>
            <input type="range" min={0} max={100} step={1} value={holderPct} onChange={(e) => setHolderPct(Number(e.target.value))} style={{ width: '100%' }} />

            <div className="lbl" style={{ marginTop: 10 }}><span>First buy (at least ${seed})</span>{usdc.data !== undefined && <span>Balance {units(usdc.data, 6)}</span>}</div>
            <AmountInput value={firstBuy} onChange={setFirstBuy} unit="USDC" decimals={2} bad={lowUsdc} />

            {quote.data && (
              <>
                <KV k={`You get (${sym})`}>{units(BigInt(quote.data.sharesOut), 18)}</KV>
                <KV k="Fee split">Bankr {bps(quote.data.fees.bankrBps)} · you {bps(quote.data.fees.creatorBps)} · holders {bps(quote.data.fees.holdersBps)}</KV>
              </>
            )}
            {problems.length > 0 && <div className="note">{problems[0]}</div>}
            {tickerFree.data === false && <div className="alert">{sym} is taken. Pick another ticker.</div>}
            {quote.data?.blockers.map((b) => <div key={b.code} className="alert">{describeBlocker(b)}</div>)}
            {quote.error && <div className="alert">{friendlyError(quote.error)}</div>}
            {lowUsdc && <div className="alert">Not enough USDC on Base for the first buy.</div>}

            {!elig.ok ? <EligibilityBox onConfirm={elig.confirm} /> : (
              <button className="btn block solid" data-testid="create-submit" disabled={!ready || !!tx.busy} onClick={() => void create()}>
                {!address ? 'Connect wallet' : tx.busy ?? `Create ${sym || 'index'}`}
              </button>
            )}
            <div className="note">
              The first buy is minted to you and locked for 24 hours. The fee can never be changed later. Rebalances are announced
              48 hours ahead. You can add an icon and description afterwards on <a href="https://bankr.bot" target="_blank" rel="noopener noreferrer">bankr.bot</a>.
              Built on Bankr's index contracts: <Link to="/">see live indexes</Link>.
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

