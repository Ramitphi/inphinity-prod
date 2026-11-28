import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useCreateConfig, useIndexBaskets, useStockComponents } from '../hooks/bankr'
import { Link, navigate } from '../lib/router'
import { track } from '../lib/analytics'
import { useEligibility } from '../lib/compliance'
import { ago, ticker } from '../lib/format'
import {
  DEFAULT_MANDATE, STOCK_THRESHOLD, THEMES, THEME_IDS, UNIVERSE, firstBuyFor, propose,
  type AiPick, type Fix, type Mandate, type Proposal, type Signal, type Weights,
} from '../lib/mandate'
import { SAMPLE_NEWS, type NewsItem } from '../lib/news'
import { applyPick, mandateKey } from '../lib/recommend'
import { FEED_TABS, capDominant, ctaPlan, diversify, freshness, openTab, storyExposureBps, tabOf, type Cta, type FeedTab } from '../lib/feed-order'
import type { FeedResponse } from '../../api/feed'
import type { PicksResponse } from '../../api/recommend'

const STORE = 'inphinity.mandate.v1'
const TAB_LABEL: Record<FeedTab, string> = { move: 'Moves', maybe: 'Maybe', news: 'News' }
const TAB_EMPTY: Record<FeedTab, string> = {
  move: 'No clear move right now. Check Maybe, or follow more themes.',
  maybe: 'Nothing here right now.',
  news: 'Nothing here right now.',
}
const CAPS = [2000, 2500, 3000, 3500, 4000, 5000]
const BETS = [25, 50, 100]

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

  /** A rule change made from a card ("Raise the cap to 50%"): what it was before, so one tap undoes it. */
  const [undo, setUndo] = useState<{ prev: Mandate; text: string; key: keyof Mandate; tab: FeedTab | null } | null>(null)
  const apply = (patch: Partial<Mandate>) => setM((prev) => { const next = { ...prev, ...patch }; saveMandate(next); return next })
  const update = (patch: Partial<Mandate>) => { setUndo(null); apply(patch); track('feed_rules_changed', { rule: Object.keys(patch)[0] }) }
  const fix = (f: Fix) => {
    track('feed_move_clicked', { move: 'fix', tab: picked })
    const cap = f.patch.maxWeightBps
    setUndo({ prev: m, key: cap ? 'maxWeightBps' : 'exclude', tab: picked, text: cap ? `Your cap is now ${pct(cap)}.` : 'Your never-hold list changed.' })
    apply(f.patch)
    setTab(null) // the story has moved: open the first tab that has something, which is Moves when the fix worked
  }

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
  const lastSkipped = cards.find((c) => c.item.id === skipped[skipped.length - 1])

  return (
    <>
      <div className="page-top">
        <h2 className="title">Feed</h2>
        {fresh && !fresh.stale && <div className="sub" data-testid="feed-freshness">{fresh.text}</div>}
      </div>
      {fresh?.stale && (
        <div className="alert" data-testid="feed-freshness">{fresh.text}. The news may be out of date: new stories haven’t arrived for over a day.</div>
      )}

      <div className="stick">
        <Rules m={m} editing={editing} setEditing={setEditing} update={update} universe={universe} flash={undo?.key} />
        {baskets && stories.data && (
          <div className="seg feed-tabs" role="tablist" data-testid="feed-tabs">
            {FEED_TABS.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} data-testid={`feed-tab-${t}`}
                onClick={() => { setTab(t); setShowMore(false); setUndo(null); track('feed_tab_viewed', { tab: t }) }}>{TAB_LABEL[t]} <span className="feed-tab-n">{counts[t]}</span></button>
            ))}
          </div>
        )}
      </div>

      {undo && (
        <div className="toast" role="status" data-testid="feed-undo">
          <span>■ {undo.text}</span>
          <button className="btn sm" onClick={() => { setM(undo.prev); saveMandate(undo.prev); setUndo(null); setTab(undo.tab) }}>Undo</button>
        </div>
      )}
      {error && <div className="alert">Could not load indexes from Bankr: {error.message}</div>}
      {(!baskets || !stories.data) && !error && <div className="empty">Loading stories…</div>}
      {real && picks.isLoading && <div className="small" data-testid="feed-ai-loading">AI is picking a move for each story…</div>}
      {picks.data?.note && <div className="small" data-testid="feed-ai-note">{picks.data.note}</div>}
      {baskets && stories.data && counts[tab] === 0 && <div className="empty" data-testid="feed-tab-empty">{TAB_EMPTY[tab]}</div>}

      <div className="feed">
        {visible.map(({ item, proposal }, i) => (
          <Card key={item.id} item={item} p={proposal} cta={ctas[i]} m={m} seedUsd={config.data?.seedFloorUsd.stocks ?? 100} blocked={blocked}
            onFix={fix} onSkip={() => setSkipped((s) => [...s, item.id])} />
        ))}
      </div>
      {more.length > 0 && !showMore && (
        <div className="feed-foot" data-testid="feed-more">
          <button className="link" onClick={() => setShowMore(true)}>
            {more.length} more from {moreSources.join(', ')}
          </button>
        </div>
      )}

      {lastSkipped && (
        <div className="skiprow" data-testid="feed-skipped">
          <span className="skiprow-t">Skipped: {lastSkipped.item.headline}</span>
          <span className="skiprow-a">
            {skipped.length > 1 && <button className="link" onClick={() => setSkipped([])}>Show all {skipped.length}</button>}
            <button className="chip" data-testid="feed-skip-undo" onClick={() => setSkipped((s) => s.filter((id) => id !== lastSkipped.item.id))}>Undo</button>
          </span>
        </div>
      )}
      {baskets && off.length > 0 && (
        <div className="feed-foot">
          <div>
            {off.length} {off.length === 1 ? 'story' : 'stories'} outside what you follow
            {' '}· <button className="link" onClick={() => setShowOff(!showOff)}>{showOff ? 'hide' : 'show'}</button>
          </div>
          {showOff && off.map(({ item, proposal }) => proposal.kind === 'off-interest' && (
            <div key={item.id}>“{item.headline}”{proposal.best && <> · {THEMES[proposal.best.theme].label}</>}</div>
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

// ── Rules: a strip of four answers that opens into four questions ───────────────────────────────────────────────
function Rules({ m, editing, setEditing, update, universe, flash }: {
  m: Mandate; editing: boolean; setEditing: (v: boolean) => void; update: (patch: Partial<Mandate>) => void
  universe: { symbol: string; name: string }[]; flash?: keyof Mandate
}) {
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const themes = m.interests.map((t) => THEMES[t].label)
  return (
    <div className="rules">
      <div className="rules-sum">
        <div className="rule wide">
          <span className="k">You follow</span>
          <span className="rule-tags">{themes.length ? themes.map((t) => <span key={t} className="tag ink">{t}</span>) : <span className="v">—</span>}</span>
        </div>
        <div className={`rule ${flash === 'exclude' ? 'flash' : ''}`}><span className="k">Never hold</span><span className={`v ${m.exclude.length ? 'no' : ''}`}>{m.exclude.map(ticker).join(' ') || '—'}</span></div>
        <div className={`rule ${flash === 'maxWeightBps' ? 'flash' : ''}`}><span className="k">Most in one stock</span><span className="v" data-testid="rule-cap">{pct(m.maxWeightBps)}</span></div>
        <div className="rule"><span className="k">Each bet</span><span className="v">${m.amountUsd}</span></div>
        {/* On a phone the four cells fold into this one line. */}
        <div className="rules-mini">{themes.length} {themes.length === 1 ? 'theme' : 'themes'} · max {pct(m.maxWeightBps)} · ${m.amountUsd}</div>
        <button className={`btn sm ${editing ? 'solid' : ''}`} data-testid="rules-edit" onClick={() => setEditing(!editing)} aria-expanded={editing}>{editing ? 'Done' : 'Edit rules'}</button>
      </div>
      {editing && (
        <div className="rules-edit">
          <div className="rq">
            <div className="rq-h">What do you follow?</div>
            <div className="chips">
              {THEME_IDS.map((t) => (
                <button key={t} className={`chip ${m.interests.includes(t) ? 'on' : ''}`} aria-pressed={m.interests.includes(t)}
                  onClick={() => update({ interests: toggle(m.interests, t) })}>{THEMES[t].label}</button>
              ))}
            </div>
          </div>
          <div className="rq grid6">
            <div className="rq-h">Anything you never want to hold?</div>
            <div className="chips">
              {universe.map((s) => (
                <button key={s.symbol} className={`chip ${m.exclude.includes(s.symbol) ? 'on no' : ''}`} aria-pressed={m.exclude.includes(s.symbol)}
                  onClick={() => update({ exclude: toggle(m.exclude, s.symbol) })}>{ticker(s.symbol)}</button>
              ))}
            </div>
          </div>
          <div className="rq grid6">
            <div className="rq-h" id="cap-label">The most you want in one stock</div>
            <div className="chips" role="radiogroup" aria-labelledby="cap-label">
              {[...new Set([...CAPS, m.maxWeightBps])].sort((x, y) => x - y).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={m.maxWeightBps === c} data-testid={`cap-${c}`}
                  className={`chip ${m.maxWeightBps === c ? 'on' : ''}`} onClick={() => update({ maxWeightBps: c })}>{pct(c)}</button>
              ))}
            </div>
          </div>
          <div className="rq">
            <div className="rq-h" id="bet-label">How much is one bet?</div>
            <div className="chips" role="group" aria-labelledby="bet-label">
              {BETS.map((b) => (
                <button key={b} type="button" aria-pressed={m.amountUsd === b} data-testid={`bet-${b}`}
                  className={`chip ${m.amountUsd === b ? 'on' : ''}`} onClick={() => update({ amountUsd: b })}>${b}</button>
              ))}
              <input className="sel" inputMode="decimal" aria-label="Another amount, in USDC" value={m.amountUsd}
                onChange={(e) => { const v = Number(e.target.value.replace(/[^0-9.]/g, '')); if (Number.isFinite(v)) update({ amountUsd: v }) }} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Card: the story on the left; one number, one bar, one button on the right ───────────────────────────────────
/** Where trading is off (src/lib/geo.ts), the action shows why instead of a button. */
function Unavailable({ where }: { where: string }) {
  return <div className="small" data-testid="feed-geo-blocked">Not available where you are ({where}). <Link to="/disclosures">Why</Link></div>
}

/** Everyday company names for tooltips ("Micron", not "MUc" or "Micron Technology"). */
const NAMES: Record<string, string> = Object.fromEntries(UNIVERSE.map((u) => [u.symbol, u.name.replace(/ (Technology|Platforms)$/, '')]))
const nameOf = (symbol: string) => NAMES[symbol] ?? ticker(symbol)

/** The story's companies the rules allow: tagged at or above the threshold and not on the never-hold list. */
const storyStocks = (signal: Signal, m: Mandate) => Object.entries(signal.stocks).filter(([s, v]) => v >= STOCK_THRESHOLD && !m.exclude.includes(s)).map(([s]) => s)

/** How sure the AI was, as three squares and one or two words. */
function Sure({ ai }: { ai: AiPick }) {
  const n = ai.confidence >= 0.8 ? 3 : ai.confidence >= 0.55 ? 2 : 1
  const label = ['Close call', 'Likely', 'Clear'][n - 1]
  return (
    <span className="sure" data-testid="feed-sure" title={`Picked by an AI model from ${ai.options} options that keep your rules${ai.runnerUp ? `. Second choice: ${ai.runnerUp}` : ''}`}>
      {label} <span className="sq" role="img" aria-label={`AI confidence: ${label}`}>{[1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>
    </span>
  )
}

/** A basket as one bar: a segment per stock, as wide as its weight; the story's stocks are the ink segments. */
function StoryBar({ w, hot }: { w: Weights; hot: string[] }) {
  let plain = 0
  return (
    <div className="fbar" data-testid="feed-bar">
      {sorted(w).map(([s, v]) => {
        const on = hot.includes(s)
        return (
          <span key={s} className={on ? 'hot' : plain++ % 2 ? 'alt' : ''} style={{ flexGrow: v }} title={`${nameOf(s)} ${pct(v)}${on ? ', in this story' : ''}`}>
            {v >= 1400 && ticker(s)}
          </span>
        )
      })}
    </div>
  )
}

/** The cap as arithmetic you can see: `n` stocks at `capBps` each, and how full that makes the basket. */
function CapBar({ stocks, capBps }: { stocks: string[]; capBps: number }) {
  const each = Math.min(capBps, Math.floor(10_000 / stocks.length))
  const filled = Math.min(10_000, each * stocks.length)
  return (
    <div className="capbar">
      <div className="fbar">
        {stocks.map((s) => <span key={s} className="hot" style={{ flexGrow: each }}>{each >= 1400 && ticker(s)}</span>)}
        {filled < 10_000 && <span className="gap" style={{ flexGrow: 10_000 - filled }} />}
      </div>
      <b className={filled < 10_000 ? 'short' : ''}>{pct(filled)}</b>
    </div>
  )
}

function Stat({ n, children }: { n: string; children: ReactNode }) {
  return <div className="fstat"><b>{n}</b><span>{children}</span></div>
}

const plus = (list: string[]) => list.slice(0, 3).map(ticker).join(' + ') + (list.length > 3 ? ` + ${list.length - 3} more` : '')

/**
 * The two lines of a story: what the source says, and our read. Each shows two lines; when either is cut, "Read all"
 * opens both in full (and "Show less" closes them), so nothing ends in an ellipsis the reader can't get past.
 */
function Lines({ fact, read, url }: { fact: string; read?: string; url?: string }) {
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const ref = useRef<HTMLDListElement>(null)
  useLayoutEffect(() => {
    if (open || !ref.current) return
    setCut([...ref.current.querySelectorAll('dd')].some((d) => d.scrollHeight > d.clientHeight + 1))
  }, [fact, read, open])
  return (
    <>
      <dl className={`lines ${open ? 'open' : ''}`} ref={ref}>
        <dt>Source says</dt>
        <dd data-testid="feed-fact">{fact}</dd>
        {read && <><dt>Our read · AI</dt><dd className="read" data-testid="feed-read">{read}</dd></>}
      </dl>
      <div className="story-acts">
        {(cut || open) && <button type="button" className="chip" aria-expanded={open} data-testid="feed-read-all" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Read all'}</button>}
        {url && <a className="chip src-link" href={url} target="_blank" rel="noopener noreferrer" data-testid="feed-read-source">Source ↗</a>}
      </div>
    </>
  )
}

function Card({ item, p, cta, m, seedUsd, blocked, onFix, onSkip }: {
  item: NewsItem; p: Proposal; cta: Cta; m: Mandate; seedUsd: number; blocked: string | null
  onFix: (f: Fix) => void; onSkip: () => void
}) {
  if (p.kind === 'off-interest') return null
  const tags = Object.entries(item.signal.stocks).filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1])
  const inStory = storyStocks(item.signal, m)
  const fact = item.facts[0]?.text || item.facts[0]?.quote || item.summary
  const read = item.opinions[0]
  const weak = cta.level === 'weak' && (p.kind === 'buy' || p.kind === 'create')
  // A close call is said once, by the squares; the label says what the move is.
  const kicker = p.kind === 'buy' ? (weak && cta.why === 'low-exposure' ? 'Loose fit' : weak ? 'An index holds this' : 'An index fits')
    : p.kind === 'create' ? 'No index fits yet'
      : p.kind === 'blocked' ? 'Blocked by your rules' : 'Nothing to do'
  return (
    <article className={`card k-${weak ? 'pass' : p.kind}`} data-cta={cta.level}>
      <div className="story">
        <div className="meta">
          <span className="meta-l">
            <span className="tag" data-testid="feed-theme">{THEMES[p.theme].label}</span>
            {item.sample ? <span className="stamp">Sample</span> : <span className="src" data-testid="feed-source">{item.source.name}</span>}
            <time dateTime={item.publishedAt} title={new Date(item.publishedAt).toLocaleString()}>{ago(item.publishedAt)}</time>
          </span>
          <button className="x" onClick={onSkip} aria-label="Skip this story" title="Skip">✕</button>
        </div>
        <h3 className="headline">{item.headline}</h3>
        <div className="chips tight">
          {tags.length
            ? tags.map(([s]) => <span key={s} className={`tag ${m.exclude.includes(s) ? 'no' : 'ink'}`} title={m.exclude.includes(s) ? `${nameOf(s)}: on your never-hold list` : nameOf(s)}>{ticker(s)}</span>)
            : <span className="tag ghost">No listed stock</span>}
        </div>
        <Lines fact={fact} read={read} url={item.source.url} />
      </div>

      <aside className="action">
        <div className="action-top"><span className="kicker" data-testid="feed-kicker">{kicker}</span>{'ai' in p && p.ai && <Sure ai={p.ai} />}</div>

        {p.kind === 'buy' && (() => {
          const hot = inStory.filter((s) => s in p.index.weights)
          const exposure = storyExposureBps(p.index.weights, item.signal)
          return (
            <>
              <div className="big">{p.index.symbol}</div>
              <Stat n={pct(exposure)}>{hot.length ? <>is {plus(hot)}</> : <>is in this story</>}</Stat>
              <StoryBar w={p.index.weights} hot={hot} />
              <div className="cta">
                {blocked ? <Unavailable where={blocked} />
                  : cta.level === 'strong'
                    ? <button className="btn signal block" data-testid="feed-primary" onClick={() => { track('feed_move_clicked', { move: 'buy' }); navigate(`/index/${p.index.address}?buy=${m.amountUsd}`) }}>Buy ${m.amountUsd} of {p.index.symbol}</button>
                    : <Link className="btn block" data-testid="feed-secondary" to={`/index/${p.index.address}`}>See {p.index.symbol} →</Link>}
              </div>
            </>
          )
        })()}

        {p.kind === 'create' && (() => {
          const first = firstBuyFor(m.amountUsd, seedUsd)
          const q = new URLSearchParams({ basket: Object.entries(p.weights).map(([s, w]) => `${s}:${w}`).join(','), name: p.name, symbol: p.symbol, firstBuy: String(first) })
          const n = Object.keys(p.weights).length
          return (
            <>
              <div className="big">{p.name}</div>
              <Stat n={String(n)}>stocks · max {pct(Math.max(...Object.values(p.weights)))} each</Stat>
              <StoryBar w={p.weights} hot={inStory} />
              <div className="cta">
                {blocked ? <Unavailable where={blocked} />
                  : weak
                    ? <Link className="btn block" data-testid="feed-secondary" to={`/create?${q}`}>Build this index →</Link>
                    : <>
                      <button className="btn signal block" data-testid="feed-primary" onClick={() => { track('feed_move_clicked', { move: 'create' }); navigate(`/create?${q}`) }}>Create with ${first}</button>
                      {m.amountUsd < seedUsd && <div className="small" data-testid="feed-seed-note">New index: ${seedUsd} minimum first buy</div>}
                    </>}
              </div>
            </>
          )
        })()}

        {p.kind === 'blocked' && (() => {
          const cap = p.fixes[0]?.patch.maxWeightBps
          return (
            <>
              <div className="big">{p.title}</div>
              {cap && inStory.length > 0
                ? <div className="capbars" data-testid="feed-capbars"><CapBar stocks={inStory} capBps={m.maxWeightBps} /><CapBar stocks={inStory} capBps={cap} /></div>
                : <div className="small">{p.reason}</div>}
              <div className="cta">
                {p.fixes.map((f, i) => <button key={f.label} className={`btn block ${i === 0 ? 'signal' : ''}`} data-testid={i === 0 ? 'feed-fix' : undefined} onClick={() => onFix(f)}>{f.label}</button>)}
                <button className="btn block" onClick={onSkip}>Skip</button>
              </div>
            </>
          )
        })()}

        {(p.kind === 'pass' || p.kind === 'no-exposure') && (
          <>
            <div className="big">{p.kind === 'pass' ? 'No move' : 'No stock on Base'}</div>
            <div className="cta"><button className="btn block" onClick={onSkip}>Got it</button></div>
          </>
        )}
      </aside>
    </article>
  )
}
