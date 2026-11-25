import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useCreateConfig, useIndexBaskets, useStockComponents } from '../hooks/bankr'
import { Link, navigate } from '../lib/router'
import { useEligibility } from '../lib/compliance'
import { ago, ticker } from '../lib/format'
import {
  DEFAULT_MANDATE, STOCK_THRESHOLD, THEMES, THEME_IDS, UNIVERSE, explainBasket, firstBuyFor, propose, shortName,
  type AiPick, type ThemeId, type Mandate, type Proposal, type Signal, type Skipped, type Weights,
} from '../lib/mandate'
import { SAMPLE_NEWS, type NewsItem } from '../lib/news'
import { similarity } from '../lib/dedupe'
import { applyPick, mandateKey } from '../lib/recommend'
import { FEED_TABS, capDominant, ctaPlan, diversify, freshness, openTab, storyExposureBps, tabOf, type Cta, type FeedTab } from '../lib/feed-order'
import type { FeedResponse } from '../../api/feed'
import type { PicksResponse } from '../../api/recommend'

const STORE = 'inphinity.mandate.v1'
const TAB_LABEL: Record<FeedTab, string> = { move: 'Moves', maybe: 'Maybe', news: 'News' }
const TAB_NOTE: Record<FeedTab, string> = {
  move: 'Stories with a move that fits your rules: buy an index that holds the story, or create one.',
  maybe: 'A move exists, but it’s a close call, a loose fit, or needs one change to your rules.',
  news: 'Worth knowing, with nothing to do: the AI chose to skip, no rule change fits, or no stock on Base.',
}
const TAB_EMPTY: Record<FeedTab, string> = {
  move: 'No story has a clear move under your rules right now. Check Maybe, or follow more themes.',
  maybe: 'Nothing here right now.',
  news: 'Nothing here right now.',
}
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
      return { items: SAMPLE_NEWS.map((s) => ({ ...s, taggedBy: 'sample' })), tagger: 'sample', source: 'sample', note: 'no server', updatedAt: null, generatedAt: new Date().toISOString() }
    },
    staleTime: 5 * 60_000,
  })
}

/**
 * AI picks for the real stories under these rules (api/recommend.ts). Cached by the CDN per rule set; `v` refetches
 * when new stories arrive. Without picks (samples, no server, failure) the cards follow the rules.
 */
function usePicks(m: Mandate, feed: FeedResponse | undefined) {
  const key = mandateKey(m)
  return useQuery({
    queryKey: ['picks', key, feed?.updatedAt],
    enabled: feed?.source === 'ingest',
    queryFn: async (): Promise<PicksResponse | null> => {
      // The server answers only for the stories version it holds: when ours is behind (the feed is cached a little
      // longer), it says which one, and we ask once more with it. When it's busy, we wait as told (twice at most).
      let v = feed?.updatedAt ?? ''
      let last: PicksResponse | null = null
      for (let tries = 0, waits = 0; tries < 4; tries++) {
        try {
          const res = await fetch(`/api/recommend?m=${key}&v=${encodeURIComponent(v)}`)
          if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return last
          last = (await res.json()) as PicksResponse
        } catch { return last /* the rules decide */ }
        if (last.version !== undefined && last.version !== v && tries === 0) { v = last.version; continue }
        if (last.retryAfterMs && waits++ < 2) { await new Promise((r) => setTimeout(r, Math.min(Math.max(last!.retryAfterMs!, 6_000), 20_000))); continue }
        return last
      }
      return last
    },
    staleTime: 10 * 60_000,
    retry: false,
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
  const [showMore, setShowMore] = useState(false)
  const [picked, setTab] = useState<FeedTab | null>(null)
  const { baskets, error } = useIndexBaskets()
  const stories = useStories()
  const { blocked } = useEligibility()
  const config = useCreateConfig()
  const universe = useUniverse()
  const real = stories.data?.source === 'ingest'
  const picks = usePicks(m, stories.data)

  const update = (patch: Partial<Mandate>) => setM((prev) => { const next = { ...prev, ...patch }; saveMandate(next); return next })

  const cards = useMemo(
    () => (baskets && stories.data
      ? stories.data.items.map((item) => ({
        item,
        // The AI's pick among the options that keep the rules, re-checked by code; the rules' own proposal otherwise.
        proposal: picks.data ? applyPick(picks.data.picks[item.id], item.signal, m, baskets, item.topic) : propose(item.signal, m, baskets, { topic: item.topic }),
      }))
      : []),
    [baskets, stories.data, picks.data, m],
  )
  // Newest first, interleaved so one source can't fill the screen (src/lib/feed-order.ts); then how loud each move is.
  const ordered = diversify(cards.filter((c) => c.proposal.kind !== 'off-interest' && !skipped.includes(c.item.id)), {
    source: (c) => c.item.source.name, company: (c) => c.item.symbol, time: (c) => Date.parse(c.item.publishedAt) || 0,
  })
  // Three tabs (DECISIONS §22): cards with a move to make, quieter moves, and news with nothing to do.
  const cta = ({ item, proposal: p }: (typeof cards)[number]) => ({
    kind: p.kind,
    index: p.kind === 'buy' ? p.index.address : undefined,
    confidence: 'ai' in p ? p.ai?.confidence : undefined,
    exposureBps: p.kind === 'buy' ? storyExposureBps(p.index.weights, item.signal) : undefined,
    fixes: p.kind === 'blocked' ? p.fixes.length : undefined,
  })
  const byTab = Object.fromEntries(FEED_TABS.map((t) => [t, ordered.filter((c) => tabOf(cta(c)) === t)])) as Record<FeedTab, typeof ordered>
  const counts = Object.fromEntries(FEED_TABS.map((t) => [t, byTab[t].length])) as Record<FeedTab, number>
  const tab = openTab(counts, picked)
  // Too few other sources to interleave: the extra cards from the dominant one wait behind "N more from …".
  const { shown, more } = capDominant(byTab[tab], (c) => c.item.source.name)
  const visible = [...shown, ...(showMore ? more : [])]
  const moreSources = [...new Set(more.map((c) => c.item.source.name))]
  const ctas = ctaPlan(visible.map(cta))
  const fresh = real ? freshness(stories.data?.updatedAt) : undefined
  const off = cards.filter((c) => c.proposal.kind === 'off-interest')

  return (
    <>
      <div className="page-top">
        <h2 className="title">Feed</h2>
        <div className="sub">News on what you follow. Every story ends in one move that keeps to your rules.</div>
      </div>
      {fresh && (
        <div className={fresh.stale ? 'alert' : 'small'} data-testid="feed-freshness">
          {fresh.text}.{fresh.stale && <> The news may be out of date: new stories haven’t arrived for over a day.</>}
        </div>
      )}

      <div className="stick">
        <Rules m={m} editing={editing} setEditing={setEditing} update={update} universe={universe} />
        {baskets && stories.data && (
          <div className="seg feed-tabs" role="tablist" data-testid="feed-tabs">
            {FEED_TABS.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} data-testid={`feed-tab-${t}`}
                onClick={() => { setTab(t); setShowMore(false) }}>{TAB_LABEL[t]} <span className="feed-tab-n">{counts[t]}</span></button>
            ))}
          </div>
        )}
      </div>

      {error && <div className="alert">Could not load indexes from Bankr: {error.message}</div>}
      {(!baskets || !stories.data) && !error && <div className="empty">Matching stories against live indexes on Base…</div>}
      {real && picks.isLoading && <div className="small" data-testid="feed-ai-loading">The AI is choosing a move for each story under your rules…</div>}
      {picks.data?.note && <div className="small" data-testid="feed-ai-note">{picks.data.note}</div>}

      {baskets && stories.data && (
        <>
          <div className="small" data-testid="feed-tab-note">{TAB_NOTE[tab]}</div>
          {counts[tab] === 0 && <div className="empty" data-testid="feed-tab-empty">{TAB_EMPTY[tab]}</div>}
        </>
      )}
      <div className="feed">
        {visible.map(({ item, proposal }, i) => (
          <Card key={item.id} item={item} p={proposal} cta={ctas[i]} m={m} seedUsd={config.data?.seedFloorUsd.stocks ?? 100} blocked={blocked}
            onFix={update} onSkip={() => setSkipped((s) => [...s, item.id])} />
        ))}
      </div>
      {more.length > 0 && !showMore && (
        <div className="feed-foot" data-testid="feed-more">
          <button className="link" onClick={() => setShowMore(true)}>
            {more.length} more {more.length === 1 ? 'story' : 'stories'} from {moreSources.join(', ')}
          </button>{' '}· held back so one source doesn’t fill the page
        </div>
      )}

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

      {/* The disclaimer sits under the feed (design/DESIGN.md); its wording is unchanged. */}
      <div className="mock" data-testid="feed-banner">
        {real
          ? <>Stories from SEC filings and company newsrooms, summarised and tagged by AI models through Bankr; summaries can be wrong, so check the source. On each card an AI picks one move from the options that keep your rules; your never-hold list and cap are enforced by code, whatever the AI says.</>
          : <><span className="stamp">Mock-up</span> Sample stories, not real news. Tags are hand-written.</>}
        {' '}Indexes and matches are live from Base. Not advice; no company or issuer endorses Inphinity.
        {' '}Not available to US persons or in the US, the UK or sanctioned regions. <Link to="/disclosures">Disclosures</Link>
      </div>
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
            <div>
              <span className="lbl" id="cap-label">Max per company</span>
              <div className="chips tight" role="radiogroup" aria-labelledby="cap-label">
                {[...new Set([...CAPS, m.maxWeightBps])].sort((x, y) => x - y).map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={m.maxWeightBps === c} data-testid={`cap-${c}`}
                    className={`chip ${m.maxWeightBps === c ? 'on' : ''}`} onClick={() => update({ maxWeightBps: c })}>{pct(c)}</button>
                ))}
              </div>
            </div>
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
  pass: 'No move suggested',
}

function Card({ item, p, cta, m, seedUsd, blocked, onFix, onSkip }: {
  item: NewsItem; p: Proposal; cta: Cta; m: Mandate; seedUsd: number; blocked: string | null
  onFix: (patch: Partial<Mandate>) => void; onSkip: () => void
}) {
  const [more, setMore] = useState(false)
  if (p.kind === 'off-interest') return null
  const stocks = Object.entries(item.signal.stocks).filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1])
  return (
    <article className={`card k-${cta.level === 'weak' && (p.kind === 'buy' || p.kind === 'create') ? 'pass' : p.kind}`} data-cta={cta.level}>
      <div className="story">
        <div className="meta">
          <span>
            {item.sample ? <span className="stamp">Sample</span> : <span className="src" data-testid="feed-source">{item.source.name}</span>}
            {' '}<time dateTime={item.publishedAt} title={new Date(item.publishedAt).toLocaleString()}>{ago(item.publishedAt)}</time>
            {' '}· <b data-testid="feed-theme">{THEMES[p.theme].label}</b>
          </span>
          <button className="x" onClick={onSkip} aria-label="Skip this story" title="Skip">✕</button>
        </div>
        <h3 className="headline">{item.headline}</h3>
        <div className="chips tight">
          {stocks.length
            ? stocks.map(([s]) => <span key={s} className={`tag ${m.exclude.includes(s) ? 'no' : ''}`} title={m.exclude.includes(s) ? `${nameOf(s)}: excluded by your rules` : nameOf(s)}>{ticker(s)}</span>)
            : <span className="tag ghost">No listed stock</span>}
        </div>
        <p className={`summary ${more ? '' : 'clamp'}`}>{item.summary}</p>
        <div className="story-links">
          <button className="link small" onClick={() => setMore(!more)} aria-expanded={more}>{more ? 'Less ▾' : 'Facts & our read ▸'}</button>
          {item.source.url && <a className="link small" href={item.source.url} target="_blank" rel="noopener noreferrer" data-testid="feed-read-source">Read at source ↗</a>}
        </div>
        {more && (
          <div className="why">
            <section>
              <h4 className="why-h">What the source says</h4>
              <ul className="facts">
                {item.facts.map((f) => (
                  <li key={f.text}>
                    {/* When the restatement is near the quote, show the source's own words once. */}
                    {!(f.quote && similarity(f.text, f.quote) >= 0.5) && <p>{f.text}</p>}
                    {f.quote && (
                      <blockquote className="quote">
                        “{f.quote}”{f.cite && <> <a href={f.cite} target="_blank" rel="noopener noreferrer">source ↗</a></>}
                      </blockquote>
                    )}
                  </li>
                ))}
              </ul>
            </section>
            {item.opinions.length > 0 && (
              <section className="opinions">
                <h4 className="why-h">Our read <span>· interpretation written by an AI model, not advice</span></h4>
                <ul className="facts">{item.opinions.map((o) => <li key={o}><p>{o}</p></li>)}</ul>
              </section>
            )}
          </div>
        )}
      </div>

      <aside className="action">
        <div className="action-head">{cta.level === 'weak' && (p.kind === 'buy' || p.kind === 'create') ? 'Worth knowing' : HEAD[p.kind]}{'ai' in p && p.ai && <span className="ai-tag" title="Picked by an AI model from options that keep your rules">AI pick</span>}</div>
        <div className="action-body">
          {p.kind === 'buy' && <BuyAction p={p} cta={cta} m={m} signal={item.signal} blocked={blocked} />}
          {p.kind === 'create' && <CreateAction p={p} cta={cta} m={m} signal={item.signal} seedUsd={seedUsd} blocked={blocked} />}
          {p.kind === 'blocked' && (
            <>
              <div className="big">{p.title}</div>
              <div className="small">{p.reason}</div>
              <div className="cta">
                {p.fixes.map((f, i) => <button key={f.label} className={`btn block ${i === 0 ? 'signal' : ''}`} onClick={() => onFix(f.patch)}>{f.label}</button>)}
                {p.fixes.length === 0 && <div className="small">No rule change makes this fit.</div>}
                {!blocked && <BuildAround signal={item.signal} m={m} theme={p.theme} />}
                <button className="btn block" onClick={onSkip}>Keep my rules, skip this one</button>
              </div>
            </>
          )}
          {p.kind === 'pass' && (
            <>
              <div className="big">Worth knowing, not buying</div>
              <AiLine ai={p.ai} lead="The AI chose to do nothing for this story" />
              <div className="cta">
                <button className="btn block" onClick={onSkip}>Got it</button>
                {!blocked && <BuildAround signal={item.signal} m={m} theme={p.theme} />}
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

/** How sure the AI was and what came second, in words. */
function AiLine({ ai, lead }: { ai: AiPick; lead: string }) {
  const sure = ai.confidence >= 0.8 ? 'fairly sure' : ai.confidence >= 0.55 ? 'leaning this way, not certain' : 'only just, it was a close call'
  return (
    <p className="ai-line" data-testid="feed-ai-line">
      {lead}, out of {ai.options} choices that keep your rules. How sure: {sure}.
      {ai.runnerUp && <> Second choice: {ai.runnerUp}.</>}
    </p>
  )
}

/** Where trading is off (src/lib/geo.ts), the action shows why instead of a button. */
function Unavailable({ where }: { where: string }) {
  return <div className="small" data-testid="feed-geo-blocked">Not available where you are ({where}). <Link to="/disclosures">Why</Link></div>
}

/** The story's one company, when only one passes the tagger threshold and the never-hold list (else undefined). */
function onlyCompany(signal: Signal, m: Mandate): string | undefined {
  const allowed = Object.entries(signal.stocks).filter(([s, v]) => v >= STOCK_THRESHOLD && !m.exclude.includes(s)).map(([s]) => s)
  return allowed.length === 1 ? allowed[0] : undefined
}

/**
 * A one-company story can't be a new index on its own (Bankr needs 2–20 names), so the AI never offers one. This
 * link starts Create with that company and leaves the second name to the user. The theme's related names are shown
 * only as a labelled assumption, never pre-selected (DECISIONS §9: don't stretch a story to names it doesn't mention).
 */
function BuildAround({ signal, m, theme }: { signal: Signal; m: Mandate; theme: ThemeId }) {
  const only = onlyCompany(signal, m)
  if (!only) return null
  const related = THEMES[theme].related.filter((s) => s !== only && !m.exclude.includes(s))
  return (
    <div className="small" data-testid="feed-build-around">
      <Link className="link" to={`/create?with=${encodeURIComponent(only)}`}>Or build your own index around {shortName(only)} →</Link>
      {' '}You choose at least one more company.
      {related.length > 0 && <> Related to {THEMES[theme].label} (our assumption, not named in this story): {related.map(ticker).join(', ')}.</>}
    </div>
  )
}

/**
 * Why a move is shown quietly (src/lib/feed-order.ts ctaPlan): a close call, or an index that holds little of the
 * story's companies. Plain facts, not advice.
 */
function WeakNote({ cta, p, signal, m }: { cta: Cta; p: Extract<Proposal, { kind: 'buy' | 'create' }>; signal: Signal; m: Mandate }) {
  if (cta.level !== 'weak') return null
  const only = onlyCompany(signal, m)
  if (only && p.kind === 'buy') {
    return (
      <p className="small" data-testid="feed-weak-note">
        This story is only about {shortName(only)}, and a new index needs at least two companies, so the choices were existing indexes that hold it.
        {cta.why === 'low-exposure' ? <> {p.index.symbol} has only {pct(storyExposureBps(p.index.weights, signal))} in it, so it’s a loose fit.</> : <> The AI found it a close call, so we’re not putting a buy up front.</>}
      </p>
    )
  }
  if (cta.why === 'low-exposure' && p.kind === 'buy') {
    return <p className="small" data-testid="feed-weak-note">{p.index.symbol} has only {pct(storyExposureBps(p.index.weights, signal))} in the companies this story is about, so it’s a loose fit for this news.</p>
  }
  return <p className="small" data-testid="feed-weak-note">The AI found this a close call, so we’re not putting a move up front.</p>
}

function BuyAction({ p, cta, m, signal, blocked }: { p: Extract<Proposal, { kind: 'buy' }>; cta: Cta; m: Mandate; signal: Signal; blocked: string | null }) {
  if (cta.level !== 'strong') {
    return (
      <>
        {cta.level === 'weak'
          ? <WeakNote cta={cta} p={p} signal={signal} m={m} />
          : <p className="small" data-testid="feed-repeat-note"><b>{p.index.symbol}</b> again: it’s the closest fit within your rules for several stories here, so it appears more than once.</p>}
        <WeightBar w={p.index.weights} />
        <WhyStocks weights={p.index.weights} signal={signal} m={m} mode="buy" indexSymbol={p.index.symbol} ai={p.ai} />
        <div className="cta">
          {blocked ? <Unavailable where={blocked} /> : (
            <Link className="link small" data-testid="feed-secondary" to={`/index/${p.index.address}`}>
              {cta.level === 'weak' ? <>If you still want exposure: {p.index.symbol} →</> : <>See {p.index.symbol} →</>}
            </Link>
          )}
          {!blocked && <BuildAround signal={signal} m={m} theme={p.theme} />}
        </div>
      </>
    )
  }
  return (
    <>
      <div><span className="big">{p.index.symbol}</span> <span className="small">{p.index.name}</span></div>
      <div className="match"><span style={{ width: `${p.overlapBps / 100}%` }} /></div>
      <WeightBar w={p.index.weights} />
      <WhyStocks weights={p.index.weights} signal={signal} m={m} mode="buy" indexSymbol={p.index.symbol} ai={p.ai} />
      <div className="cta">
        {blocked ? <Unavailable where={blocked} /> : <>
          <button className="btn signal block" onClick={() => navigate(`/index/${p.index.address}?buy=${m.amountUsd}`)}>Buy ${m.amountUsd} of {p.index.symbol}</button>
          <div className="small">One signature · no $100 creation minimum</div>
          <BuildAround signal={signal} m={m} theme={p.theme} />
        </>}
      </div>
    </>
  )
}

function CreateAction({ p, cta, m, signal, seedUsd, blocked }: {
  p: Extract<Proposal, { kind: 'create' }>; cta: Cta; m: Mandate; signal: Signal; seedUsd: number; blocked: string | null
}) {
  const first = firstBuyFor(m.amountUsd, seedUsd)
  const q = new URLSearchParams({ basket: Object.entries(p.weights).map(([s, w]) => `${s}:${w}`).join(','), name: p.name, symbol: p.symbol, firstBuy: String(first) })
  if (cta.level === 'weak') {
    return (
      <>
        <WeakNote cta={cta} p={p} signal={signal} m={m} />
        <WeightBar w={p.weights} />
        <WhyStocks weights={p.weights} signal={signal} m={m} mode="create" ai={p.ai} />
        <div className="cta">
          {blocked ? <Unavailable where={blocked} /> : (
            <Link className="link small" data-testid="feed-secondary" to={`/create?${q}`}>If you still want exposure: build “{p.name}” →</Link>
          )}
        </div>
      </>
    )
  }
  return (
    <>
      <div className="big">{p.name}</div>
      <WeightBar w={p.weights} />
      <WhyStocks weights={p.weights} signal={signal} m={m} mode="create" ai={p.ai} />
      <div className="cta">
        {blocked ? <Unavailable where={blocked} /> : <>
          <button className="btn signal block" onClick={() => navigate(`/create?${q}`)}>Create with ${first}</button>
          <div className="small" data-testid="feed-seed-note"
            title={`Bankr requires a first buy of at least $${seedUsd} for a new index; the extra 5% covers fees. You can change it on the next page.`}>
            {m.amountUsd < seedUsd ? <>Bankr’s minimum for a new index is ${seedUsd} (your bet: ${m.amountUsd})</> : <>First buy at least ${seedUsd}</>}
          </div>
        </>}
      </div>
    </>
  )
}

/** Everyday company names for sentences ("Micron", not "MUc" or "Micron Technology"). */
const NAMES: Record<string, string> = Object.fromEntries(UNIVERSE.map((u) => [u.symbol, u.name.replace(/ (Technology|Platforms)$/, '')]))
const nameOf = (symbol: string) => NAMES[symbol] ?? ticker(symbol)

/** "A", "A and B", "A, B and C", with each name in bold. */
function Names({ list }: { list: string[] }) {
  return <>{list.map((s, i) => <span key={s}>{i > 0 && (i === list.length - 1 ? ' and ' : ', ')}<b>{nameOf(s)}</b></span>)}</>
}

/** A story counts as being "about" a company from this tagger probability; below it, the company "plays a part". */
const CENTRAL = 0.85

/**
 * Why these stocks, in plain sentences, from plain code (explainBasket): which companies the story is about and which
 * only play a part, where the user's cap or never-hold list shaped the basket, and what was left out. The weights
 * themselves are in the bar above.
 */
function WhyStocks({ weights, signal, m, mode, indexSymbol, ai }: { weights: Weights; signal: Signal; m: Mandate; mode: 'create' | 'buy'; indexSymbol?: string; ai?: AiPick }) {
  const { rows, excluded, weak, missing } = explainBasket(weights, signal, m)
  const central = rows.filter((r) => r.relevance >= CENTRAL).map((r) => r.symbol)
  const partial = rows.filter((r) => r.relevance >= STOCK_THRESHOLD && r.relevance < CENTRAL).map((r) => r.symbol)
  const capped = rows.filter((r) => r.capped).map((r) => r.symbol)
  const even = rows.length > 1 && rows.every((r) => r.weightBps === rows[0].weightBps)
  // For an existing index: how much of it is in the story's companies.
  const inIndexBps = rows.filter((r) => r.relevance >= STOCK_THRESHOLD).reduce((a, r) => a + r.weightBps, 0)
  const s = (list: string[], one: string, many: string) => (list.length === 1 ? one : many)
  return (
    <div className="whystocks" data-testid="feed-why-stocks">
      <div className="why-h">{mode === 'create' ? 'Why these stocks' : 'Why this index'}</div>
      {mode === 'create' ? (
        even ? (
          // Equal weights (usually the cap at work): say so instead of "biggest share".
          <p>
            {central.length > 0 && <>This story is about <Names list={central} />{partial.length > 0 ? <>, and <Names list={partial} /> {s(partial, 'plays', 'play')} a part</> : null}. </>}
            {capped.length > 0 ? <>With your {pct(m.maxWeightBps)} limit per company, {rows.length === 2 ? 'the two' : `all ${rows.length}`} split the index evenly.</> : <>They split the index evenly.</>}
          </p>
        ) : (
          <>
            {central.length > 0 && <p>This story is about <Names list={central} />, so {s(central, 'it gets', 'they get')} the biggest share.</p>}
            {partial.length > 0 && <p><Names list={partial} /> {s(partial, 'plays', 'play')} a smaller part, so {s(partial, 'it gets', 'they get')} less.</p>}
            {capped.length > 0 && <p>You asked for no more than {pct(m.maxWeightBps)} in any one company, so <Names list={capped} /> {s(capped, 'stops', 'stop')} there.</p>}
          </>
        )
      ) : (
        <>
          <p>
            <b>{indexSymbol}</b> already holds <Names list={[...central, ...partial]} />
            {central.length > 0 && partial.length > 0 ? <>, the companies in this story</> : <>, which this story is about</>}
            {inIndexBps < 10_000 && <> ({pct(inIndexBps)} of the index)</>}.
            {missing.length > 0 ? <> It doesn’t hold <Names list={missing} />, but it’s the closest fit that follows your rules.</> : <> It also follows your rules.</>}
          </p>
          {inIndexBps < 10_000 && <p>The other {pct(10_000 - inIndexBps)} is in companies outside this story, so you get the story plus a broader mix.</p>}
        </>
      )}
      {excluded.length > 0 && <p>We left out <Names list={excluded} />: {s(excluded, 'it’s', 'they’re')} on your never-hold list.</p>}
      {weak.length > 0 && <p><Names list={weak} /> only {s(weak, 'comes', 'come')} up in passing, so {s(weak, 'it isn’t', 'they aren’t')} included.</p>}
      {ai && <AiLine ai={ai} lead={mode === 'buy' ? 'The AI chose this index' : 'The AI chose a new index'} />}
    </div>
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
        <span key={s} className={i % 2 ? 'alt' : ''} style={{ flexGrow: v }} title={`${nameOf(s)} (${ticker(s)}) ${pct(v)}`}>
          {v >= 1200 && <>{ticker(s)} <i>{pct(v)}</i></>}
        </span>
      ))}
    </div>
  )
}
