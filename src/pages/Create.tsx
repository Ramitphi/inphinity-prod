import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAccount } from 'wagmi'
import { toast } from 'sonner'
import { BANKR, bankrApi, describeBlocker, lensAbi, vaultAbi, type CreateBody } from '../lib/bankr'
import { track, usdBucket } from '../lib/analytics'
import { useFlow, useTx, WHY, type Done, type StepDef } from '../lib/tx'
import { friendlyError } from '../lib/errors'
import { EligibilityBox, useEligibility } from '../lib/compliance'
import { Link } from '../lib/router'
import { bps, parse, short, ticker, toNum, units, usdK, usdN } from '../lib/format'
import { useCreateConfig, useMag7Weights, useStockComponents, useUsdcBalance } from '../hooks/bankr'
import { received } from '../lib/funding'
import { checkBuildCreate, createdVault, type CheckedStep } from '../lib/create-check'
import { MAG7 } from '../lib/mag7'
import { tone, AmountInput, ConnectButton, KV, TxButton, useDebounced } from '../components/ui'
import { Stepper, SuccessScreen, type SuccessInfo } from '../components/Flow'
import { FundingPanel, useFunding } from '../components/Funding'

type Rebalance = 'auto-monthly' | 'auto-drift' | 'manual' | 'off'
const REBALANCE_OPTIONS: { value: Rebalance; title: string; note: string }[] = [
  { value: 'auto-monthly', title: 'Auto, monthly', note: 'Back to these weights' },
  { value: 'auto-drift', title: 'Auto, when a weight drifts', note: 'Only when a stock moves away from its target' },
  { value: 'manual', title: 'Manual', note: 'I propose new weights' },
  { value: 'off', title: 'Off', note: 'Weights drift with prices' },
]
type Pick = { address: string; bps: number }
const MAG7_SYMBOLS = MAG7.map((s) => s.symbol)
const REBALANCE_LABEL: Record<Rebalance, string> = {
  'auto-monthly': 'Auto, monthly', 'auto-drift': 'Auto, on drift', manual: 'Manual (you propose)', off: 'Off (weights drift)',
}

/** The index fee choices, in basis points (the unit of `feeBps` in the create request). */
const FEE_CHOICES = [25, 50, 75, 100]
/** Bankr keeps this share of every index fee (DECISIONS §5); the creator splits the rest with holders. */
const BANKR_FEE_SHARE_PCT = 40
/** Percent text for a fee part given in hundredths of a basis point: 2000 → "0.20%", 15 → "0.0015%". */
const feePart = (h: number) => `${(h / 10000).toFixed(h % 100 === 0 ? 2 : 4)}%`

/** Company name without legal suffixes, for tiles: "Micron Technology, Inc." → "Micron". */
const COMMON_NAMES: Record<string, string> = { 'Space Exploration Technologies Corp.': 'SpaceX' }
const shortName = (name: string) => {
  if (COMMON_NAMES[name]) return COMMON_NAMES[name]
  let s = name
  for (;;) {
    const next = s.replace(/,?\s+(Inc\.?|Corporation|Corp\.?|Technologies|Technology|Platforms|Holdings|Co\.?)$/i, '')
    if (next === s || !next.trim()) return s
    s = next
  }
}

/** Splits 100% into `n` weights in basis points that add up to exactly 10000. */
const equal = (n: number) => Array.from({ length: n }, (_, i) => Math.floor(10000 / n) + (i < 10000 % n ? 1 : 0))
const splitEqually = (list: string[]): Pick[] => list.map((address, i) => ({ address, bps: equal(list.length)[i] }))

export function Create() {
  const { address } = useAccount()
  const comps = useStockComponents()
  const config = useCreateConfig()
  const usdc = useUsdcBalance()
  const mag7 = useMag7Weights()
  const tx = useTx()
  const flow = useFlow()
  const [success, setSuccess] = useState<SuccessInfo | null>(null)
  // The index build-create is making, for the success screen.
  const made = useRef<{ indexAddress: `0x${string}`; sharesOut: string } | null>(null)
  // Why Inphinity refused Bankr's build-create answer (H-1), shown until the next try.
  const [refusal, setRefusal] = useState<string | null>(null)
  const elig = useEligibility()

  const eligible = useMemo(() => (comps.data ?? []).filter((c) => c.eligible), [comps.data])
  const [step, setStepRaw] = useState(1)
  // The step's column scrolls on its own (app shell), so a new step starts at its top.
  const paneRef = useRef<HTMLDivElement>(null)
  const setStep = (n: number) => {
    setStepRaw(n)
    track('create_step_reached', { step: n })
    paneRef.current?.scrollTo(0, 0)
    if (window.scrollY > 0) window.scrollTo(0, 0)
  }
  // /create?basket=MUc:4000,SNDKc:3500&name=…&symbol=… (from a Feed proposal) pre-fills the form.
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const [name, setName] = useState(() => params.get('name')?.slice(0, 64) ?? '')
  const [symbol, setSymbol] = useState(() => params.get('symbol')?.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) ?? '')
  const [chosen, setPicks] = useState<Pick[] | null>(null) // null = untouched
  const [preset, setPreset] = useState<'mag7-cap' | null>(null)
  const [rebalance, setRebalance] = useState<Rebalance>('auto-monthly')
  const [drift, setDrift] = useState(50)
  const [feeBps, setFeeBps] = useState(50)
  const [holderPct, setHolderPct] = useState(0)
  // ?firstBuy=105 (from a Feed proposal) pre-fills the first buy; anything not a positive number keeps the default.
  const [firstBuy, setFirstBuy] = useState(() => {
    const v = Number(params.get('firstBuy'))
    return Number.isFinite(v) && v > 0 && v <= 1_000_000 ? String(Math.round(v * 100) / 100) : '105'
  })

  // /create?with=NVDAc (from the Stocks page) pre-selects that stock until the user changes the basket.
  const want = params.get('with')?.toLowerCase()
  const wanted = want ? eligible.find((x) => x.symbol.toLowerCase() === want) : undefined
  const proposed = useMemo(() => {
    const rows = (params.get('basket') ?? '').split(',').filter(Boolean).map((r) => r.split(':'))
    const out = rows.map(([s, w]) => ({ c: eligible.find((x) => x.symbol.toLowerCase() === s?.toLowerCase()), bps: Number(w) }))
    return out.length && out.every((r) => r.c && Number.isInteger(r.bps) && r.bps > 0) ? out.map((r) => ({ address: r.c!.address as string, bps: r.bps })) : undefined
  }, [params, eligible])
  const picks: Pick[] = chosen ?? proposed ?? (wanted ? [{ address: wanted.address, bps: 10000 }] : [])

  // Picked stocks in board order, with their weights.
  const picked = eligible.filter((c) => picks.some((p) => p.address === c.address))
  const bpsOf = (a: string) => picks.find((p) => p.address === a)?.bps ?? 0
  const toggle = (a: string) => {
    setPreset(null)
    const now = picked.map((c) => c.address as string)
    setPicks(splitEqually(now.includes(a) ? now.filter((x) => x !== a) : [...now, a]))
  }
  const setW = (a: string, v: number) => {
    setPreset(null)
    setPicks(picks.map((p) => (p.address === a ? { ...p, bps: Math.max(0, Math.min(10000, Math.round(v))) } : p)))
  }
  const applyMag7Cap = () => {
    if (!mag7.rows) return
    const bySymbol = new Map(eligible.map((c) => [c.symbol, c.address as string]))
    if (mag7.rows.some((r) => !bySymbol.has(r.symbol))) { toast.error('Not all Mag 7 stocks are eligible on Bankr right now.'); return }
    setPicks(mag7.rows.map((r) => ({ address: bySymbol.get(r.symbol)!, bps: r.bps })))
    if (!name.trim()) setName('Magnificent 7')
    // Bankr's Auto mode restores these starting weights; a cap-weighted index should be refreshed by proposal instead.
    setRebalance('manual')
    setPreset('mag7-cap')
    track('create_preset_used', { preset: 'mag7-cap' })
  }
  const applyMag7Equal = () => {
    setPreset(null)
    track('create_preset_used', { preset: 'mag7-equal' })
    setPicks(splitEqually(eligible.filter((c) => MAG7_SYMBOLS.includes(c.symbol)).map((c) => c.address)))
  }

  const total = picks.reduce((s, p) => s + p.bps, 0)
  const sym = symbol.trim().toUpperCase()
  const symKey = useDebounced(sym, 400)
  const tickerFree = useQuery({
    queryKey: ['ticker', symKey], enabled: /^[A-Z0-9]{2,10}$/.test(symKey), retry: false,
    queryFn: () => bankrApi.tickerAvailable(symKey),
  })

  // Step 1 (basket) and step 2 (name & rules) each gate their own Next button.
  const nameOk = name.trim().length > 0 && /^[A-Z0-9]{2,10}$/.test(sym) && tickerFree.data !== false
  const basketOk = picks.length >= 2 && picks.length <= 20 && total === 10000 && picks.every((p) => p.bps >= 100)
  // Why a Next button is off, in the order the user can fix it; null when it is on.
  const basketWhy = picks.length < 2 ? 'Pick at least 2 stocks to continue.'
    : picks.length > 20 ? 'An index holds at most 20 stocks. Remove some to continue.'
      : !picks.every((p) => p.bps >= 100) ? 'Every stock needs at least 1%. Raise it or remove the stock.'
        : total !== 10000 ? `Weights add up to ${(total / 100).toFixed(2)}%. They need to total 100%.`
          : null
  const nameWhy = name.trim().length === 0 ? 'Give your index a name to continue.'
    : !/^[A-Z0-9]{2,10}$/.test(sym) ? 'The ticker needs 2 to 10 letters or digits.'
      : tickerFree.data === false ? `The ticker ${sym} is taken. Try another.`
        : null

  const firstBuyRaw = parse(firstBuy, 6)
  const body: CreateBody = {
    name: name.trim(), symbol: sym,
    components: picked.map((c) => ({ address: c.address, weightBps: bpsOf(c.address) })),
    rebalance: rebalance === 'auto-monthly' ? { mode: 'auto', rule: 'monthly', driftBps: 0 }
      : rebalance === 'auto-drift' ? { mode: 'auto', rule: 'drift', driftBps: drift * 100 }
      : { mode: rebalance, rule: 'none', driftBps: 0 },
    firstBuy: { token: 'stable', amountRaw: firstBuyRaw.toString() },
    fees: { feeBps, holderShareBps: holderPct * 100 },
  }
  const bodyJson = JSON.stringify(body)
  const key = useDebounced(bodyJson, 600)
  // Quote only the settled request: the checks above are for the current form, `key` lags it by 600 ms (a prefilled
  // basket used to be quoted once as an empty one, a 400 from Bankr).
  const quote = useQuery({
    queryKey: ['quote-create', address, key], enabled: !!address && basketOk && nameOk && firstBuyRaw > 0n && key === bodyJson, retry: false,
    queryFn: () => bankrApi.quoteCreate(address!, JSON.parse(key) as CreateBody),
  })

  const lowUsdc = usdc.data !== undefined && firstBuyRaw > usdc.data
  const funding = useFunding({ kind: 'create', components: picks.length, approvals: 1, usdc: usdc.data, usdcNeeded: firstBuyRaw })
  const ready = !!address && basketOk && nameOk && !!quote.data && quote.data.blockers.length === 0 && !lowUsdc && !funding.blocks

  /** One step per transaction Bankr's build-create returns (usually approve USDC, then create), or one batch. */
  /**
   * The wallet steps for build-create's answer, after `checkBuildCreate` has decoded every transaction and compared it
   * with the request (H-1, DECISIONS §19): one step per checked transaction, or one batch. Titles are the app's own.
   */
  function plan(steps: CheckedStep[]): StepDef[] {
    const txs = steps.map((s) => s.tx)
    if (tx.batching && txs.length > 1) {
      return [{ id: 'batch', title: `Approve USDC and create ${sym}, in one confirmation`, why: WHY.batch, pending: `Creating ${sym}`, run: (phase) => tx.writeBatch(txs, phase) }]
    }
    return steps.map((s, i) => s.kind === 'create'
      ? { id: `create-${i}`, title: s.title, why: 'Deploys your index token on Base, opens its pools and makes your first buy, minted to you and locked for 24 hours.', pending: `Creating ${sym}`, run: (phase) => tx.writeRaw(s.tx, phase) }
      : { id: `${s.kind}-${i}`, title: s.title, why: `Lets Bankr's index factory take your first buy (${firstBuy} USDC) plus Bankr's small setup amount from your wallet. Only this amount.`, pending: 'Approving USDC', run: (phase) => tx.writeRaw(s.tx, phase) })
  }

  async function done(apiIndex: `0x${string}`, sharesOut: string, results: Done[]) {
    const me = address!
    // The new vault from the factory's own event in the receipt; the API's address only if the event can't be read.
    const indexAddress = createdVault(results.flatMap((r) => r.logs), me) ?? apiIndex
    const got = received(results.flatMap((r) => r.logs), indexAddress, me) || BigInt(sharesOut)
    // A node a block behind the receipt can still read 0; the position is at least what the receipt paid out.
    const read = await tx.client!.readContract({ address: indexAddress, abi: vaultAbi, functionName: 'balanceOf', args: [me] }).catch(() => got)
    const held = read < got ? got : read
    const nav = await tx.client!.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [indexAddress] }).catch(() => undefined)
    setSuccess({
      kind: 'create', title: `${sym} is live on Base`, hash: results[results.length - 1].hash, index: indexAddress, symbol: sym, stocks: picked.length,
      rows: [
        { k: 'You received', v: `${units(got, 18)} ${sym}` },
        { k: 'Your position', v: nav ? `${units(held, 18)} ${sym} · ${usdN(toNum(held, 18) * (Number(nav[2]) / 1e18))} at NAV` : `${units(held, 18)} ${sym}` },
      ],
      note: <>Your own {sym} is locked for 24 hours. Rebalances are announced 48 hours ahead. You can add an icon and a description on{' '}
        <a href="https://bankr.bot" target="_blank" rel="noopener noreferrer">bankr.bot</a>.</>,
    })
    void usdc.refetch(); void funding.refetchEth()
  }

  /** One click = one flow: locked through build-create and every transaction it returns (DECISIONS §14). */
  const create = () => {
    // The button is disabled too; this keeps the gate if the button's state is ever stale (Buy does the same).
    if (!address || !elig.buy.ok) return
    setSuccess(null)
    setRefusal(null)
    // The exact request sent to build-create, and the quote's shares, for the check.
    const req = body
    const quoted = quote.data ? BigInt(quote.data.sharesOut) : undefined
    void flow.go(async () => {
      const built = await bankrApi.buildCreate(address, req)
      const checked = checkBuildCreate(built, req, address, quoted)
      if (!checked.ok) {
        console.warn('build-create refused', checked.reason, built)
        setRefusal(checked.reason)
        return null
      }
      made.current = { indexAddress: built.indexAddress, sharesOut: built.sharesOut }
      return plan(checked.steps)
    }, (r) => done(made.current!.indexAddress, made.current!.sharesOut, r), {}, {
      flow: 'create', props: { stocks: req.components.length, fee: req.fees.feeBps },
      completed: () => ({ stocks: req.components.length, usd: usdBucket(Number(req.firstBuy.amountRaw) / 1e6) }),
    })
  }
  const inFlow = flow.steps.length > 0

  const fees = config.data?.bounds.feeBps ?? { min: 25, max: 100, step: 5 }
  const seed = config.data?.seedFloorUsd.stocks ?? 100
  // Fee split in hundredths of a basis point, so the parts always add up to the fee.
  const bankrPart = feeBps * BANKR_FEE_SHARE_PCT
  const holdersPart = Math.round(((feeBps * 100 - bankrPart) * holderPct) / 100)
  const creatorPart = feeBps * 100 - bankrPart - holdersPart
  const steps = ['1 · Basket', '2 · Rules', '3 · Review']
  const rebalanceText = rebalance === 'auto-drift' ? `Auto at ${drift}% drift` : REBALANCE_LABEL[rebalance]

  return (
    <div className="panes">
      <div className="pane" ref={paneRef}>
        <div className="pane-head">
          <div className="pane-title">
            <h2 className="title">Build an index</h2>
            <span className="eyebrow">03 / create — step {step} of 3</span>
          </div>
          <div className="steps">
            {steps.map((s, i) => (
              <button key={s} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}
                disabled={(i >= 1 && !basketOk) || (i >= 2 && !nameOk)} onClick={() => setStep(i + 1)}>{s}</button>
            ))}
          </div>
        </div>
        {config.data && config.data.creation.status !== 'open' && <div className="alert">Bankr has paused index creation for now.</div>}
        {step === 1 && <div className="sub">Pick tokenized stocks and weights. One transaction deploys your index token on Base, opens its pools and makes your first buy.</div>}
          {step === 1 && (
            <>
              <div className="lbl" style={{ marginBottom: 6 }}>
                <span>Tap stocks to add them</span>
                <span>
                  <button data-testid="preset-mag7-cap" disabled={!mag7.rows || eligible.length === 0} onClick={applyMag7Cap}>Mag 7, live market cap</button>{' · '}
                  <button disabled={eligible.length === 0} onClick={applyMag7Equal}>Mag 7, equal</button>
                </span>
              </div>
              {comps.isLoading && <div className="note">Loading the stocks Bankr allows in indexes…</div>}
              <div className="picker">
                {eligible.map((c) => {
                  const on = picks.some((p) => p.address === c.address)
                  return (
                    <button key={c.address} className={on ? 'on' : ''} onClick={() => toggle(c.address)} aria-pressed={on} title={c.name} data-testid={`tile-${ticker(c.symbol)}`}>
                      <div className="sym">{ticker(c.symbol)}</div>
                      <div className="name">{shortName(c.name)}</div>
                      <div className="name" data-testid={`depth-${ticker(c.symbol)}`} title="Largest trade its pool takes at 2% price impact">Depth 2% {usdK(c.depth2PctUsd)}</div>
                    </button>
                  )
                })}
              </div>
              {picks.length === 0 && <div className="note">Tap stocks above to add them to your basket.</div>}
              {picked.map((c) => (
                <div className="wrow" key={c.address}>
                  <span className="sym">{ticker(c.symbol)}</span>
                  <div className="bar dz" role="img" aria-label={`${ticker(c.symbol)} weight ${bps(bpsOf(c.address))}`}>
                    <span style={{ width: `${Math.max(0, Math.min(100, bpsOf(c.address) / 100))}%` }} />
                  </div>
                  <div className="wstep">
                    <button type="button" className="btn" aria-label={`Decrease ${ticker(c.symbol)} weight`} disabled={bpsOf(c.address) <= 0} onClick={() => setW(c.address, bpsOf(c.address) - 100)}>−</button>
                    <WeightInput bps={bpsOf(c.address)} label={ticker(c.symbol)} onChange={(v) => setW(c.address, v)} />
                    <button type="button" className="btn" aria-label={`Increase ${ticker(c.symbol)} weight`} disabled={bpsOf(c.address) >= 10000} onClick={() => setW(c.address, bpsOf(c.address) + 100)}>+</button>
                  </div>
                </div>
              ))}
              {picks.length > 0 && (
                <div className="total">
                  <span>TOTAL</span>
                  <span className="mono">{(total / 100).toFixed(2)}% {total === 10000 ? '■ fully allocated' : `(${total > 10000 ? 'over' : 'under'} by ${(Math.abs(10000 - total) / 100).toFixed(2)}%)`}</span>
                </div>
              )}
              {picks.length === 1 && <div className="alert">Pick at least 2 stocks.</div>}
              {picks.some((p) => p.bps < 100) && <div className="alert">Every stock needs a weight of at least 1%.</div>}
              {preset === 'mag7-cap' && mag7.rows && (
                <div className="info" data-testid="mag7-cap-note">
                  <b>Live market-cap weights</b>: each stock's Chainlink price on Base × shares outstanding from its latest SEC filing
                  (Oct 2026; NVIDIA Aug 2026). Total {usdK(mag7.rows.reduce((s, r) => s + r.cap, 0))}. Rebalancing is set to <b>Manual</b>:
                  Bankr's Auto mode would restore these starting weights, while market caps keep moving. To stay cap-weighted,
                  propose fresh weights (48-hour notice) every month or so.
                </div>
              )}
              <div className="note">Bankr allows {eligible.length || 'a few'} tokenized stocks in indexes today, based on their pool liquidity and price sources. The basket needs a Strength of $5,000. <Link to="/stocks" data-testid="all-stocks-link">All eligible stocks →</Link></div>
              <div className="row-actions pin">
                {basketWhy && <div className="row-why" data-testid="next-rules-why">{basketWhy}</div>}
                <button className="btn" disabled={picks.length === 0} onClick={() => { setPreset(null); setPicks(splitEqually(picked.map((c) => c.address))) }}>Split equally</button>
                <button className="btn signal" data-testid="next-rules" disabled={!basketOk} onClick={() => setStep(2)}>Next: name & rules →</button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <label className="lbl" htmlFor="c-name"><span>Name</span><span>{name.length}/32</span></label>
              <div className="field"><input id="c-name" className="txt" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} placeholder="Magnificent 7" /></div>
              <label className="lbl" htmlFor="c-sym"><span>Ticker</span><span>{tickerFree.data === false ? 'taken' : tickerFree.data ? 'available ✓' : '2–10 letters or digits'}</span></label>
              <div className={`field ${tickerFree.data === false ? 'bad' : ''}`}>
                <input id="c-sym" className="txt mono" maxLength={10} value={symbol} placeholder="MAG7"
                  onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
              </div>
              {tickerFree.data === false && <div className="alert">{sym} is taken on Bankr. Pick another ticker.</div>}
              <div className="note">You can add an icon and a description afterwards on <a href="https://bankr.bot" target="_blank" rel="noopener noreferrer">bankr.bot</a>.</div>
              <div className="lbl" id="c-reb-label" style={{ marginTop: 12 }}><span>Rebalancing</span></div>
              <div className="opts" id="c-reb" role="radiogroup" aria-labelledby="c-reb-label">
                {REBALANCE_OPTIONS.map((o) => (
                  <button key={o.value} type="button" role="radio" aria-checked={rebalance === o.value} data-testid={`rebalance-${o.value}`}
                    className={`opt ${rebalance === o.value ? 'on' : ''}`} onClick={() => setRebalance(o.value)}>
                    <b>{o.title}</b><span>{o.note}</span>
                  </button>
                ))}
              </div>
              {rebalance === 'auto-drift' && (
                <div className="wrow" style={{ gridTemplateColumns: '1fr 140px' }}>
                  <input type="range" min={10} max={200} step={10} value={drift} onChange={(e) => setDrift(Number(e.target.value))} aria-label="Drift threshold" />
                  <span className="mono" style={{ textAlign: 'right' }}>{drift}% of target</span>
                </div>
              )}
              <div className="lbl" id="c-fee"><span>Index fee on every buy and sell</span></div>
              <div className="chips" role="group" aria-labelledby="c-fee">
                {FEE_CHOICES.map((f) => (
                  <button key={f} type="button" className={`chip ${feeBps === f ? 'on' : ''}`} aria-pressed={feeBps === f} data-testid={`fee-option-${f}`}
                    disabled={f < fees.min || f > fees.max} onClick={() => setFeeBps(f)}>{(f / 100).toFixed(2)}%</button>
                ))}
              </div>
              <label className="lbl" htmlFor="c-hold"><span>Share of your fee to holders</span></label>
              <div className="wrow" style={{ gridTemplateColumns: '1fr 110px' }}>
                <input id="c-hold" type="range" min={0} max={100} step={1} value={holderPct} onChange={(e) => setHolderPct(Number(e.target.value))} />
                <span className="mono" style={{ fontWeight: 600, textAlign: 'right', fontSize: 18 }}>{holderPct}%</span>
              </div>
              <div data-testid="fee-split">
                <KV k={`Bankr (${BANKR_FEE_SHARE_PCT}% of the fee)`}>{feePart(bankrPart)}</KV>
                <KV k="You, the creator">{feePart(creatorPart)}</KV>
                <KV k="Holders">{feePart(holdersPart)}</KV>
              </div>
              <div className="note">Bankr keeps 40% of the fee; you split the rest with holders.</div>
              <div className="permanent">The fee can never be changed later.</div>
              <div className="row-actions pin">
                {nameWhy && <div className="row-why" data-testid="next-review-why">{nameWhy}</div>}
                <button className="btn" onClick={() => setStep(1)}>Back</button>
                <button className="btn signal" data-testid="next-review" disabled={!nameOk} onClick={() => setStep(3)}>Next: review & create →</button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div data-testid="review-summary">
                <KV k="Name">{name.trim() || '—'}</KV>
                <KV k="Ticker">{sym || '—'}</KV>
                <KV k="Rebalancing">{rebalanceText}</KV>
                <KV k="Index fee">{bps(feeBps)} on every buy and sell · {holderPct}% of yours to holders</KV>
                <KV k="Fee split">Bankr {feePart(bankrPart)} · you {feePart(creatorPart)} · holders {feePart(holdersPart)}</KV>
              </div>
              <table className="board" style={{ marginTop: 8 }}>
                <thead><tr><th>Stock</th><th className="r">Weight</th></tr></thead>
                <tbody>
                  {picked.map((c) => (
                    <tr key={c.address}><td><span className="sym">{ticker(c.symbol)}</span> <span className="name">{c.name}</span></td>
                      <td className="r mono">{bps(bpsOf(c.address))}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="row-actions">
                <button className="btn" data-testid="edit-basket" disabled={inFlow} onClick={() => setStep(1)}>Edit basket</button>
                <button className="btn" data-testid="edit-rules" disabled={inFlow} onClick={() => setStep(2)}>Edit name & rules</button>
              </div>
              <label className="lbl" style={{ marginTop: 28 }}><span>First buy (at least ${seed})</span>{usdc.data !== undefined && <span>Balance {units(usdc.data, 6)}</span>}</label>
              <AmountInput value={firstBuy} onChange={(v) => { if (!inFlow) setFirstBuy(v) }} unit="USDC" decimals={2} bad={lowUsdc} />
              {lowUsdc && <div className="hint bad" data-testid="amount-error">Not enough USDC: you have {units(usdc.data, 6)}.</div>}

              {quote.data?.blockers.map((b) => <div key={b.code} className="alert">{describeBlocker(b)}</div>)}
              {quote.error && <div className="alert">{friendlyError(quote.error)}</div>}
              {!address && <div className="info">Connect a wallet to create the index.</div>}
              {address && !inFlow && <FundingPanel funding={funding} address={address} purpose="create" usdc={usdc.data} />}
              {refusal && <div className="alert" role="alert" data-testid="create-refused">{refusal}</div>}
              {(elig.buy.blocked || (address && !elig.buy.ok)) && <EligibilityBox gate={elig.buy} onConfirm={elig.confirm} />}
              {address && !success && (
                // MetaMask (Blockaid) labels the USDC approval to Bankr's IndexFactory "High-risk approval" (DECISIONS §43).
                // Every Bankr index is created through this factory, so say so before the wallet opens.
                <div className="info" data-testid="factory-approval-note">
                  <b>Your wallet may call the first step a high-risk approval.</b> That step lets Bankr's IndexFactory{' '}
                  (<span className="mono" title={BANKR.factory}>{short(BANKR.factory)}</span>), the contract that creates every Bankr
                  index, take your first buy: {firstBuyRaw > 0n ? `$${firstBuy}` : 'the amount above'} plus about $1.20 that Bankr
                  locks in every new index. Inphinity checks the spender and the amount before your wallet opens, and stops if
                  either is different.
                </div>
              )}
              {success ? <SuccessScreen info={success} onClose={() => { setSuccess(null); flow.reset() }} /> : (
                <>
                  <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={flow.reset} />
                  <div className="row-actions pin">
                    <button className="btn" disabled={flow.busy} onClick={() => setStep(2)}>Back</button>
                    {!address ? <ConnectButton className="signal block" testId="create-connect" /> : !flow.failed && (
                      <TxButton phase={flow.phase} className="signal block" testId="create-submit" disabled={!ready || !elig.buy.ok} onClick={create}
                        label={`Create ${sym || 'index'} onchain`} />
                    )}
                  </div>
                </>
              )}
            </>
          )}
      </div>

        <div className="pane side aside">
          <div className="aside-head"><span className="eyebrow">Your index, so far</span><span className="tag ink">{ready ? 'READY' : 'DRAFT'}</span></div>
          <div className="in">
            {picked.length > 0 && (
              <div className="wbar" title="Weights">
                {picked.map((c, i) => <span key={c.address} style={{ width: `${bpsOf(c.address) / 100}%`, background: tone(i, picked.length) }} />)}
              </div>
            )}
            <KV k="Name">{name || '—'}</KV>
            <KV k="Ticker">{sym || '—'}</KV>
            <KV k="Stocks">{picked.length ? picked.map((c) => `${ticker(c.symbol)} ${bps(bpsOf(c.address))}`).join(' · ') : '—'}</KV>
            <KV k="Rebalancing">{rebalanceText}</KV>
            <KV k="Index fee">{bps(feeBps)} · {holderPct}% of yours to holders</KV>
            <KV k="First buy">{firstBuy ? `${firstBuy} USDC` : '—'}</KV>
            {quote.data && <KV k={`You get (${sym})`}>{units(BigInt(quote.data.sharesOut), 18)}</KV>}
            {quote.data && <KV k="Fee split">Bankr {bps(quote.data.fees.bankrBps)} · you {bps(quote.data.fees.creatorBps)} · holders {bps(quote.data.fees.holdersBps)}</KV>}
            <div className="note">
              The first buy is minted to you and locked for 24 hours. Rebalances are announced 48 hours ahead. Built on Bankr's index
              contracts: <Link to="/">see live indexes</Link>.
            </div>
          </div>
        </div>
    </div>
  )
}

/**
 * Percent input that keeps the typed text (e.g. "33.") while editing. The draft is shown only while it still
 * matches the weight; when the slider or a preset changes the weight, the field shows the new value.
 */
function WeightInput({ bps: value, label, onChange }: { bps: number; label: string; onChange: (bps: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft !== null && Math.round(Number(draft || 0) * 100) === value ? draft : (value / 100).toString()
  return (
    <div className="pctin">
      <input inputMode="decimal" value={shown} aria-label={`${label} weight percent`}
        onChange={(e) => {
          const v = e.target.value.replace(',', '.')
          if (!/^\d{0,3}(\.\d{0,2})?$/.test(v)) return
          setDraft(v)
          onChange(Math.round(Number(v || 0) * 100))
        }}
        onBlur={() => setDraft(null)} />
      <span>%</span>
    </div>
  )
}
