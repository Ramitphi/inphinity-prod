/**
 * The marketing site (DECISIONS §51, §52): every page, in every language, carries what search engines and link
 * previews read; the copy keeps the compliance lines (AGENTS.md); every internal link goes somewhere that exists;
 * translations point at each other; and vercel.json, robots.txt and llms.txt agree with the pages.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LANGS, langOfPath, LOCALE, pathOf, SITE_PATHS, UI, type PageKey } from './i18n.js'
import { llmsFullTxt, llmsTxt } from './llms.js'
import { ALL_PAGES, BY_LANG, guidesOf, pageOf } from './pages.js'
import { canonicalOf, CANONICAL, outFile, renderPage, sitemap, stripTags } from './render.js'

const ASSETS = { js: '/assets/site.js', css: ['/assets/site.css'] }
const html = new Map(ALL_PAGES.map((p) => [p.path, renderPage(p, ASSETS)]))
/** App routes the site links to (src/App.tsx). */
const APP_ROUTES = new Set(['/indexes', '/create', '/portfolio', '/stocks', '/feed', '/analytics', '/disclosures'])
const SECTIONS = new Set(['how', 'building', 'faq', 'main'])
/** The stock and index lists, rendered by api/market.ts (market.test.ts covers them). */
const MARKET_HUBS = new Set(LANGS.flatMap((l) => [LOCALE[l].stocks, LOCALE[l].indexes]))
const HOMES = new Set(LANGS.map((l) => pathOf(l, 'landing')))
const KEYS: PageKey[] = ['landing', 'learn', 'what-is', 'tokenized', 'buy', 'create', 'redeem', 'vs-etfs', 'mag7']
const root = join(import.meta.dir, '..', '..')

describe('languages', () => {
  test('every page exists in every language, at its translated path', () => {
    for (const l of LANGS) for (const k of KEYS) {
      const p = pageOf(l, k)
      expect({ l, k, path: p?.path }).toEqual({ l, k, path: pathOf(l, k) })
    }
    expect(ALL_PAGES.length).toBe(LANGS.length * KEYS.length)
    expect(new Set(ALL_PAGES.map((p) => p.path)).size).toBe(ALL_PAGES.length)
    expect(new Set(SITE_PATHS)).toEqual(new Set(ALL_PAGES.map((p) => p.path)))
  })
  test('each language lists its guides in the same order as English', () => {
    for (const l of LANGS) expect(guidesOf(l).map((p) => p.key)).toEqual(guidesOf('en').map((p) => p.key))
  })
  test('the path prefix tells the language', () => {
    for (const p of ALL_PAGES) expect(langOfPath(p.path)).toBe(p.lang)
  })
})

describe('every page', () => {
  for (const p of ALL_PAGES) {
    const h = html.get(p.path)!
    test(`${p.path}: title, description, one h1, canonical, OG, JSON-LD, lang`, () => {
      expect(p.title.length).toBeLessThanOrEqual(60)
      expect(p.description.length).toBeGreaterThanOrEqual(70)
      expect(p.description.length).toBeLessThanOrEqual(160)
      expect(h.match(/<h1[\s>]/g)?.length).toBe(1)
      expect(h).toContain(`<link rel="canonical" href="${canonicalOf(p.path)}">`)
      expect(h).toContain('<meta property="og:image" content="https://www.inphinity.trade/og.png">')
      expect(h).toContain(`<html lang="${LOCALE[p.lang].htmlLang}">`)
      expect(h).toContain(`<meta property="og:locale" content="${LOCALE[p.lang].og}">`)
      for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        expect(() => { JSON.parse(m[1]) }).not.toThrow()
      }
      expect(h).not.toContain('FAQ_PLACEHOLDER')
      expect(h).not.toContain('undefined')
    })
    test(`${p.path}: hreflang to every translation and x-default, matching the footer language links`, () => {
      for (const l of LANGS) {
        const alt = canonicalOf(pathOf(l, p.key as PageKey))
        expect(h).toContain(`<link rel="alternate" hreflang="${LOCALE[l].htmlLang}" href="${alt}">`)
        expect(h).toContain(`href="${pathOf(l, p.key as PageKey)}?lang=${l}" hreflang="${LOCALE[l].htmlLang}"`)
      }
      expect(h).toContain(`<link rel="alternate" hreflang="x-default" href="${canonicalOf(pathOf('en', p.key as PageKey))}">`)
      // Portuguese speakers anywhere (Portugal, Angola, Mozambique) are matched to the Brazilian Portuguese page.
      expect(h).toContain(`<link rel="alternate" hreflang="pt" href="${canonicalOf(pathOf('pt-BR', p.key as PageKey))}">`)
    })
    test(`${p.path}: the compliance line in its language`, () => {
      expect(h).toContain(UI[p.lang].legal)
      if (p.lang === 'en') {
        expect(h).toContain('Not available to US persons')
        expect(h).toContain('Not affiliated with or endorsed by Coinbase, Base, Bankr or the companies')
        // "endorsed by" only ever appears inside the disclaimer, never as a claim.
        const text = stripTags(h)
        expect(text.split('endorsed by').length).toBe(text.split('with or endorsed by').length)
        expect(text).not.toMatch(/\b(partnered|partnership) with (Coinbase|Base|Bankr)\b/i)
      }
    })
  }
  test('titles and descriptions are unique', () => {
    expect(new Set(ALL_PAGES.map((p) => p.title)).size).toBe(ALL_PAGES.length)
    expect(new Set(ALL_PAGES.map((p) => p.description)).size).toBe(ALL_PAGES.length)
  })
  test('every landing page keeps the same calls to action (analytics names stay in English)', () => {
    const ctas = (h: string) => [...h.matchAll(/data-cta="([^"]+)"/g)].map((m) => m[1]).sort()
    const en = ctas(html.get('/')!)
    for (const l of LANGS) expect(ctas(html.get(pathOf(l, 'landing'))!)).toEqual(en)
  })
  test('pages not in English say the app is in English', () => {
    for (const l of LANGS.filter((x) => x !== 'en')) {
      expect(html.get(pathOf(l, 'landing'))).toContain(UI[l].appNote)
      expect(html.get(pathOf(l, 'buy'))).toContain(UI[l].appNote)
    }
  })
})

describe('links', () => {
  test('every internal link goes to a site page, an app route or a section that exists', () => {
    const paths = new Set(ALL_PAGES.map((p) => p.path))
    for (const [from, h] of html) {
      for (const m of h.matchAll(/href="(\/[^"]*)"/g)) {
        const href = m[1]
        if (href.startsWith('/assets/') || /\.(ico|png|css|js)$/.test(href)) continue
        const [withQuery, hash] = href.split('#')
        const path = withQuery.split('?')[0]
        const ok = (paths.has(path || '/') && (!hash || (HOMES.has(path || '/') && SECTIONS.has(hash)))) || APP_ROUTES.has(path) || MARKET_HUBS.has(path)
        expect({ from, href, ok }).toEqual({ from, href, ok: true })
      }
    }
  })
  test('outside the language links, a page links only to site pages in its own language', () => {
    const paths = new Set(ALL_PAGES.map((p) => p.path))
    for (const p of ALL_PAGES) {
      const h = html.get(p.path)!.replace(/<nav class="s-langs"[\s\S]*?<\/nav>/, '')
      for (const m of h.matchAll(/href="(\/[^"#?]*)/g)) {
        const path = m[1] || '/'
        if (paths.has(path)) expect({ from: p.path, path, lang: langOfPath(path) }).toEqual({ from: p.path, path, lang: p.lang })
      }
    }
  })
  test('the footer links every guide of the page\'s language', () => {
    for (const p of ALL_PAGES) for (const g of guidesOf(p.lang)) expect(html.get(p.path)).toContain(`href="${g.path}"`)
  })
  test('each guide links to at least two other guides in its body or related list', () => {
    for (const l of LANGS) {
      const learn = pathOf(l, 'learn')
      for (const g of guidesOf(l)) {
        const inBody = [...g.body.matchAll(/href="([^"#]+)"/g)].map((m) => m[1]).filter((x) => x.startsWith(`${learn}/`))
        const linked = new Set(inBody.concat(g.related ?? []))
        linked.delete(g.path)
        expect({ page: g.path, n: linked.size >= 2 }).toEqual({ page: g.path, n: true })
      }
    }
  })
})

describe('landing', () => {
  for (const l of LANGS) {
    const h = html.get(pathOf(l, 'landing'))!
    test(`${l}: has the FAQ as structured data, and the hero calls to action`, () => {
      expect(h).toContain('"@type":"FAQPage"')
      expect(h).toContain('href="/indexes" data-cta="hero-open-app"')
      expect(BY_LANG[l].LANDING.faq?.length).toBe(BY_LANG.en.LANDING.faq?.length)
    })
  }
  test('loads only the site script and stylesheet, no inline scripts (the CSP is script-src self)', () => {
    for (const h of html.values()) {
      const scripts = [...h.matchAll(/<script([^>]*)>/g)].map((m) => m[1])
      for (const s of scripts) expect(s.includes('application/ld+json') || s.includes('src="/assets/site.js"')).toBe(true)
    }
  })
})

describe('sitemap, files and routing', () => {
  test('the sitemap lists every page in every language with its alternates, on the canonical host', () => {
    const xml = sitemap()
    for (const p of ALL_PAGES) expect(xml).toContain(`<loc>${canonicalOf(p.path)}</loc>`)
    expect(xml).toContain(`<loc>${CANONICAL}/indexes</loc>`)
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"')
    expect(xml.match(/hreflang="x-default"/g)?.length).toBe(ALL_PAGES.length)
    expect(xml).not.toContain('inphinity.trade/api')
  })
  test('pages land in dist/ where vercel.json routes them', () => {
    expect(outFile('/')).toBe('index.html')
    expect(outFile('/learn/redeem-index-tokens')).toBe('learn/redeem-index-tokens/index.html')
    expect(outFile('/es/aprende')).toBe('es/aprende/index.html')
    const rewrites = (JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as { rewrites: { source: string; destination: string }[] }).rewrites
    const fallback = rewrites.findIndex((r) => r.destination === '/app.html')
    for (const path of SITE_PATHS.filter((x) => x !== '/')) {
      // The first rewrite that matches wins; it must send the path to its page, before the app fallback.
      const i = rewrites.findIndex((r) => new RegExp(`^${r.source.replace(/:slug/g, '([^/]+)').replace(/\(\(\?!/g, '((?!')}$`).test(path))
      const r = rewrites[i]
      const slug = path.split('/').pop()!
      expect({ path, dest: r?.destination.replace(':slug', slug), beforeFallback: i < fallback }).toEqual({ path, dest: `/${outFile(path)}`, beforeFallback: true })
    }
  })
  test('robots.txt lets search and AI crawlers in, keeps every group off /api/, and names the sitemap', () => {
    const robots = readFileSync(join(root, 'public', 'robots.txt'), 'utf8')
    const groups = robots.split(/\n\s*\n/).filter((g) => /^User-agent:/m.test(g))
    expect(groups.length).toBeGreaterThanOrEqual(2)
    for (const g of groups) {
      expect(g).toContain('Disallow: /api/')
      expect(g).not.toMatch(/^Disallow: \/\s*$/m)
    }
    for (const bot of ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) expect(robots).toContain(`User-agent: ${bot}`)
    expect(robots).toContain('Sitemap: https://www.inphinity.trade/sitemap.xml')
  })
  test('llms.txt links every English guide and the other languages; llms-full.txt is clean Markdown', () => {
    const txt = llmsTxt()
    expect(txt.startsWith('# Inphinity\n')).toBe(true)
    for (const g of guidesOf('en')) expect(txt).toContain(`(${canonicalOf(g.path)})`)
    for (const l of LANGS.filter((x) => x !== 'en')) expect(txt).toContain(canonicalOf(pathOf(l, 'landing')))
    expect(txt).toContain('Not available to US persons')
    const full = llmsFullTxt()
    for (const g of guidesOf('en')) expect(full).toContain(`# ${g.h1}`)
    expect(full).not.toMatch(/<\/?[a-z][^>]*>/i)
    expect(full).not.toContain('FAQ_PLACEHOLDER')
    expect(full).toContain('not affiliated with or endorsed by Coinbase, Base, Bankr or the companies')
  })
})
