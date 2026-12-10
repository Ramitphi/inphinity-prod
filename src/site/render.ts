/**
 * The marketing site's HTML (DECISIONS §51): the landing page at `/` and the Learn pages under `/learn`, written as
 * complete static HTML at build time (`scripts/build-site.ts`) so search engines and link previews read every word
 * without running JavaScript. The app itself stays the React single-page app (`app.html`), now at `/indexes`.
 *
 * Pure string templates, no DOM: the build script, the dev server (vite.config.ts) and the tests all call these.
 */
import { LEARN_PAGES, PAGES, type SitePage } from './content'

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

const canonicalOf = (path: string) => `${CANONICAL}${path === '/' ? '/' : path}`

function structuredData(p: SitePage): unknown[] {
  const out: unknown[] = []
  const org = {
    '@type': 'Organization', '@id': `${CANONICAL}/#org`, name: 'Inphinity', url: `${CANONICAL}/`,
    logo: `${CANONICAL}/logo.png`, sameAs: [X_URL],
  }
  if (p.kind === 'landing') {
    out.push({ '@context': 'https://schema.org', ...org })
    out.push({
      '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${CANONICAL}/#site`, name: 'Inphinity',
      url: `${CANONICAL}/`, description: p.description, publisher: { '@id': `${CANONICAL}/#org` },
    })
    out.push({
      '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Inphinity', url: `${CANONICAL}/indexes`,
      applicationCategory: 'FinanceApplication', operatingSystem: 'Web', description: p.description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    })
  }
  if (p.kind !== 'landing') {
    const crumbs = [{ name: 'Inphinity', path: '/' }, { name: 'Learn', path: '/learn' }]
    if (p.kind === 'article') crumbs.push({ name: p.h1, path: p.path })
    out.push({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: canonicalOf(c.path) })),
    })
  }
  if (p.kind === 'article') {
    out.push({
      '@context': 'https://schema.org', '@type': 'Article', headline: p.h1, description: p.description,
      mainEntityOfPage: canonicalOf(p.path), datePublished: p.published, dateModified: p.updated,
      author: { '@id': `${CANONICAL}/#org`, '@type': 'Organization', name: 'Inphinity' },
      publisher: org, image: OG_IMAGE,
    })
  }
  if (p.faq?.length) {
    out.push({
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: stripTags(f.a) } })),
    })
  }
  return out
}

export const stripTags = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

function head(p: SitePage, assets: SiteAssets): string {
  const url = canonicalOf(p.path)
  const share = `${SHARE_ORIGIN}${p.path === '/' ? '/' : p.path}`
  const t = esc(p.title)
  const d = esc(p.description)
  return `<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="${p.kind === 'article' ? 'article' : 'website'}">
<meta property="og:site_name" content="Inphinity">
<meta property="og:url" content="${share}">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Inphinity: build your own index of tokenized stocks on Base">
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
  const on = (path: string) => (p.path === path || (path === '/learn' && p.path.startsWith('/learn')) ? ' aria-current="page"' : '')
  return `<header class="s-top">
<a class="s-brand" href="/" aria-label="Inphinity, home">Inphinity<i aria-hidden="true"></i></a>
<nav class="s-nav" aria-label="Site">
<a href="/#how">How it works</a>
<a href="/learn"${on('/learn')}>Learn</a>
<a class="s-btn s-btn-solid" href="/indexes" data-cta="header-open-app">Open app</a>
</nav>
</header>`
}

/**
 * The footer: the internal links live here (Ramit, 10 Dec: in the footer, not cluttering the page). Three short
 * columns, then the compliance line every page carries.
 */
export function footer(): string {
  const col = (title: string, links: [string, string][]) =>
    `<div class="s-fcol"><div class="s-fh">${esc(title)}</div><ul>${links.map(([href, label]) => `<li><a href="${esc(href)}">${esc(label)}</a></li>`).join('')}</ul></div>`
  return `<footer class="s-foot">
<div class="s-fgrid">
<div class="s-fcol s-fabout"><a class="s-brand" href="/">Inphinity<i aria-hidden="true"></i></a><p>Build, buy and redeem index tokens of tokenized stocks on Base, from your own wallet.</p></div>
${col('Product', [['/indexes', 'Indexes'], ['/create', 'Create an index'], ['/portfolio', 'Portfolio'], ['/stocks', 'Stocks'], ['/analytics', 'Analytics']])}
${col('Learn', [['/learn', 'All guides'], ...LEARN_PAGES.map((l) => [l.path, l.short ?? l.h1] as [string, string])])}
${col('Inphinity', [['/#building', 'What we are building'], ['/#faq', 'FAQ'], [X_URL, 'X / @inphinitytrade'], ['/disclosures', 'Disclosures']])}
</div>
<p class="s-legal">Not available to US persons · Not an offer or advice · Index tokens give no rights in the listed companies · Not affiliated with or endorsed by Coinbase, Base, Bankr or the companies · Tokenized stocks and index tokens can lose value.</p>
</footer>`
}

function learnNav(p: SitePage): string {
  if (p.kind !== 'article') return ''
  const related = (p.related ?? []).map((path) => PAGES.find((x) => x.path === path)).filter((x): x is SitePage => !!x)
  if (!related.length) return ''
  return `<aside class="s-related" aria-label="Related guides"><div class="s-k">Keep reading</div><ul>${related.map((r) => `<li><a href="${r.path}">${esc(r.h1)}</a></li>`).join('')}</ul></aside>`
}

function crumbs(p: SitePage): string {
  if (p.kind === 'landing') return ''
  return `<nav class="s-crumbs" aria-label="Breadcrumb"><a href="/">Inphinity</a> / ${p.kind === 'article' ? '<a href="/learn">Learn</a> / ' : ''}<span aria-current="page">${esc(p.kind === 'article' ? (p.short ?? p.h1) : 'Learn')}</span></nav>`
}

function faqBlock(p: SitePage): string {
  if (!p.faq?.length || p.kind === 'landing') return '' // the landing page places its FAQ itself
  return faqHtml(p.faq)
}

export function faqHtml(faq: NonNullable<SitePage['faq']>): string {
  return `<div class="s-faq">${faq.map((f) => `<details><summary>${esc(f.q)}</summary><div class="s-ans">${f.a}</div></details>`).join('')}</div>`
}

/** One whole page. */
export function renderPage(p: SitePage, assets: SiteAssets): string {
  const article = p.kind === 'landing'
    ? p.body.replace('FAQ_PLACEHOLDER', p.faq ? faqHtml(p.faq) : '')
    : `<main class="s-main s-read" id="main">
${crumbs(p)}
<article>
<header class="s-ahead">${p.eyebrow ? `<div class="s-k">${esc(p.eyebrow)}</div>` : ''}<h1>${esc(p.h1)}</h1>${p.lead ? `<p class="s-lead">${p.lead}</p>` : ''}${p.kind === 'article' ? `<p class="s-meta">Updated <time datetime="${p.updated}">${fmtDate(p.updated)}</time> · ${readMinutes(p)} min read</p>` : ''}</header>
${p.body}
${faqBlock(p)}
</article>
${learnNav(p)}
<section class="s-cta-band"><div><div class="s-k">Try it</div><p>Browse live stock indexes on Base, or build your own in one transaction.</p></div><div class="s-ctas"><a class="s-btn s-btn-signal" href="/indexes" data-cta="article-open-app">Browse indexes</a><a class="s-btn" href="/create" data-cta="article-create">Build an index</a></div></section>
</main>`
  return `<!DOCTYPE html>
<html lang="en">
${head(p, assets)}
<body class="s-body">
<a class="s-skip" href="#main">Skip to content</a>
${header(p)}
${article}
${footer()}
</body>
</html>
`
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const fmtDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}` }
export const readMinutes = (p: SitePage) => Math.max(2, Math.round(stripTags(p.body).split(' ').length / 220))

/** sitemap.xml: the site pages plus the app's public pages. */
export function sitemap(appPaths: string[] = ['/indexes', '/create', '/stocks', '/feed', '/disclosures']): string {
  const urls = [
    ...PAGES.map((p) => ({ loc: canonicalOf(p.path), lastmod: p.updated, priority: p.kind === 'landing' ? '1.0' : p.kind === 'hub' ? '0.8' : '0.7' })),
    ...appPaths.map((path) => ({ loc: canonicalOf(path), lastmod: undefined as string | undefined, priority: path === '/indexes' ? '0.9' : '0.5' })),
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`
}

/** Where each page is written in dist/: `/` → index.html, `/learn/x` → learn/x/index.html. */
export const outFile = (path: string) => (path === '/' ? 'index.html' : `${path.slice(1)}/index.html`)
