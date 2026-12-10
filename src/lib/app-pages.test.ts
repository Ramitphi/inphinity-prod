/// <reference types="bun" />
/**
 * The app's pages for search engines (DECISIONS §55): each route has its own title, description and canonical, in
 * its own copy of app.html that vercel.json serves, and the app sets the same title once it runs.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_PAGES, appShell, appShellFile, SITEMAP_APP_PATHS } from './app-pages'
import { pageTitle } from './og'
import { sitemap } from '../site/render'

const root = join(import.meta.dir, '..', '..')
const APP_HTML = readFileSync(join(root, 'app.html'), 'utf8')

describe('app pages', () => {
  test('titles at most 60 characters, descriptions 70–160, all different, and no page shares the landing title', () => {
    const pages = Object.values(APP_PAGES)
    for (const [path, m] of Object.entries(APP_PAGES)) {
      expect({ path, t: m.title.length <= 60, d: m.description.length >= 70 && m.description.length <= 160 }).toEqual({ path, t: true, d: true })
    }
    expect(new Set(pages.map((m) => m.title)).size).toBe(pages.length)
    expect(new Set(pages.map((m) => m.description)).size).toBe(pages.length)
    for (const m of pages) expect(m.title).not.toBe('Inphinity · Build your own index of tokenized stocks')
  })
  test('each shell carries its own head and keeps the app exactly as it is', () => {
    for (const [path, m] of Object.entries(APP_PAGES)) {
      const h = appShell(APP_HTML, path)
      expect(h).toContain(`<title>${m.title}</title>`)
      expect(h).toContain(`<link rel="canonical" href="${m.canonical}" />`)
      expect(h).toContain(`<meta name="robots" content="${m.index ? 'index, follow' : 'noindex, follow'}" />`)
      expect(h).toContain(`<meta property="og:url" content="https://inphinity.trade${path}" />`)
      expect(h.match(/<title>/g)?.length).toBe(1)
      // Everything outside the head is untouched: the same root element and scripts.
      expect(h.slice(h.indexOf('</head>'))).toBe(APP_HTML.slice(APP_HTML.indexOf('</head>')))
    }
    expect(() => appShell('<html></html>', '/create')).toThrow()
  })
  test('the app sets the same title on navigation, so the rendered page agrees with the HTML', () => {
    for (const [path, m] of Object.entries(APP_PAGES)) expect(pageTitle(path)).toBe(m.title)
  })
  test('wallet-specific and internal pages stay out of search; /stocks points at the readable list', () => {
    expect(APP_PAGES['/portfolio'].index).toBe(false)
    expect(APP_PAGES['/analytics'].index).toBe(false)
    expect(APP_PAGES['/stocks'].canonical).toBe('https://www.inphinity.trade/tokenized-stocks')
    expect(SITEMAP_APP_PATHS.sort()).toEqual(['/create', '/disclosures', '/feed', '/indexes'])
    const xml = sitemap()
    for (const p of ['/stocks', '/portfolio', '/analytics']) expect(xml).not.toContain(`inphinity.trade${p}</loc>`)
    expect(xml).toContain('<loc>https://www.inphinity.trade/indexes</loc>')
  })
  test('vercel.json serves each route its own shell, before the app fallback', () => {
    const rewrites = (JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as { rewrites: { source: string; destination: string }[] }).rewrites
    const fallback = rewrites.findIndex((r) => r.destination === '/app.html')
    for (const path of Object.keys(APP_PAGES)) {
      const i = rewrites.findIndex((r) => r.source === path)
      expect({ path, dest: rewrites[i]?.destination, before: i > -1 && i < fallback }).toEqual({ path, dest: `/${appShellFile(path)}`, before: true })
    }
  })
})
