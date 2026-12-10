/**
 * Link previews (X, Farcaster, Telegram, Slack, Discord, WhatsApp, LinkedIn…). Their crawlers don't run JavaScript,
 * so they only see index.html's static tags: one card for the whole site. For an index page, `middleware.ts` asks
 * Bankr for the index and answers a crawler with a small page whose tags name it ("MAG7: an index of 7 tokenized
 * stocks on Base"), so a shared index link unfurls as that index. People get the app as before.
 *
 * Search engines get the same small page, with its canonical pointing at the index's readable page
 * (`/stock-indexes/<symbol>`, DECISIONS §53), so the app's address URL and that page count as one.
 *
 * Pure (its one import, slugs.ts, has none): the middleware runs on Vercel's Edge runtime and imports this file directly.
 */
import { indexSlug } from './slugs.js'

/** Where share links and preview images point (AGENTS.md: inphinity.trade in share links and metadata). */
export const SITE = 'https://inphinity.trade'
/** The preview image. www serves the app; the apex 308-redirects, which some crawlers don't follow for images. */
export const OG_IMAGE = 'https://www.inphinity.trade/og.png'
/** The host search engines index (the apex 308-redirects to it). */
const CANONICAL_ORIGIN = 'https://www.inphinity.trade'

/** Link-preview and search crawlers. People's browsers never match. */
const CRAWLER = /bot\b|crawler|spider|facebookexternalhit|facebookcatalog|twitterbot|slackbot|slack-imgproxy|discordbot|telegrambot|whatsapp|linkedinbot|embedly|skypeuripreview|redditbot|applebot|pinterest|vkshare|iframely|bluesky|mastodon|farcaster|warpcast|opengraph|preview/i

export const isCrawler = (userAgent: string | null | undefined) => !!userAgent && CRAWLER.test(userAgent)

/** `/index/0x…` with a 40-hex address, lower-cased, or null. */
export function indexAddressOf(pathname: string): string | null {
  const m = /^\/index\/(0x[0-9a-fA-F]{40})\/?$/.exec(pathname)
  return m ? m[1].toLowerCase() : null
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Bankr's symbols end in a lower-case `c` (AAPLc); people know the ticker. */
const ticker = (symbol: string) => symbol.replace(/c$/, '')

export type IndexMeta = { address: string; symbol: string; name?: string | null; components: string[] }

/** The index's preview text. Plain facts only: no prices, returns or endorsement. The availability notice stays in the app, not in the shared card (DECISIONS §38). */
export function indexPreview(i: IndexMeta) {
  const tickers = i.components.map(ticker).filter(Boolean)
  const n = tickers.length
  const shown = n > 6 ? `${tickers.slice(0, 6).join(', ')} and ${n - 6} more` : tickers.join(', ')
  const name = i.name && i.name !== i.symbol ? ` (${i.name})` : ''
  const title = `${i.symbol}${name}: an index of ${n} tokenized stock${n === 1 ? '' : 's'} on Base`
  const description = `${shown ? `${shown}. ` : ''}One token holds the basket. Buy, sell, or redeem it for the stocks on Inphinity.`
  const slug = indexSlug(i.symbol)
  return { title, description, url: `${SITE}/index/${i.address}`, canonical: slug ? `${CANONICAL_ORIGIN}/stock-indexes/${slug}` : undefined }
}

/** A minimal page for crawlers: the preview tags, and a link for anything that follows it. */
export function previewHtml(p: { title: string; description: string; url: string; canonical?: string }): string {
  const t = escape(p.title)
  const d = escape(p.description)
  const u = escape(p.url)
  const c = escape(p.canonical ?? p.url)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${t} · Inphinity</title>
<meta name="description" content="${d}">
<link rel="canonical" href="${c}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Inphinity">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${u}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Inphinity: build your own index of tokenized stocks on Base">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${OG_IMAGE}">
</head><body><p><a href="${c}">${t}</a></p><p>${d}</p></body></html>`
}

/** The browser tab title for a route (the app sets it on navigation; index pages add their symbol). */
export function pageTitle(path: string, symbol?: string): string {
  const base = 'Inphinity'
  if (symbol) return `${symbol} · ${base}`
  if (path === '/indexes' || path === '/' || path === '' || path === '/indices') return `${base} · Build your own index of tokenized stocks`
  const names: Record<string, string> = { '/feed': 'Feed', '/create': 'Create an index', '/portfolio': 'Portfolio', '/stocks': 'Stocks', '/disclosures': 'Disclosures', '/analytics': 'Analytics' }
  const name = names[path] ?? (path.startsWith('/index/') ? 'Index' : undefined)
  return name ? `${name} · ${base}` : base
}
