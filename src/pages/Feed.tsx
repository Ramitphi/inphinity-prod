import { useMemo, useState } from 'react'
import { useCreateConfig, useIndexBaskets } from '../hooks/bankr'
import { navigate } from '../lib/router'
import { ago, ticker } from '../lib/format'
import {
  DEFAULT_MANDATE, THEMES, THEME_IDS, UNIVERSE, propose,
  type Mandate, type Proposal, type Skipped, type Weights,
} from '../lib/mandate'
import { SAMPLE_NEWS, type NewsItem } from '../lib/news'

const STORE = 'inphinity.mandate.v1'
const CAPS = [2000, 2500, 3000, 3500, 4000, 5000]

function loadMandate(): Mandate {
  try {
    const raw = localStorage.getItem(STORE)
    if (raw) return { ...DEFAULT_MANDATE, ...(JSON.parse(raw) as Partial<Mandate>) }
  } catch { /* storage blocked or bad JSON: use the defaults */ }
  return DEFAULT_MANDATE
}
function saveMandate(m: Mandate) {
  try { localStorage.setItem(STORE, JSON.stringify(m)) } catch { /* not essential */ }
}

const pct = (b: number) => `${(b / 100).toFixed(b % 100 === 0 ? 0 : 1)}%`
const basketText = (w: Weights) => Object.entries(w).sort((a, b) => b[1] - a[1]).map(([s, v]) => `${ticker(s)} ${pct(v)}`).join(' · ')

export function Feed() {
  const [m, setM] = useState<Mandate>(loadMandate)
  const [skipped, setSkipped] = useState<string[]>([])
  const [showOff, setShowOff] = useState(false)
  const { baskets, error } = useIndexBaskets()
  const config = useCreateConfig()

  const update = (patch: Partial<Mandate>) => setM((prev) => { const next = { ...prev, ...patch }; saveMandate(next); return next })
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  const cards = useMemo(
    () => (baskets ? SAMPLE_NEWS.map((item) => ({ item, proposal: propose(item.signal, m, baskets) })) : []),
    [baskets, m],
  )
  const visible = cards.filter((c) => c.proposal.kind !== 'off-interest' && !skipped.includes(c.item.id))
  const off = cards.filter((c) => c.proposal.kind === 'off-interest')

  return (
    <>
      <h2 className="title">Feed</h2>
      <div className="sub">News on what you follow, each story ending in one thing you can do: buy an index that already fits, create one, or see why your rules say no.</div>
      <div className="info">
        <b>Mock-up.</b> These are sample stories, not real news. The indexes, baskets and matches are live from Bankr on Base.
      </div>

      <div className="box">
        <h3><span>Your rules</span><button className="btn sm" onClick={() => update(DEFAULT_MANDATE)}>Reset</button></h3>
        <div className="in">
          <div className="lbl">Interests</div>
          <div className="chips">
            {THEME_IDS.map((t) => (
              <button key={t} className={`chip ${m.interests.includes(t) ? 'on' : ''}`} aria-pressed={m.interests.includes(t)}
                onClick={() => update({ interests: toggle(m.interests, t) })}>{THEMES[t].label}</button>
            ))}
          </div>
          <div className="lbl">Never hold</div>
          <div className="chips">
            {UNIVERSE.map((s) => (
              <button key={s.symbol} className={`chip ${m.exclude.includes(s.symbol) ? 'on no' : ''}`} aria-pressed={m.exclude.includes(s.symbol)}
                onClick={() => update({ exclude: toggle(m.exclude, s.symbol) })}>{ticker(s.symbol)}</button>
            ))}
          </div>
          <div className="rules-row">
            <label>
              <span className="lbl">Max per company</span>
              <select className="sel" value={m.maxWeightBps} onChange={(e) => update({ maxWeightBps: Number(e.target.value) })}>
                {[...new Set([...CAPS, m.maxWeightBps])].sort((a, b) => a - b).map((c) => <option key={c} value={c}>{pct(c)}</option>)}
              </select>
            </label>
            <label>
              <span className="lbl">Per bet (USDC)</span>
              <input className="sel" inputMode="decimal" value={m.amountUsd}
                onChange={(e) => { const v = Number(e.target.value.replace(/[^0-9.]/g, '')); if (Number.isFinite(v)) update({ amountUsd: v }) }} />
            </label>
          </div>
        </div>
      </div>

      {error && <div className="alert">Could not load indexes from Bankr: {error.message}</div>}
      {!baskets && !error && <div className="empty">Matching stories against live indexes on Base…</div>}

      <div className="feed">
        {visible.map(({ item, proposal }) => (
          <Card key={item.id} item={item} p={proposal} m={m} seedUsd={config.data?.seedFloorUsd.stocks ?? 100}
            onFix={update} onSkip={() => setSkipped((s) => [...s, item.id])} />
        ))}
      </div>

      {baskets && (
        <div className="note">
          {skipped.length > 0 && <>{skipped.length} skipped · <button className="link" onClick={() => setSkipped([])}>show again</button> · </>}
          {off.length} {off.length === 1 ? 'story' : 'stories'} outside your interests
          {off.length > 0 && <> · <button className="link" onClick={() => setShowOff(!showOff)}>{showOff ? 'hide' : 'show'}</button></>}
        </div>
      )}
      {showOff && off.map(({ item, proposal }) => proposal.kind === 'off-interest' && (
        <div key={item.id} className="note">
          “{item.headline}”{proposal.best && <> · about {THEMES[proposal.best.theme].label} ({proposal.best.p.toFixed(2)}); follow it to see a proposal</>}
        </div>
      ))}
    </>
  )
}

function Card({ item, p, m, seedUsd, onFix, onSkip }: {
  item: NewsItem; p: Proposal; m: Mandate; seedUsd: number
  onFix: (patch: Partial<Mandate>) => void; onSkip: () => void
}) {
  if (p.kind === 'off-interest') return null
  const stocks = Object.entries(item.signal.stocks).filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1])
  return (
    <article className="card">
      <div className="card-top">
        <span className="chips tight">{stocks.length ? stocks.map(([s]) => <span key={s} className={`tag ${m.exclude.includes(s) ? 'no' : ''}`} title={m.exclude.includes(s) ? 'Excluded by your rules' : undefined}>{ticker(s)}</span>) : <span className="tag muted">No listed stock</span>}</span>
        <span className="eyebrow">{item.sample && <span className="stamp">Sample</span>} {item.source.name} · {ago(item.publishedAt)}</span>
      </div>
      <h3 className="headline">{item.headline}</h3>
      <p className="summary">{item.summary}</p>
      {item.facts.map((f) => <div key={f.text} className="claim"><span className="badge fact">Fact</span>{f.text}</div>)}
      {item.opinions.map((o) => <div key={o} className="claim"><span className="badge opinion">Opinion</span>{o}</div>)}
      <div className="claim muted">Matches your interest: <b>{THEMES[p.theme].label}</b> · {p.p.toFixed(2)}</div>

      <div className="act">
        {p.kind === 'buy' && <BuyAction p={p} m={m} />}
        {p.kind === 'create' && <CreateAction p={p} seedUsd={seedUsd} />}
        {p.kind === 'blocked' && (
          <>
            <div className="refuse"><b>Not within your rules.</b> {p.reason}</div>
            {p.fixes.length > 0 && (
              <div className="row-actions">
                <span className="lbl">Change a rule?</span>
                {p.fixes.map((f) => <button key={f.label} className="btn" onClick={() => onFix(f.patch)}>{f.label}</button>)}
              </div>
            )}
          </>
        )}
        {p.kind === 'no-exposure' && (
          <div className="info">
            <b>Nothing to buy.</b> This story names no company whose tokenized stock an index on Base can hold.
            {' '}Stocks we link to {THEMES[p.theme].label} (our assumption, not this story): {p.related.map(ticker).join(', ')}.
          </div>
        )}
        {'skipped' in p && <SkippedList list={p.skipped} />}
        <div className="row-actions end"><button className="btn" onClick={onSkip}>Skip</button></div>
      </div>
      <div className="fine">Not advice. Opinions are Inphinity’s, not any issuer’s or company’s. Not available to US persons.</div>
    </article>
  )
}

function BuyAction({ p, m }: { p: Extract<Proposal, { kind: 'buy' }>; m: Mandate }) {
  return (
    <>
      <div className="lbl">An existing index fits</div>
      <button className="btn solid block" onClick={() => navigate(`/index/${p.index.address}?buy=${m.amountUsd}`)}>
        ▶ Buy ${m.amountUsd} of {p.index.symbol}
      </button>
      <div className="note">
        {p.index.name}: {basketText(p.index.weights)}. Shares {pct(p.overlapBps)} of its weight with this story’s stocks and fits your rules.
        {' '}One signature, no creation minimum.
      </div>
    </>
  )
}

function CreateAction({ p, seedUsd }: { p: Extract<Proposal, { kind: 'create' }>; seedUsd: number }) {
  const q = new URLSearchParams({ basket: Object.entries(p.weights).map(([s, w]) => `${s}:${w}`).join(','), name: p.name, symbol: p.symbol })
  return (
    <>
      <div className="lbl">No index fits yet: create one</div>
      <WeightBar w={p.weights} />
      <div className="note mono">{basketText(p.weights)}</div>
      <button className="btn solid block" onClick={() => navigate(`/create?${q}`)}>▶ Create “{p.name}”</button>
      <div className="note">Weights follow how closely each stock is tied to the story, capped by your rules. Creating needs a first buy of at least ${seedUsd}, and the index fee can never be changed later.</div>
    </>
  )
}

function SkippedList({ list }: { list: Skipped[] }) {
  if (!list.length) return null
  return (
    <div className="note">
      {list.map((s: Skipped) => (
        <div key={s.index.address}>Not offered: <b>{s.index.symbol}</b> shares {pct(s.overlapBps)} with this story but {s.reasons.join(' and ')}.</div>
      ))}
    </div>
  )
}

function WeightBar({ w }: { w: Weights }) {
  const rows = Object.entries(w).sort((a, b) => b[1] - a[1])
  return (
    <div className="wbar" aria-hidden>
      {rows.map(([s, v], i) => <span key={s} title={`${ticker(s)} ${pct(v)}`} style={{ width: `${v / 100}%`, background: i % 2 ? '#fff' : 'var(--ink)', borderRight: '1px solid var(--ink)' }} />)}
    </div>
  )
}

