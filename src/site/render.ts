/**
 * The marketing site's HTML (DECISIONS §51): the landing page at `/` and the Learn pages under `/learn`, written as
 * complete static HTML at build time (the siteRoutes plugin in vite.config.ts) so search engines and link previews read
 * every word without running JavaScript. The app itself stays the React single-page app (`app.html`), at `/indexes`.
 * Every page exists in English, Spanish, Brazilian Portuguese and Indonesian (DECISIONS §52, i18n.ts).
 *
 * Pure string templates, no DOM: the build, the dev server (vite.config.ts) and the tests all call these.
 */
import type { SitePage } from './content.js'
import { fmtDate, HREFLANGS, LOCALE, pathOf, UI } from './i18n.js'
import { ALL_PAGES, alternatesOf, guidesOf, pageOf } from './pages.js'
import { SITEMAP_APP_PATHS } from '../lib/app-pages.js'

/** Canonical origin: the host that answers 200 (the apex 308-redirects here), so search engines see one URL. */
export const CANONICAL = 'https://www.inphinity.trade'
/** The name people use and share (AGENTS.md): link previews and copy say inphinity.trade. */
export const SHARE_ORIGIN = 'https://inphinity.trade'
export const OG_IMAGE = 'https://www.inphinity.trade/og.png'
export const X_URL = 'https://x.com/inphinitytrade'

/** The built assets a page loads: the site's stylesheet(s) and its one small script (analytics, nothing else). */
export type SiteAssets = { css: string[]; js: string }

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** JSON for a `<script type="application/ld+json">` block: `<` escaped so no text can close the tag. */
const ld = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c')

export const canonicalOf = (path: string) => `${CANONICAL}${path === '/' ? '/' : path}`

/** The trail under the home link: Learn (and the guide), or a market page's own. */
function trail(p: SitePage): { name: string; path: string }[] {
  if (p.crumbs) return p.crumbs
  const learn = { name: UI[p.lang].learn, path: pathOf(p.lang, 'learn') }
  return p.kind === 'article' ? [learn, { name: p.short ?? p.h1, path: p.path }] : [learn]
}

function structuredData(p: SitePage): unknown[] {
  const out: unknown[] = []
  const lang = LOCALE[p.lang].htmlLang
  const home = canonicalOf(pathOf(p.lang, 'landing'))
  const org = {
    '@type': 'Organization', '@id': `${CANONICAL}/#org`, name: 'Inphinity', url: `${CANONICAL}/`,
    logo: `${CANONICAL}/logo.png`, sameAs: [X_URL],
  }
  if (p.kind === 'landing') {
    out.push({ '@context': 'https://schema.org', ...org })
    out.push({
      '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${home}#site`, name: 'Inphinity', url: home,
      description: p.description, inLanguage: lang, publisher: { '@id': `${CANONICAL}/#org` },
    })
    out.push({
      '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Inphinity', url: `${CANONICAL}/indexes`,
      applicationCategory: 'FinanceApplication', operatingSystem: 'Web', description: p.description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    })
  }
  if (p.kind !== 'landing') {
    const crumbs = [{ name: 'Inphinity', path: pathOf(p.lang, 'landing') }, ...trail(p)]
    out.push({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: canonicalOf(c.path) })),
    })
  }
  if (p.kind === 'article') {
    out.push({
      '@context': 'https://schema.org', '@type': 'Article', headline: p.h1, description: p.description,
      mainEntityOfPage: canonicalOf(p.path), datePublished: p.published, dateModified: p.updated, inLanguage: lang,
      author: { '@id': `${CANONICAL}/#org`, '@type': 'Organization', name: 'Inphinity' },
      publisher: org, image: OG_IMAGE,
    })
  }
  if (p.faq?.length) {
    out.push({
      '@context': 'https://schema.org', '@type': 'FAQPage', inLanguage: lang,
      mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: stripTags(f.a) } })),
    })
  }
  return out
}

export const stripTags = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

function head(p: SitePage, assets: SiteAssets, alts: SitePage[]): string {
  const url = canonicalOf(p.path)
  const share = `${SHARE_ORIGIN}${p.path === '/' ? '/' : p.path}`
  const t = esc(p.title)
  const d = esc(p.description)
  const ui = UI[p.lang]
  const en = alts.find((a) => a.lang === 'en')
  const hreflang = [
    ...alts.flatMap((a) => HREFLANGS[a.lang].map((h) => `<link rel="alternate" hreflang="${h}" href="${canonicalOf(a.path)}">`)),
    ...(en ? [`<link rel="alternate" hreflang="x-default" href="${canonicalOf(en.path)}">`] : []),
  ].join('\n')
  return `<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<link rel="canonical" href="${url}">
${hreflang}
<meta name="robots" content="${p.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}">
<meta property="og:type" content="${p.kind === 'article' ? 'article' : 'website'}">
<meta property="og:site_name" content="Inphinity">
<meta property="og:locale" content="${LOCALE[p.lang].og}">
${alts.filter((a) => a.lang !== p.lang).map((a) => `<meta property="og:locale:alternate" content="${LOCALE[a.lang].og}">`).join('\n')}
<meta property="og:url" content="${share}">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(ui.ogAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@inphinitytrade">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${OG_IMAGE}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;700&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet">
${assets.css.map((c) => `<link rel="stylesheet" href="${esc(c)}">`).join('\n')}
${structuredData(p).map((x) => `<script type="application/ld+json">${ld(x)}</script>`).join('\n')}
<script type="module" src="${esc(assets.js)}"></script>
</head>`
}

/** Top bar: the brand, two section links, and one button into the app. Kept short so nothing wraps on phones. */
function header(p: SitePage): string {
  const ui = UI[p.lang]
  const home = pathOf(p.lang, 'landing')
  const learn = pathOf(p.lang, 'learn')
  const inLearn = p.path === learn || p.path.startsWith(`${learn}/`)
  return `<header class="s-top">
<a class="s-brand" href="${home}" aria-label="${esc(ui.homeAria)}">Inphinity<i aria-hidden="true"></i></a>
<nav class="s-nav" aria-label="Site">
<a class="s-nav-how" href="${home}#how">${esc(ui.how)}</a>
<a href="${learn}"${inLearn ? ' aria-current="page"' : ''}>${esc(ui.learn)}</a>
<a class="s-btn s-btn-solid" href="/indexes" data-cta="header-open-app">${esc(ui.openApp)}</a>
</nav>
</header>`
}

/**
 * The footer: the internal links live here (Ramit, 10 Dec: in the footer, not cluttering the page). Three short
 * columns, the language links (this page in each language; `?lang=` makes the middleware remember the choice,
 * DECISIONS §54), then the compliance line every page carries.
 */
export function footer(p: SitePage, alts: SitePage[] = alternatesOf(p)): string {
  const ui = UI[p.lang]
  const home = pathOf(p.lang, 'landing')
  const [indexes, create, portfolio, stocks, analytics] = ui.productLinks
  const col = (title: string, links: [string, string][]) =>
    `<div class="s-fcol"><div class="s-fh">${esc(title)}</div><ul>${links.map(([href, label]) => `<li><a href="${esc(href)}">${esc(label)}</a></li>`).join('')}</ul></div>`
  const langs = alts.map((a) => {
    const l = LOCALE[a.lang]
    return a.lang === p.lang
      ? `<a href="${a.path}?lang=${a.lang}" hreflang="${l.htmlLang}" lang="${l.htmlLang}" aria-current="true">${esc(l.name)}</a>`
      : `<a href="${a.path}?lang=${a.lang}" hreflang="${l.htmlLang}" lang="${l.htmlLang}">${esc(l.name)}</a>`
  })
  return `<footer class="s-foot">
<div class="s-fgrid">
<div class="s-fcol s-fabout"><a class="s-brand" href="${home}">Inphinity<i aria-hidden="true"></i></a><p>${esc(ui.about)}</p></div>
${col(ui.product, [['/indexes', indexes], ['/create', create], ['/portfolio', portfolio], ['/stocks', stocks], ['/analytics', analytics]])}
${col(ui.learn, [[pathOf(p.lang, 'learn'), ui.allGuides], [LOCALE[p.lang].stocks, ui.allStocks], [LOCALE[p.lang].indexes, ui.allIndexes], ...guidesOf(p.lang).map((l) => [l.path, l.short ?? l.h1] as [string, string])])}
${col(ui.company, [[`${home}#building`, ui.building], [`${home}#faq`, ui.faq], [X_URL, 'X / @inphinitytrade'], ['/disclosures', ui.disclosures]])}
</div>
<nav class="s-langs" aria-label="${esc(ui.languages)}">${langs.join('')}</nav>
<p class="s-legal">${esc(ui.legal)}</p>
</footer>`
}

function learnNav(p: SitePage): string {
  if (p.kind !== 'article' && p.kind !== 'data') return ''
  const related = (p.related ?? []).map((path) => ALL_PAGES.find((x) => x.path === path)).filter((x): x is SitePage => !!x)
  if (!related.length) return ''
  return `<aside class="s-related" aria-label="${esc(UI[p.lang].keepReading)}"><div class="s-k">${esc(UI[p.lang].keepReading)}</div><ul>${related.map((r) => `<li><a href="${r.path}">${esc(r.h1)}</a></li>`).join('')}</ul></aside>`
}

function crumbs(p: SitePage): string {
  if (p.kind === 'landing') return ''
  const t = trail(p)
  const links = t.slice(0, -1).map((c) => `<a href="${c.path}">${esc(c.name)}</a> / `).join('')
  return `<nav class="s-crumbs" aria-label="Breadcrumb"><a href="${pathOf(p.lang, 'landing')}">Inphinity</a> / ${links}<span aria-current="page">${esc(t[t.length - 1].name)}</span></nav>`
}

function faqBlock(p: SitePage): string {
  if (!p.faq?.length || p.kind === 'landing') return '' // the landing page places its FAQ itself
  return faqHtml(p.faq)
}

export function faqHtml(faq: NonNullable<SitePage['faq']>): string {
  return `<div class="s-faq">${faq.map((f) => `<details><summary>${esc(f.q)}</summary><div class="s-ans">${f.a}</div></details>`).join('')}</div>`
}

/** One whole page. */
export function renderPage(p: SitePage, assets: SiteAssets, alts: SitePage[] = alternatesOf(p)): string {
  const ui = UI[p.lang]
  const article = p.kind === 'landing'
    ? p.body.replace('FAQ_PLACEHOLDER', p.faq ? faqHtml(p.faq) : '')
    : `<main class="s-main s-read" id="main">
${crumbs(p)}
<article>
<header class="s-ahead">${p.eyebrow ? `<div class="s-k">${esc(p.eyebrow)}</div>` : ''}<h1>${esc(p.h1)}</h1>${p.lead ? `<p class="s-lead">${p.lead}</p>` : ''}${p.kind === 'article' ? `<p class="s-meta">${esc(ui.updated)} <time datetime="${p.updated}">${fmtDate(p.updated, p.lang)}</time> · ${readMinutes(p)} ${esc(ui.minRead)}</p>` : ''}</header>
${p.body}
${faqBlock(p)}
</article>
${learnNav(p)}
<section class="s-cta-band"><div><div class="s-k">${esc(ui.tryIt)}</div><p>${esc(ui.tryText)}</p>${ui.appNote ? `<p class="s-note">${esc(ui.appNote)}</p>` : ''}</div><div class="s-ctas"><a class="s-btn s-btn-signal" href="/indexes" data-cta="article-open-app">${esc(ui.browse)}</a><a class="s-btn" href="/create" data-cta="article-create">${esc(ui.build)}</a></div></section>
</main>`
  return `<!DOCTYPE html>
<html lang="${LOCALE[p.lang].htmlLang}">
${head(p, assets, alts)}
<body class="s-body">
<a class="s-skip" href="#main">${esc(ui.skip)}</a>
${header(p)}
${article}
${footer(p, alts)}
</body>
</html>
`
}

export const readMinutes = (p: SitePage) => Math.max(2, Math.round(stripTags(p.body).split(' ').length / 220))

/**
 * sitemap.xml: the site pages in every language, each listing its translations (hreflang, as in each page's head),
 * plus the app's public pages.
 */
export function sitemap(appPaths: string[] = SITEMAP_APP_PATHS): string {
  const site = ALL_PAGES.map((p) => {
    const alts = alternatesOf(p)
    const en = pageOf('en', p.key)
    const links = [
      ...alts.flatMap((a) => HREFLANGS[a.lang].map((h) => `<xhtml:link rel="alternate" hreflang="${h}" href="${canonicalOf(a.path)}"/>`)),
      ...(en ? [`<xhtml:link rel="alternate" hreflang="x-default" href="${canonicalOf(en.path)}"/>`] : []),
    ].join('')
    const priority = p.kind === 'landing' ? '1.0' : p.kind === 'hub' ? '0.8' : '0.7'
    return `  <url><loc>${canonicalOf(p.path)}</loc><lastmod>${p.updated}</lastmod><priority>${priority}</priority>${links}</url>`
  })
  const app = appPaths.map((path) => `  <url><loc>${canonicalOf(path)}</loc><priority>${path === '/indexes' ? '0.9' : '0.5'}</priority></url>`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${[...site, ...app].join('\n')}
</urlset>
`
}

/**
 * sitemap.xml: an index of the two sitemaps, the static pages (sitemap-pages.xml, written at build time) and the stock
 * and index pages (sitemap-markets.xml, built from live data by api/market.ts; DECISIONS §53).
 */
export function sitemapIndex(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>${CANONICAL}/sitemap-pages.xml</loc></sitemap>
  <sitemap><loc>${CANONICAL}/sitemap-markets.xml</loc></sitemap>
</sitemapindex>
`
}

/** Where each page is written in dist/: `/` → index.html, `/learn/x` → learn/x/index.html, `/es` → es/index.html. */
export const outFile = (path: string) => (path === '/' ? 'index.html' : `${path.slice(1)}/index.html`)
