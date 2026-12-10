/**
 * The stock and index pages (DECISIONS §53): one page per tokenized stock (`/tokenized-stocks/nvda`), one per live
 * stock index (`/stock-indexes/csuite`), and a list of each, in every site language. Built on request from Bankr's
 * data (market-data.ts) by api/market.ts and cached at Vercel's edge, so a new index has a page as soon as it exists.
 *
 * These pages are for search and sharing. Buying, selling and redeeming stay in the app at `/index/0x…`, which every
 * index page links to.
 */
import { basketBar, type SitePage } from './content.js'
import { fmtDate, HREFLANGS, LANGS, LOCALE, pathOf, UI, type Lang } from './i18n.js'
import type { Market, MarketIndex, MarketStock } from './market-data.js'
import { MARKET_ES } from './market-text.es.js'
import { MARKET_ID } from './market-text.id.js'
import { MARKET_PT_BR } from './market-text.pt-br.js'
import { MARKET_EN, type GuideLinks, type MarketText } from './market-text.js'
import { canonicalOf, esc, renderPage, type SiteAssets } from './render.js'

export const MARKET_TEXT: Record<Lang, MarketText> = { en: MARKET_EN, es: MARKET_ES, 'pt-BR': MARKET_PT_BR, id: MARKET_ID }

export type MarketRoute = { kind: 'stocks' | 'indexes'; lang: Lang; slug?: string }

export const stockPath = (lang: Lang, slug: string) => `${LOCALE[lang].stocks}/${slug}`
export const indexPath = (lang: Lang, slug: string) => `${LOCALE[lang].indexes}/${slug}`
const hubPath = (r: MarketRoute) => (r.kind === 'stocks' ? LOCALE[r.lang].stocks : LOCALE[r.lang].indexes)
const routePath = (r: MarketRoute) => (r.slug ? `${hubPath(r)}/${r.slug}` : hubPath(r))

/** The first title of at most 60 characters (the last candidate, cut, if none fits). */
export function fitTitle(candidates: string[]): string {
  return candidates.find((c) => c.length <= 60) ?? `${candidates[candidates.length - 1].slice(0, 59)}…`
}
/** The first description of 70–160 characters (the closest, cut to 160, if none fits). */
export function fitDescription(candidates: string[]): string {
  const ok = candidates.find((c) => c.length >= 70 && c.length <= 160)
  if (ok) return ok
  const longest = candidates.filter((c) => c.length > 160).pop()
  return longest ? `${longest.slice(0, 159)}…` : candidates[0]
}

// ── Formatting, in the page's language ───────────────────────────────────────────────────────────────────────────

/** Number formats: English as in the US ($1.93), the others as their own locale. */
const loc = (lang: Lang) => (lang === 'en' ? 'en-US' : LOCALE[lang].dates)
export function usd(n: number | null, lang: Lang): string | null {
  if (n == null || !Number.isFinite(n)) return null
  const digits = Math.abs(n) >= 1000 ? 0 : 2
  return new Intl.NumberFormat(loc(lang), { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n)
}
export const pct = (bps: number, lang: Lang) =>
  new Intl.NumberFormat(loc(lang), { style: 'percent', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(bps / 10_000)
function change(p: number | null, lang: Lang): string | null {
  if (p == null || !Number.isFinite(p)) return null
  const s = new Intl.NumberFormat(loc(lang), { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2 }).format(p / 100)
  return `<span class="${p > 0 ? 's-up' : p < 0 ? 's-down' : ''}">${esc(s)}</span>`
}
const AND: Record<Lang, string> = { en: 'and', es: 'y', 'pt-BR': 'e', id: 'dan' }
/** "AAPL, MSFT and NVDA" in the page's language. */
export const list = (items: string[], lang: Lang) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${AND[lang]} ${items[items.length - 1]}`
const asOfText = (iso: string, lang: Lang) =>
  new Intl.DateTimeFormat(loc(lang), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(iso))
const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
const scan = (a: string) => `<a href="https://basescan.org/address/${esc(a)}" rel="nofollow noopener" target="_blank"><code>${esc(shortAddr(a))}</code></a>`
const facts = (rows: [string, string | null][]) =>
  `<ul class="s-facts">${rows.filter((r): r is [string, string] => r[1] != null).map(([k, v]) => `<li><span>${esc(k)}</span><b>${v}</b></li>`).join('')}</ul>`
const chips = (links: [string, string][]) => (links.length ? `<ul class="s-chips">${links.map(([href, label]) => `<li><a href="${href}">${esc(label)}</a></li>`).join('')}</ul>` : '')
const table = (head: string[], num: boolean[], rows: string[][]) => `<div class="s-table-wrap"><table class="s-table s-table-data">
<thead><tr>${head.map((h, i) => `<th scope="col"${num[i] ? ' class="s-num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td${num[i] ? ' class="s-num"' : ''}>${c}</td>`)).join('')}</tr>`).join('\n')}</tbody></table></div>`

const guides = (lang: Lang): GuideLinks => ({
  buy: pathOf(lang, 'buy'), create: pathOf(lang, 'create'), redeem: pathOf(lang, 'redeem'), tokenized: pathOf(lang, 'tokenized'), whatIs: pathOf(lang, 'what-is'),
})
const appNote = (lang: Lang) => (UI[lang].appNote ? `<p class="s-note">${esc(UI[lang].appNote)}</p>` : '')
const day = (iso: string) => iso.slice(0, 10)

function base(lang: Lang, market: Market): Pick<SitePage, 'key' | 'lang' | 'kind' | 'published' | 'updated'> {
  return { key: 'market', lang, kind: 'data', published: day(market.asOf), updated: day(market.asOf) }
}

// ── A tokenized stock ────────────────────────────────────────────────────────────────────────────────────────────

export function stockPage(lang: Lang, s: MarketStock, market: Market): SitePage {
  const t = MARKET_TEXT[lang]
  const byIndex = new Map(market.indexes.map((i) => [i.slug, i]))
  const held = s.heldBy.map((h) => ({ i: byIndex.get(h.slug), w: h.weightBps })).filter((x): x is { i: MarketIndex; w: number } => !!x.i)
  const source = s.priceSource === 'chainlink' ? t.sourceChainlink : s.priceSource === 'signed' ? t.sourceSigned : t.sourceOther
  const depth = usd(s.depth2PctUsd, lang)
  const body = `<div class="s-ctas"><a class="s-btn s-btn-signal" href="/create" data-cta="stock-build">${esc(t.buildWith(s.ticker))}</a><a class="s-btn" href="/indexes" data-cta="stock-browse">${esc(UI[lang].browse)}</a></div>
${appNote(lang)}
${facts([
    [t.stockFacts.token, `<code>${esc(s.symbol)}</code>`],
    [t.stockFacts.network, 'Base'],
    [t.stockFacts.priceSource, esc(source)],
    [t.stockFacts.price, usd(s.priceUsd, lang)],
    [t.stockFacts.depth, depth ? esc(t.depthValue(depth)) : null],
    [t.stockFacts.trading, esc(t.tradingValue)],
    [t.stockFacts.contract, scan(s.address)],
  ])}
<h2>${esc(t.heldByH(s.short))}</h2>
${held.length
    ? table([t.th.index, t.th.weight, t.th.price, t.th.change], [false, true, true, true], held.map(({ i, w }) => [
      `<a href="${indexPath(lang, i.slug)}">${esc(i.name === i.symbol ? i.symbol : `${i.name} (${i.symbol})`)}</a>`,
      esc(pct(w, lang)), esc(usd(i.navPerShareUsd, lang) ?? '–'), change(i.change24hPct, lang) ?? '–',
    ]))
    : `<p>${esc(t.heldByNone(s.ticker))}</p>`}
<h2>${esc(t.stockHowH(s.short))}</h2>
${t.stockHowHtml({ ticker: esc(s.ticker), symbol: esc(s.symbol) }, guides(lang))}
<h2>${esc(t.otherStocksH)}</h2>
${chips(market.stocks.filter((x) => x.slug !== s.slug).map((x) => [stockPath(lang, x.slug), `${x.ticker} · ${x.short}`]))}
<p class="s-caption">${esc(t.dataNote(asOfText(market.asOf, lang)))}</p>
<p class="s-notice">${esc(t.stockNotice({ name: s.name, symbol: s.symbol }))}</p>`
  return {
    ...base(lang, market),
    path: stockPath(lang, s.slug),
    title: fitTitle(t.stockTitle(s)),
    description: fitDescription(t.stockDesc({ short: s.short, ticker: s.ticker, n: held.length })),
    h1: t.stockH1(s),
    short: `${s.short} (${s.ticker})`,
    eyebrow: t.stockEyebrow,
    lead: esc(t.stockLead({ name: s.name, symbol: s.symbol })),
    body,
    related: [pathOf(lang, 'tokenized'), pathOf(lang, 'buy'), pathOf(lang, 'create')],
    crumbs: [{ name: UI[lang].allStocks, path: LOCALE[lang].stocks }, { name: `${s.short} (${s.ticker})`, path: stockPath(lang, s.slug) }],
  }
}

// ── A stock index ────────────────────────────────────────────────────────────────────────────────────────────────

function rebalanceText(i: MarketIndex, t: MarketText, lang: Lang): string {
  if (i.rebalance.mode === 'off') return t.rebalanceOff
  if (i.rebalance.mode === 'manual') return t.rebalanceManual
  return i.rebalance.rule === 'drift' ? t.rebalanceDrift(pct(i.rebalance.driftBps, lang)) : t.rebalanceMonthly
}

export function indexPage(lang: Lang, i: MarketIndex, market: Market): SitePage {
  const t = MARKET_TEXT[lang]
  const n = i.components.length
  const tickers = list(i.components.map((c) => c.ticker), lang)
  const stockCell = (c: MarketIndex['components'][number]) =>
    c.stockSlug ? `<a href="${stockPath(lang, c.stockSlug)}">${esc(c.ticker)}</a> <span class="s-muted">${esc(c.name)}</span>` : `${esc(c.ticker)} <span class="s-muted">${esc(c.name)}</span>`
  const body = `<div class="s-ctas"><a class="s-btn s-btn-signal" href="/index/${esc(i.address)}" data-cta="index-open-app">${esc(t.openInApp(i.symbol))}</a><a class="s-btn" href="/create" data-cta="index-build">${esc(t.buildOwn)}</a></div>
${appNote(lang)}
<h2>${esc(t.basketH)}</h2>
${basketBar(i.components.map((c) => [esc(c.ticker), Math.round(c.targetBps / 100)]), esc(t.barLabel(i.symbol)))}
${table([t.th.stock, t.th.target, t.th.current], [false, true, true], i.components.map((c) => [stockCell(c), esc(pct(c.targetBps, lang)), esc(pct(c.currentBps, lang))]))}
<h2>${esc(t.factsH)}</h2>
${facts([
    [t.indexFacts.price, esc(usd(i.navPerShareUsd, lang) ?? t.notAvailable)],
    [t.indexFacts.change, change(i.change24hPct, lang)],
    [t.indexFacts.strength, usd(i.strengthUsd, lang)],
    [t.indexFacts.volume, usd(i.vol24hUsd, lang)],
    [t.indexFacts.fee, esc(t.feeValue({ fee: pct(i.feeBps, lang), bankr: pct(i.fees.bankrBps, lang), creator: pct(i.fees.creatorBps, lang), holders: pct(i.fees.holdersBps, lang) }))],
    [t.indexFacts.rebalancing, esc(rebalanceText(i, t, lang))],
    [t.indexFacts.trading, esc(i.tradingPaused ? t.tradingPaused : t.tradingOpen)],
    [t.indexFacts.created, esc(fmtDate(day(i.createdAt), lang))],
    [t.indexFacts.creator, scan(i.creator)],
    [t.indexFacts.contract, scan(i.address)],
  ])}
<h2>${esc(t.indexHowH(i.symbol))}</h2>
${t.indexHowHtml({ symbol: esc(i.symbol) }, guides(lang))}
<h2>${esc(t.otherIndexesH)}</h2>
${chips(market.indexes.filter((x) => x.slug !== i.slug && !x.thin).map((x) => [indexPath(lang, x.slug), x.symbol]))}
<p class="s-caption">${esc(t.dataNote(asOfText(market.asOf, lang)))}</p>
<p class="s-notice">${esc(t.indexNotice)}</p>`
  return {
    ...base(lang, market),
    path: indexPath(lang, i.slug),
    title: fitTitle(t.indexTitle({ name: i.name, symbol: i.symbol })),
    description: fitDescription(t.indexDesc({ symbol: i.symbol, n, tickers })),
    h1: t.indexH1({ name: i.name, n }),
    short: i.symbol,
    eyebrow: t.indexEyebrow,
    lead: esc(t.indexLead({ symbol: i.symbol, tickers })),
    body,
    noindex: i.thin,
    related: [pathOf(lang, 'what-is'), pathOf(lang, 'buy'), pathOf(lang, 'redeem')],
    crumbs: [{ name: UI[lang].allIndexes, path: LOCALE[lang].indexes }, { name: i.symbol, path: indexPath(lang, i.slug) }],
  }
}

// ── The two lists ────────────────────────────────────────────────────────────────────────────────────────────────

export function stocksHub(lang: Lang, market: Market): SitePage {
  const t = MARKET_TEXT[lang]
  const source = (s: MarketStock) => (s.priceSource === 'chainlink' ? 'Chainlink' : s.priceSource === 'signed' ? 'Bankr' : '–')
  const body = `${table([t.th.stock, t.th.ticker, t.th.source, t.th.heldBy], [false, false, false, true], market.stocks.map((s) => [
    `<a href="${stockPath(lang, s.slug)}">${esc(s.short)}</a>`, `<code>${esc(s.ticker)}</code>`, esc(source(s)), esc(t.indexCount(s.heldBy.length)),
  ]))}
<p class="s-caption">${esc(t.dataNote(asOfText(market.asOf, lang)))}</p>`
  return {
    ...base(lang, market), path: LOCALE[lang].stocks, title: t.stocksHubTitle, description: t.stocksHubDesc, h1: t.stocksHubH1,
    eyebrow: UI[lang].allStocks, lead: t.stocksHubLeadHtml(guides(lang)), body,
    related: [pathOf(lang, 'tokenized'), pathOf(lang, 'mag7')],
    crumbs: [{ name: UI[lang].allStocks, path: LOCALE[lang].stocks }],
  }
}

export function indexesHub(lang: Lang, market: Market): SitePage {
  const t = MARKET_TEXT[lang]
  const rows = market.indexes.map((i) => [
    `<a href="${indexPath(lang, i.slug)}">${esc(i.name === i.symbol ? i.symbol : `${i.name} (${i.symbol})`)}</a>`,
    esc(i.components.map((c) => c.ticker).slice(0, 5).join(', ') + (i.components.length > 5 ? ' …' : '')),
    esc(usd(i.navPerShareUsd, lang) ?? '–'), change(i.change24hPct, lang) ?? '–',
  ])
  const body = `${rows.length ? table([t.th.index, t.th.stocks, t.th.price, t.th.change], [false, false, true, true], rows) : `<p>${esc(t.noIndexes)}</p>`}
<div class="s-ctas"><a class="s-btn s-btn-signal" href="/indexes" data-cta="indexes-hub-open-app">${esc(UI[lang].browse)}</a><a class="s-btn" href="/create" data-cta="indexes-hub-create">${esc(UI[lang].build)}</a></div>
${appNote(lang)}
<p class="s-caption">${esc(t.dataNote(asOfText(market.asOf, lang)))}</p>
<p class="s-notice">${esc(t.indexNotice)}</p>`
  return {
    ...base(lang, market), path: LOCALE[lang].indexes, title: t.indexesHubTitle, description: t.indexesHubDesc, h1: t.indexesHubH1,
    eyebrow: UI[lang].allIndexes, lead: t.indexesHubLeadHtml(guides(lang)), body,
    related: [pathOf(lang, 'what-is'), pathOf(lang, 'create'), pathOf(lang, 'vs-etfs')],
    crumbs: [{ name: UI[lang].allIndexes, path: LOCALE[lang].indexes }],
  }
}

// ── Routing and rendering ────────────────────────────────────────────────────────────────────────────────────────

/** The page for a route, or null when the stock or index isn't listed. */
export function marketPage(r: MarketRoute, market: Market): SitePage | null {
  if (!r.slug) return r.kind === 'stocks' ? stocksHub(r.lang, market) : indexesHub(r.lang, market)
  if (r.kind === 'stocks') {
    const s = market.stocks.find((x) => x.slug === r.slug)
    return s ? stockPage(r.lang, s, market) : null
  }
  const i = market.indexes.find((x) => x.slug === r.slug)
  return i ? indexPage(r.lang, i, market) : null
}

/** The same route in every language, for hreflang and the footer's language row. */
const alternates = (r: MarketRoute, p: SitePage): SitePage[] => LANGS.map((lang) => ({ ...p, lang, path: routePath({ ...r, lang }) }))

/** Full HTML for a route. Unknown stocks and indexes get their list instead, marked `noindex` (served as a 404). */
export function renderMarket(r: MarketRoute, market: Market, assets: SiteAssets): { status: number; html: string } {
  const page = marketPage(r, market)
  if (page) return { status: 200, html: renderPage(page, assets, alternates(r, page)) }
  const hubRoute = { kind: r.kind, lang: r.lang }
  const hub = marketPage(hubRoute, market)!
  return { status: 404, html: renderPage({ ...hub, noindex: true }, assets, alternates(hubRoute, hub)) }
}

/** Every stock and index page in every language, for the sitemap: thin indexes left out. */
export function marketUrls(market: Market): { path: string; alternates: { lang: Lang; path: string }[] }[] {
  const routes: MarketRoute[] = [
    { kind: 'stocks', lang: 'en' }, { kind: 'indexes', lang: 'en' },
    ...market.stocks.map((s) => ({ kind: 'stocks' as const, lang: 'en' as Lang, slug: s.slug })),
    ...market.indexes.filter((i) => !i.thin).map((i) => ({ kind: 'indexes' as const, lang: 'en' as Lang, slug: i.slug })),
  ]
  return routes.flatMap((r) => {
    const alts = LANGS.map((lang) => ({ lang, path: routePath({ ...r, lang }) }))
    return alts.map((a) => ({ path: a.path, alternates: alts }))
  })
}

/** sitemap-markets.xml */
export function marketSitemap(market: Market): string {
  const lastmod = day(market.asOf)
  const urls = marketUrls(market).map((u) => {
    const links = [
      ...u.alternates.flatMap((a) => HREFLANGS[a.lang].map((h) => `<xhtml:link rel="alternate" hreflang="${h}" href="${canonicalOf(a.path)}"/>`)),
      `<xhtml:link rel="alternate" hreflang="x-default" href="${canonicalOf(u.alternates[0].path)}"/>`,
    ].join('')
    return `  <url><loc>${canonicalOf(u.path)}</loc><lastmod>${lastmod}</lastmod><changefreq>daily</changefreq><priority>0.6</priority>${links}</url>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`
}

/** Which route a site path is, or null: `/es/acciones-tokenizadas/nvda` → stocks, es, nvda. */
export function routeOf(path: string): MarketRoute | null {
  for (const lang of LANGS) {
    for (const kind of ['stocks', 'indexes'] as const) {
      const hub = LOCALE[lang][kind]
      if (path === hub) return { kind, lang }
      const m = path.startsWith(`${hub}/`) ? path.slice(hub.length + 1) : null
      if (m && /^[a-z0-9-]{1,60}$/.test(m)) return { kind, lang, slug: m }
    }
  }
  return null
}
