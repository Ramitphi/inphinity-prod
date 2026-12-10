/**
 * The marketing site (DECISIONS §51): every page carries what search engines and link previews read, the copy keeps
 * the compliance lines (AGENTS.md), and every internal link goes somewhere that exists.
 */
import { describe, expect, test } from 'bun:test'
import { LANDING, LEARN_PAGES, PAGES } from './content'
import { CANONICAL, outFile, renderPage, sitemap, stripTags } from './render'

const ASSETS = { js: '/assets/site.js', css: ['/assets/site.css'] }
const html = new Map(PAGES.map((p) => [p.path, renderPage(p, ASSETS)]))
/** App routes the site links to (src/App.tsx). */
const APP_ROUTES = new Set(['/indexes', '/create', '/portfolio', '/stocks', '/feed', '/analytics', '/disclosures'])
const SECTIONS = new Set(['how', 'building', 'faq', 'main'])

describe('every page', () => {
  for (const p of PAGES) {
    const h = html.get(p.path)!
    test(`${p.path}: title, description, one h1, canonical, OG, JSON-LD`, () => {
      expect(p.title.length).toBeLessThanOrEqual(60)
      expect(p.description.length).toBeGreaterThanOrEqual(70)
      expect(p.description.length).toBeLessThanOrEqual(160)
      expect(h.match(/<h1[\s>]/g)?.length).toBe(1)
      expect(h).toContain(`<link rel="canonical" href="${CANONICAL}${p.path === '/' ? '/' : p.path}">`)
      expect(h).toContain('<meta property="og:image" content="https://www.inphinity.trade/og.png">')
      expect(h).toContain('<html lang="en">')
      for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        expect(() => { JSON.parse(m[1]) }).not.toThrow()
      }
    })
    test(`${p.path}: the compliance line and the non-US notice`, () => {
      expect(h).toContain('Not available to US persons')
      expect(h).toContain('Not affiliated with or endorsed by Coinbase, Base, Bankr or the companies')
      // "endorsed by" only ever appears inside the disclaimer, never as a claim.
      const text = stripTags(h)
      expect(text.split('endorsed by').length).toBe(text.split('with or endorsed by').length)
      expect(text).not.toMatch(/\b(partnered|partnership) with (Coinbase|Base|Bankr)\b/i)
    })
  }
  test('titles and descriptions are unique', () => {
    expect(new Set(PAGES.map((p) => p.title)).size).toBe(PAGES.length)
    expect(new Set(PAGES.map((p) => p.description)).size).toBe(PAGES.length)
  })
})

describe('links', () => {
  test('every internal link goes to a site page, an app route or a section that exists', () => {
    const paths = new Set(PAGES.map((p) => p.path))
    for (const [from, h] of html) {
      for (const m of h.matchAll(/href="(\/[^"]*)"/g)) {
        const href = m[1]
        if (href.startsWith('/assets/') || /\.(ico|png|css|js)$/.test(href)) continue
        const [path, hash] = href.split('#')
        const ok = paths.has(path || '/') || APP_ROUTES.has(path) || (path === '/' && (!hash || SECTIONS.has(hash)))
        expect({ from, href, ok }).toEqual({ from, href, ok: true })
      }
    }
  })
  test('the footer links every guide, on every page', () => {
    for (const h of html.values()) for (const l of LEARN_PAGES) expect(h).toContain(`href="${l.path}"`)
  })
  test('each guide links to at least two other guides in its body or related list', () => {
    for (const l of LEARN_PAGES) {
      const linked = new Set([...l.body.matchAll(/href="(\/learn\/[^"#]+)"/g)].map((m) => m[1]).concat(l.related ?? []))
      linked.delete(l.path)
      expect(linked.size).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('landing', () => {
  const h = html.get('/')!
  test('has the FAQ as structured data, and the hero calls to action', () => {
    expect(h).toContain('"@type":"FAQPage"')
    expect(h).not.toContain('FAQ_PLACEHOLDER')
    expect(h).toContain('href="/indexes" data-cta="hero-open-app"')
    expect(LANDING.faq?.length).toBeGreaterThanOrEqual(5)
  })
  test('loads only the site script and stylesheet, no inline scripts (the CSP is script-src self)', () => {
    const scripts = [...h.matchAll(/<script([^>]*)>/g)].map((m) => m[1])
    for (const s of scripts) expect(s.includes('application/ld+json') || s.includes('src="/assets/site.js"')).toBe(true)
  })
})

describe('sitemap and files', () => {
  test('lists every site page and the app home, on the canonical host', () => {
    const xml = sitemap()
    for (const p of PAGES) expect(xml).toContain(`<loc>${CANONICAL}${p.path === '/' ? '/' : p.path}</loc>`)
    expect(xml).toContain(`<loc>${CANONICAL}/indexes</loc>`)
    expect(xml).not.toContain('inphinity.trade/api')
  })
  test('pages land where vercel.json routes them', () => {
    expect(outFile('/')).toBe('index.html')
    expect(outFile('/learn')).toBe('learn/index.html')
    expect(outFile('/learn/redeem-index-tokens')).toBe('learn/redeem-index-tokens/index.html')
  })
})
