/**
 * Stock and index pages (DECISIONS §53): the data, every page in every language, the server function, and the
 * routes in vercel.json. Built from fixed data shaped like Bankr's, including a hostile index name.
 */
import { beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { handle, MARKET_CACHE, resetMarketForTests, SITE_ASSETS } from '../../api/market'
import type { EligibleComponent, IndexDetail, IndexSummary } from '../lib/bankr'
import { HREFLANGS, LANGS, LOCALE, UI } from './i18n'
import { list, MARKET_TEXT, marketPage, marketSitemap, marketUrls, renderMarket, routeOf, type MarketRoute } from './market'
import { loadMarket, shortName, type Market } from './market-data'
import { ALL_PAGES } from './pages'
import { sitemapIndex } from './render'

const root = join(import.meta.dir, '..', '..')
const A = (n: number) => `0x${n.toString(16).padStart(40, '0')}`
const stock = (symbol: string, name: string, n: number, priceSource = 'chainlink'): EligibleComponent => ({
  address: A(n) as `0x${string}`, symbol, name, imageUrl: null, isStock: true, priceSource, depth2PctUsd: 80_050, eligible: true, refusal: null, rebalanceable: true, sessionOnly: true,
})
const STOCKS = [
  stock('NVDAc', 'NVIDIA Corporation', 1), stock('AAPLc', 'Apple Inc.', 2), stock('METAc', 'Meta Platforms Inc.', 3),
  stock('SPCXc', 'Space Exploration Technologies Corp.', 4), stock('MUc', 'Micron Technology Inc.', 5, 'signed'),
]
const summary = (symbol: string, name: string, n: number, strengthUsd: number): IndexSummary => ({
  address: A(100 + n) as `0x${string}`, name, symbol, imageUrl: null, kind: 'stocks', componentCount: 2, componentsPreview: [],
  strengthUsd, navUsd: 100, change24hPct: 1.5, vol24hUsd: 10, creator: A(999) as `0x${string}`, createdAt: '2026-11-13T00:10:30.000Z', tradingPaused: false,
})
const detail = (s: IndexSummary, parts: [string, number][], navUsd = 117): IndexDetail => ({
  ...s, navUsd, navPerShareUsd: 1.92, description: '<script>alert(1)</script> guaranteed returns', feeRecipient: s.creator, rebalancer: s.creator,
  stockBearing: true, navAsOf: '', circulatingSupplyRaw: '0', feeBps: 50, holderShareBps: 3000,
  fees: { totalBps: 50, bankrBps: 20, creatorBps: 21, holdersBps: 9 }, rebalance: { mode: 'auto', rule: 'drift', driftBps: 500, pending: null }, plan: null,
  status: { buysBlocked: null, sellsBlocked: null, marketOpen: true, navStale: false },
  components: parts.map(([sym, bps]) => {
    const c = STOCKS.find((x) => x.symbol === sym)!
    return { address: c.address, symbol: sym, name: c.name, decimals: 8, imageUrl: null, isStock: true, lifecycle: 'live', targetBps: bps, currentBps: bps + 10, balanceRaw: '1', valueUsd: 1, priceUsd: 127.74, priceSource: c.priceSource, depth2PctUsd: 1, state: 'ok', sessionOnly: true }
  }),
})
const S1 = summary('CSUITE', 'C-Suite', 1, 400_000)
const S2 = summary('<b>"X"</b>', 'Evil <img src=x onerror=alert(1)> name with a very long title that goes on', 2, 300_000)
const S3 = summary('TINY', 'TINY', 3, 1_000)
const DETAILS: Record<string, IndexDetail> = {
  [S1.address]: detail(S1, [['NVDAc', 5000], ['AAPLc', 3000], ['METAc', 2000]]),
  [S2.address]: detail(S2, [['NVDAc', 6000], ['SPCXc', 4000]]),
  [S3.address]: detail(S3, [['AAPLc', 5000], ['MUc', 5000]], 1.3),
}
const SOURCE = { listIndexes: () => Promise.resolve([S1, S2, S3]), getIndex: (a: string) => Promise.resolve(DETAILS[a]), components: () => Promise.resolve(STOCKS) }
const NOW = new Date('2026-12-10T15:00:00Z')
const ASSETS = { css: ['/site/site.css'], js: '/site/site.js' }

const FIXED = await loadMarket(SOURCE, NOW)
let market: Market
beforeEach(async () => { market = await loadMarket(SOURCE, NOW); resetMarketForTests() })

const allRoutes = (m: Market): MarketRoute[] => LANGS.flatMap((lang) => [
  { kind: 'stocks' as const, lang }, { kind: 'indexes' as const, lang },
  ...m.stocks.map((s) => ({ kind: 'stocks' as const, lang, slug: s.slug })),
  ...m.indexes.map((i) => ({ kind: 'indexes' as const, lang, slug: i.slug })),
])

describe('data', () => {
  test('short names people use, tickers and slugs', () => {
    expect(shortName('NVIDIA Corporation')).toBe('NVIDIA')
    expect(shortName('Meta Platforms Inc.')).toBe('Meta')
    expect(shortName('Amazon.com Inc.')).toBe('Amazon')
    expect(shortName('Micron Technology Inc.')).toBe('Micron')
    expect(shortName('Space Exploration Technologies Corp.', 'SPCX')).toBe('SpaceX')
    expect(market.stocks.map((s) => s.slug)).toEqual(['aapl', 'meta', 'mu', 'nvda', 'spcx'])
    expect(market.indexes.map((i) => i.slug)).toEqual(['csuite', 'b-x-b', 'tiny'])
  })
  test('which indexes hold each stock, largest weight first; thin indexes marked', () => {
    expect(market.stocks.find((s) => s.slug === 'nvda')!.heldBy).toEqual([{ slug: 'b-x-b', weightBps: 6000 }, { slug: 'csuite', weightBps: 5000 }])
    expect(market.stocks.find((s) => s.slug === 'nvda')!.priceUsd).toBe(127.74)
    expect(market.indexes.find((i) => i.slug === 'tiny')!.thin).toBe(true)
    expect(market.indexes.find((i) => i.slug === 'csuite')!.thin).toBe(false)
  })
  test('an index Bankr fails to describe is left out, not the whole list', async () => {
    const m = await loadMarket({ ...SOURCE, getIndex: (a) => (a === S2.address ? Promise.reject(new Error('502')) : SOURCE.getIndex(a)) }, NOW)
    expect(m.indexes.map((i) => i.slug)).toEqual(['csuite', 'tiny'])
  })
  test('lists read naturally in each language', () => {
    expect(list(['A', 'B', 'C'], 'en')).toBe('A, B and C')
    expect(list(['A', 'B'], 'pt-BR')).toBe('A e B')
    expect(list(['A'], 'id')).toBe('A')
  })
})

describe('every page, every language', () => {
  for (const r of allRoutes(FIXED)) {
    const label = `${r.lang} ${r.kind}${r.slug ? `/${r.slug}` : ''}`
    test(`${label}: title, description, h1, canonical, hreflang, compliance, escaping`, () => {
      const p = marketPage(r, market)!
      expect(p.title.length).toBeLessThanOrEqual(60)
      expect(p.description.length).toBeGreaterThanOrEqual(70)
      expect(p.description.length).toBeLessThanOrEqual(160)
      const { status, html } = renderMarket(r, market, ASSETS)
      expect(status).toBe(200)
      expect(html.match(/<h1[\s>]/g)?.length).toBe(1)
      expect(html).toContain(`<html lang="${LOCALE[r.lang].htmlLang}">`)
      expect(html).toContain(`<link rel="canonical" href="https://www.inphinity.trade${p.path}">`)
      expect(html.match(/<link rel="alternate" hreflang=/g)?.length).toBe(Object.values(HREFLANGS).flat().length + 1)
      expect(html).toContain(`<link rel="alternate" hreflang="pt" href="https://www.inphinity.trade${LOCALE['pt-BR'][r.kind]}${r.slug ? `/${r.slug}` : ''}">`)
      expect(html).toContain(UI[r.lang].legal)
      expect(html).not.toMatch(/undefined|NaN|<script>alert|<img\b|<b>"X"/) // a hostile index name only ever appears escaped
      if (html.includes('Evil')) expect(html).toContain('Evil &lt;img src=x onerror=alert(1)&gt;')
      expect(html).not.toContain('guaranteed returns') // the creator's own description is never published
      if (r.slug && r.kind === 'stocks') expect(html).toContain(MARKET_TEXT[r.lang].stockNotice({ name: 'x', symbol: 'y' }).slice(-20).replace(/[<>&"]/g, ''))
      if (r.slug && r.kind === 'indexes') {
        expect(html).toContain(MARKET_TEXT[r.lang].indexNotice.slice(0, 30))
        expect(html).toContain(`href="/index/${market.indexes.find((i) => i.slug === r.slug)!.address}" data-cta="index-open-app"`)
      }
      for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) expect(() => { JSON.parse(m[1]) }).not.toThrow()
    })
  }
  test('thin indexes are noindex and left out of the sitemap; real ones are in it with alternates', () => {
    expect(renderMarket({ kind: 'indexes', lang: 'en', slug: 'tiny' }, market, ASSETS).html).toContain('<meta name="robots" content="noindex, follow">')
    const xml = marketSitemap(market)
    expect(xml).not.toContain('/tiny<')
    expect(xml).toContain('<loc>https://www.inphinity.trade/es/acciones-tokenizadas/nvda</loc>')
    expect(xml).toContain('hreflang="x-default" href="https://www.inphinity.trade/stock-indexes/csuite"')
    expect(marketUrls(market).length).toBe(LANGS.length * (2 + market.stocks.length + 2))
  })
  test('an unknown stock or index gets its list, noindex, as a 404', () => {
    const out = renderMarket({ kind: 'stocks', lang: 'es', slug: 'nope' }, market, ASSETS)
    expect(out.status).toBe(404)
    expect(out.html).toContain('noindex')
    expect(out.html).toContain('href="/es/acciones-tokenizadas/nvda"')
  })
  test('internal links go to site pages, stock and index pages, or app routes', () => {
    const site = new Set(ALL_PAGES.map((p) => p.path))
    const app = new Set(['/indexes', '/create', '/portfolio', '/stocks', '/feed', '/analytics', '/disclosures'])
    for (const r of allRoutes(market)) {
      for (const m of renderMarket(r, market, ASSETS).html.matchAll(/href="(\/[^"#?]*)/g)) {
        const path = m[1] || '/'
        if (path.startsWith('/site/') || /\.(ico|png)$/.test(path)) continue
        const ok = site.has(path) || app.has(path) || /^\/index\/0x[0-9a-f]{40}$/.test(path) || (routeOf(path) && (!routeOf(path)!.slug || !!marketPage(routeOf(path)!, market)))
        expect({ path, ok: !!ok }).toEqual({ path, ok: true })
      }
    }
  })
})

describe('routes', () => {
  test('routeOf reads every language and refuses odd slugs', () => {
    expect(routeOf('/tokenized-stocks')).toEqual({ kind: 'stocks', lang: 'en' })
    expect(routeOf('/id/indeks-saham/csuite')).toEqual({ kind: 'indexes', lang: 'id', slug: 'csuite' })
    expect(routeOf('/stocks')).toBeNull()
    expect(routeOf('/tokenized-stocks/../x')).toBeNull()
  })
  test('vercel.json sends every stock and index path to api/market with its kind, language and slug, before the app', () => {
    const rewrites = (JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as { rewrites: { source: string; destination: string }[] }).rewrites
    const fallback = rewrites.findIndex((r) => r.destination === '/app.html')
    for (const r of [...allRoutes(market), { kind: 'stocks' as const, lang: 'pt-BR' as const, slug: 'unknown-one' }]) {
      const path = r.slug ? `${LOCALE[r.lang][r.kind]}/${r.slug}` : LOCALE[r.lang][r.kind]
      const i = rewrites.findIndex((x) => new RegExp(`^${x.source.replace(/:slug/g, '([^/]+)')}$`).test(path))
      const dest = new URL(rewrites[i].destination.replace(':slug', r.slug ?? ''), 'http://x')
      expect({ path, before: i < fallback, at: dest.pathname, kind: dest.searchParams.get('kind'), lang: dest.searchParams.get('lang'), slug: dest.searchParams.get('slug') || undefined })
        .toEqual({ path, before: true, at: '/api/market', kind: r.kind, lang: r.lang, slug: r.slug })
    }
    expect(rewrites.find((x) => x.source === '/sitemap-markets.xml')?.destination).toBe('/api/market?kind=sitemap')
  })
  test('sitemap.xml indexes the static and the live sitemaps', () => {
    expect(sitemapIndex()).toContain('<loc>https://www.inphinity.trade/sitemap-pages.xml</loc>')
    expect(sitemapIndex()).toContain('<loc>https://www.inphinity.trade/sitemap-markets.xml</loc>')
  })
})

describe('api/market', () => {
  const deps = { load: () => loadMarket(SOURCE, NOW) }
  const get = (q: string, d = deps) => handle(new Request(`https://www.inphinity.trade/api/market?${q}`), d)
  test('a page: HTML, cached at the edge for an hour, with the stable site assets', async () => {
    const res = await get('kind=stocks&lang=en&slug=nvda')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe(MARKET_CACHE)
    const h = await res.text()
    expect(h).toContain(`<script type="module" src="${SITE_ASSETS.js}">`)
    expect(h).toContain(`<link rel="stylesheet" href="${SITE_ASSETS.css[0]}">`)
  })
  test('the live sitemap', async () => {
    const res = await get('kind=sitemap')
    expect(res.headers.get('content-type')).toContain('application/xml')
    expect(await res.text()).toContain('/stock-indexes/csuite</loc>')
  })
  test('bad parameters are a 404 without asking Bankr', async () => {
    let called = 0
    const d = { load: () => { called++; return deps.load() } }
    for (const q of ['kind=x', 'kind=stocks&lang=fr', 'kind=stocks&slug=../../etc', 'kind=stocks&slug=A%20B']) expect((await get(q, d)).status).toBe(404)
    expect(called).toBe(0)
  })
  test('Bankr down: a 503 that no cache keeps', async () => {
    const res = await get('kind=indexes&lang=en', { load: () => Promise.reject(new Error('down')) })
    expect(res.status).toBe(503)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})
