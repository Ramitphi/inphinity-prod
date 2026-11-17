import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useCreateConfig, useIndexBaskets, useStockComponents } from '../hooks/bankr'
import { Link, navigate } from '../lib/router'
import { useEligibility } from '../lib/compliance'
import { ago, ticker } from '../lib/format'
import {
  DEFAULT_MANDATE, THEMES, THEME_IDS, UNIVERSE, firstBuyFor, propose,
  type Mandate, type Proposal, type Skipped, type Weights,
} from '../lib/mandate'
import { SAMPLE_NEWS, type NewsItem } from '../lib/news'
import type { FeedResponse } from '../../api/feed'

const STORE = 'inphinity.mandate.v1'
const CAPS = [2000, 2500, 3000, 3500, 4000, 5000]

function loadMandate(): Mandate {
  try {
    const raw = localStorage.getItem(STORE)
    if (raw) return { ...DEFAULT_MANDATE, ...(JSON.parse(raw) as Partial<Mandate>) }
  } catch { /* storage blocked or bad JSON: use the defaults */ }
  return DEFAULT_MANDATE
}
/**
 * Stories from the server (api/feed.ts): real stories from the ingest job (SEC filings and company newsrooms), or the
 * samples when nothing is stored yet. Falls back to the bundled samples where there is no server (`bun run dev`).
 */
function useStories() {
  return useQuery({
    queryKey: ['feed'],
    queryFn: async (): Promise<FeedResponse> => {
      try {
        const res = await fetch('/api/feed')
        if (res.ok && res.headers.get('content-type')?.includes('application/json')) return (await res.json()) as FeedResponse
      } catch { /* no server here: use the samples */ }
      return { items: SAMPLE_NEWS.map((s) => ({ ...s, taggedBy: 'sample' })), tagger: 'sample', source: 'sample', note: 'no server', generatedAt: new Date().toISOString() }
    },
    staleTime: 5 * 60_000,
  })
}

function saveMandate(m: Mandate) {
  try { localStorage.setItem(STORE, JSON.stringify(m)) } catch { /* not essential */ }
}

/**
 * The stocks an index can hold now (live from Bankr), for the never-hold list; UNIVERSE while loading or on error.
 */
function useUniverse() {
  const comps = useStockComponents()
  const live = (comps.data ?? []).filter((c) => c.isStock && c.eligible).map((c) => ({ symbol: c.symbol, name: c.name }))
  return live.length ? live : UNIVERSE
}

const pct = (b: number) => `${(b / 100).toFixed(b % 100 === 0 ? 0 : 1)}%`
const sorted = (w: Weights) => Object.entries(w).sort((a, b) => b[1] - a[1])

export function Feed() {
  const [m, setM] = useState<Mandate>(loadMandate)
  const [editing, setEditing] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])
  const [showOff, setShowOff] = useState(false)
  const { baskets, error } = useIndexBaskets()
  const stories = useStories()
  const { blocked } = useEligibility()
  const config = useCreateConfig()
  const universe = useUniverse()
  const real = stories.data?.source === 'ingest'

  const update = (patch: Partial<Mandate>) => setM((prev) => { const next = { ...prev, ...patch }; saveMandate(next); return next })

  const cards = useMemo(
    () => (baskets && stories.data ? stories.data.items.map((item) => ({ item, proposal: propose(item.signal, m, baskets) })) : []),
    [baskets, stories.data, m],
  )
  const visible = cards.filter((c) => c.proposal.kind !== 'off-interest' && !skipped.includes(c.item.id))
  const off = cards.filter((c) => c.proposal.kind === 'off-interest')

  return (
    <>
      <h2 className="title">Feed</h2>
      <div className="sub">News on what you follow. Every story ends in one move that keeps to your rules.</div>
      <div className="mock" data-testid="feed-banner">
        {real
          ? <>Stories from SEC filings and company newsrooms, summarised and tagged by AI models through Bankr; summaries can be wrong, so check the source. The action on each card comes from your rules, not a model.</>
          : <><span className="stamp">Mock-up</span> Sample stories, not real news. Tags are hand-written.</>}
        {' '}Indexes and matches are live from Base. Not advice; no company or issuer endorses Inphinity.
        {' '}Not available to US persons or in the US, the UK or sanctioned regions. <Link to="/disclosures">Disclosures</Link>
      </div>

      <Rules m={m} editing={editing} setEditing={setEditing} update={update} universe={universe} />

      {error && <div className="alert">Could not load indexes from Bankr: {error.message}</div>}
      {(!baskets || !stories.data) && !error && <div className="empty">Matching stories against live indexes on Base…</div>}

      <div className="feed">
        {visible.map(({ item, proposal }) => (
          <Card key={item.id} item={item} p={proposal} m={m} seedUsd={config.data?.seedFloorUsd.stocks ?? 100} blocked={blocked}
            onFix={update} onSkip={() => setSkipped((s) => [...s, item.id])} />
        ))}
      </div>

      {baskets && (
        <div className="feed-foot">
          <div>
            {skipped.length > 0 && <>{skipped.length} skipped · <button className="link" onClick={() => setSkipped([])}>show again</button> · </>}
            {off.length} {off.length === 1 ? 'story' : 'stories'} outside your interests
            {off.length > 0 && <> · <button className="link" onClick={() => setShowOff(!showOff)}>{showOff ? 'hide' : 'show'}</button></>}
          </div>
          {showOff && off.map(({ item, proposal }) => proposal.kind === 'off-interest' && (
            <div key={item.id}>“{item.headline}”{proposal.best && <> · {THEMES[proposal.best.theme].label}: follow it to get a proposal</>}</div>
          ))}
        </div>
      )}
    </>
  )
}

// ── Rules: a one-line summary that opens into the editor ────────────────────────────────────────────────────────
function Rules({ m, editing, setEditing, update, universe }: {
  m: Mandate; editing: boolean; setEditing: (v: boolean) => void; update: (patch: Partial<Mandate>) => void
  universe: { symbol: string; name: string }[]
}) {
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  return (
    <div className="rules">
      <div className="rules-sum">
        <span><span className="k">Following</span> {m.interests.map((t) => THEMES[t].label).join(', ') || 'nothing yet'}</span>
        <span><span className="k">Never</span> {m.exclude.map(ticker).join(', ') || '—'}</span>
        <span><span className="k">Max</span> {pct(m.maxWeightBps)} each</span>
        <span><span className="k">Bet</span> ${m.amountUsd}</span>
        <button className="btn sm" onClick={() => setEditing(!editing)} aria-expanded={editing}>{editing ? 'Done' : 'Edit rules'}</button>
      </div>
      {editing && (
        <div className="rules-edit">
          <div className="lbl">Interests</div>
          <div className="chips">
            {THEME_IDS.map((t) => (
              <button key={t} className={`chip ${m.interests.includes(t) ? 'on' : ''}`} aria-pressed={m.interests.includes(t)}
                onClick={() => update({ interests: toggle(m.interests, t) })}>{THEMES[t].label}</button>
            ))}
          </div>
          <div className="lbl">Never hold</div>
          <div className="chips">
            {universe.map((s) => (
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
            <button className="btn sm" onClick={() => update(DEFAULT_MANDATE)}>Reset</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Card: the story on the left, one action panel on the right ──────────────────────────────────────────────────
const HEAD: Record<Exclude<Proposal['kind'], 'off-interest'>, string> = {
  buy: 'Buy · an index fits', create: 'Create · no index fits yet', blocked: 'Blocked by your rules', 'no-exposure': 'Nothing to buy',
}

function Card({ item, p, m, seedUsd, blocked, onFix, onSkip }: {
  item: NewsItem; p: Proposal; m: Mandate; seedUsd: number; blocked: string | null
  onFix: (patch: Partial<Mandate>) => void; onSkip: () => void
}) {
  const [more, setMore] = useState(false)
  if (p.kind === 'off-interest') return null
  const stocks = Object.entries(item.signal.stocks).filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1])
  return (
    <article className={`card k-${p.kind}`}>
      <div className="story">
        <div className="meta">
          <span>
            {item.sample ? <span className="stamp">Sample</span> : <span className="src" data-testid="feed-source">{item.source.name}</span>}
            {' '}<time dateTime={item.publishedAt} title={new Date(item.publishedAt).toLocaleString()}>{ago(item.publishedAt)}</time>
            {' '}· <b>{THEMES[p.theme].label}</b> {p.p.toFixed(2)}
          </span>
          <button className="x" onClick={onSkip} aria-label="Skip this story" title="Skip">✕</button>
        </div>
        <h3 className="headline">{item.headline}</h3>
        <div className="chips tight">
          {stocks.length
            ? stocks.map(([s]) => <span key={s} className={`tag ${m.exclude.includes(s) ? 'no' : ''}`} title={m.exclude.includes(s) ? 'Excluded by your rules' : undefined}>{ticker(s)}</span>)
            : <span className="tag ghost">No listed stock</span>}
        </div>
        <p className={`summary ${more ? '' : 'clamp'}`}>{item.summary}</p>
        <div className="story-links">
          <button className="link small" onClick={() => setMore(!more)} aria-expanded={more}>{more ? 'Less ▾' : 'Fact & opinion ▸'}</button>
          {item.source.url && <a className="link small" href={item.source.url} target="_blank" rel="noopener noreferrer" data-testid="feed-read-source">Read at source ↗</a>}
        </div>
        {more && (
          <div className="why">
            {item.facts.map((f) => (
              <div key={f.text}>
                <span className="badge fact">Fact</span>{f.text}
                {f.quote && <> <q className="quote">{f.quote}</q></>}
                {f.cite && <> <a className="link small" href={f.cite} target="_blank" rel="noopener noreferrer">source</a></>}
              </div>
            ))}
            {item.opinions.map((o) => <div key={o}><span className="badge opinion">Opinion</span>{o} <span className="small">(Inphinity’s interpretation, written by an AI model)</span></div>)}
          </div>
        )}
      </div>

      <aside className="action">
        <div className="action-head">{HEAD[p.kind]}</div>
        <div className="action-body">
          {p.kind === 'buy' && <BuyAction p={p} m={m} blocked={blocked} />}
          {p.kind === 'create' && <CreateAction p={p} amountUsd={m.amountUsd} seedUsd={seedUsd} blocked={blocked} />}
          {p.kind === 'blocked' && (
            <>
              <div className="big">{p.title}</div>
              <div className="small">{p.reason}</div>
              <div className="cta">
                {p.fixes.map((f, i) => <button key={f.label} className={`btn block ${i === 0 ? 'solid' : ''}`} onClick={() => onFix(f.patch)}>{f.label}</button>)}
                {p.fixes.length === 0 && <div className="small">No rule change makes this fit.</div>}
              </div>
            </>
          )}
          {p.kind === 'no-exposure' && (
            <>
              <div className="big">No stock on Base</div>
              <div className="small">The story names no company whose tokenized stock an index can hold. Related to {THEMES[p.theme].label} (our assumption): {p.related.map(ticker).join(', ')}.</div>
              <div className="cta"><button className="btn block" onClick={onSkip}>Got it</button></div>
            </>
          )}
          {'skipped' in p && <SkippedList list={p.skipped} />}
        </div>
      </aside>
    </article>
  )
}

/** Where trading is off (src/lib/geo.ts), the action shows why instead of a button. */
function Unavailable({ where }: { where: string }) {
  return <div className="small" data-testid="feed-geo-blocked">Not available where you are ({where}). <Link to="/disclosures">Why</Link></div>
}

function BuyAction({ p, m, blocked }: { p: Extract<Proposal, { kind: 'buy' }>; m: Mandate; blocked: string | null }) {
  return (
    <>
      <div><span className="big">{p.index.symbol}</span> <span className="small">{p.index.name}</span></div>
      <div className="match"><span style={{ width: `${p.overlapBps / 100}%` }} /></div>
      <div className="small">{Math.round(p.overlapBps / 100)}% match with this story · fits your rules</div>
      <WeightBar w={p.index.weights} />
      <div className="cta">
        {blocked ? <Unavailable where={blocked} /> : <>
          <button className="btn solid block" onClick={() => navigate(`/index/${p.index.address}?buy=${m.amountUsd}`)}>Buy ${m.amountUsd} of {p.index.symbol}</button>
          <div className="small">One signature · no $100 creation minimum</div>
        </>}
      </div>
    </>
  )
}

function CreateAction({ p, amountUsd, seedUsd, blocked }: { p: Extract<Proposal, { kind: 'create' }>; amountUsd: number; seedUsd: number; blocked: string | null }) {
  const first = firstBuyFor(amountUsd, seedUsd)
  const q = new URLSearchParams({ basket: Object.entries(p.weights).map(([s, w]) => `${s}:${w}`).join(','), name: p.name, symbol: p.symbol, firstBuy: String(first) })
  return (
    <>
      <div className="big">{p.name}</div>
      <div className="small">Weighted by relevance to the story, within your cap</div>
      <WeightBar w={p.weights} />
      <div className="cta">
        {blocked ? <Unavailable where={blocked} /> : <>
          <button className="btn solid block" onClick={() => navigate(`/create?${q}`)}>Create with ${first}</button>
          <div className="small" data-testid="feed-seed-note">
            {amountUsd < seedUsd
              ? <>Your bet is ${amountUsd}, but a new index’s first buy must be worth at least ${seedUsd} (Bankr’s minimum). Pre-filled ${first} to leave room for fees; you can change it.</>
              : <>First buy at least ${seedUsd} · fee fixed for good</>}
          </div>
        </>}
      </div>
    </>
  )
}

function SkippedList({ list }: { list: Skipped[] }) {
  const [open, setOpen] = useState(false)
  if (!list.length) return null
  return (
    <div className="small">
      <button className="link small" onClick={() => setOpen(!open)} aria-expanded={open}>
        {list.length} {list.length === 1 ? 'index' : 'indexes'} not offered {open ? '▾' : '▸'}
      </button>
      {open && list.map((s) => <div key={s.index.address}><b>{s.index.symbol}</b> ({pct(s.overlapBps)} match) {s.reasons.join(' and ')}.</div>)}
    </div>
  )
}

/** Stacked bar of a basket with the ticker and weight inside each wide-enough segment. */
function WeightBar({ w }: { w: Weights }) {
  return (
    <div className="wstack">
      {sorted(w).map(([s, v], i) => (
        <span key={s} className={i % 2 ? 'alt' : ''} style={{ flexGrow: v }} title={`${ticker(s)} ${pct(v)}`}>
          {v >= 1200 && <>{ticker(s)} <i>{pct(v)}</i></>}
        </span>
      ))}
    </div>
  )
}
