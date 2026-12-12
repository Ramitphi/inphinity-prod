/**
 * GET /api/market → the stock and index pages (DECISIONS §53), reached through vercel.json rewrites:
 * `/tokenized-stocks[/nvda]` → `?kind=stocks&lang=en[&slug=nvda]`, `/stock-indexes[/csuite]` → `?kind=indexes…`, the
 * same under /es, /pt-br and /id, and `/sitemap-markets.xml` → `?kind=sitemap`.
 *
 * Built on request from Bankr's public API and kept by Vercel's CDN for an hour (then served stale while it refreshes
 * for up to a day), so search engines get full HTML, a new index has a page as soon as it exists, and Bankr sees a
 * handful of calls an hour. If Bankr can't answer, a short "try again" page that no cache keeps. Only GET is exported.
 */
import { bankrApi } from '../src/lib/bankr.js'
import { createLimiter, memoBy, tooMany } from '../src/lib/ratelimit.js'
import { LANGS, type Lang } from '../src/site/i18n.js'
import { loadMarket, type Market } from '../src/site/market-data.js'
import { marketSitemap, renderMarket } from '../src/site/market.js'
import type { SiteAssets } from '../src/site/render.js'

/** Stable copies of the site's stylesheet and script, written by the build next to the hashed ones (vite.config.ts). */
export const SITE_ASSETS: SiteAssets = { css: ['/site/site.css'], js: '/site/site.js' }
export const MARKET_CACHE = 'public, s-maxage=3600, stale-while-revalidate=86400'
const NOT_FOUND_CACHE = 'public, s-maxage=300'

export type Deps = { load: () => Promise<Market> }
const limiter = createLimiter(120)
const cached = memoBy<Market>(5 * 60_000, 1)
export const resetMarketForTests = () => { limiter.reset(); cached.reset() }

const html = (body: string, status: number, cache: string) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': cache } })

const UNAVAILABLE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Inphinity</title></head><body><p>This page can't load right now. Please try again in a minute, or <a href="/indexes">open the app</a>.</p></body></html>`

export async function handle(req: Request, deps: Deps, assets: SiteAssets = SITE_ASSETS): Promise<Response> {
  if (limiter.limited(req)) return tooMany()
  const q = new URL(req.url).searchParams
  const kind = q.get('kind')
  const lang = (q.get('lang') ?? 'en') as Lang
  const slug = q.get('slug') || undefined
  if ((kind !== 'stocks' && kind !== 'indexes' && kind !== 'sitemap') || !LANGS.includes(lang) || (slug && !/^[a-z0-9-]{1,60}$/.test(slug))) {
    return new Response('Not found', { status: 404, headers: { 'cache-control': NOT_FOUND_CACHE } })
  }
  let market: Market
  try {
    market = await cached.get('market', deps.load)
  } catch (e) {
    console.error(e)
    return new Response(UNAVAILABLE, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '60' } })
  }
  if (kind === 'sitemap') {
    return new Response(marketSitemap(market), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': MARKET_CACHE } })
  }
  const out = renderMarket({ kind, lang, slug }, market, assets)
  return html(out.html, out.status, out.status === 200 ? MARKET_CACHE : NOT_FOUND_CACHE)
}

export const GET = (req: Request) => handle(req, {
  load: () => loadMarket({
    listIndexes: () => bankrApi.listIndexes({ kind: 'stocks', sort: 'strength' }),
    getIndex: (address) => bankrApi.getIndex(address),
    components: () => bankrApi.components('stocks'),
  }),
})
