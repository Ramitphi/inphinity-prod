/// <reference types="bun" />
import { afterEach, describe, expect, test } from 'bun:test'
import middleware from '../../middleware'
import { OG_IMAGE, indexAddressOf, indexPreview, isCrawler, pageTitle, previewHtml } from './og'

const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f'
const UA = {
  x: 'Twitterbot/1.0',
  tg: 'TelegramBot (like TwitterBot)',
  fc: 'Mozilla/5.0 (compatible; FarcasterBot/0.1; +https://farcaster.xyz)',
  slack: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  person: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
}

describe('og', () => {
  test('crawlers yes, people no', () => {
    for (const ua of [UA.x, UA.tg, UA.fc, UA.slack]) expect(isCrawler(ua)).toBe(true)
    expect(isCrawler(UA.person)).toBe(false)
    expect(isCrawler(null)).toBe(false)
  })
  test('index paths', () => {
    expect(indexAddressOf(`/index/${MAG7.toUpperCase().replace('0X', '0x')}`)).toBe(MAG7)
    expect(indexAddressOf('/index/0x123')).toBeNull()
    expect(indexAddressOf('/feed')).toBeNull()
  })
  test('index preview text: facts and tickers, no prices, no notice', () => {
    const p = indexPreview({ address: MAG7, symbol: 'MAG7', name: 'Magnificent 7', components: ['AAPLc', 'NVDAc', 'MSFTc', 'GOOGLc', 'AMZNc', 'METAc', 'TSLAc'] })
    expect(p.title).toBe('MAG7 (Magnificent 7): an index of 7 tokenized stocks on Base')
    expect(p.description).toContain('AAPL, NVDA, MSFT, GOOGL, AMZN, META and 1 more.')
    expect(p.description).not.toMatch(/not available|not an offer/i)
    expect(p.url).toBe(`https://inphinity.trade/index/${MAG7}`)
  })
  test('html escapes names and carries the large image card', () => {
    const html = previewHtml(indexPreview({ address: MAG7, symbol: '<x>', name: 'a "b"', components: ['AAPLc'] }))
    expect(html).not.toContain('<x>')
    expect(html).toContain('&lt;x&gt;')
    expect(html).toContain('a &quot;b&quot;')
    expect(html).toContain('summary_large_image')
    expect(html).toContain(OG_IMAGE)
  })
  test('page titles', () => {
    expect(pageTitle('/')).toBe('Inphinity app: buy, sell and redeem stock index tokens')
    expect(pageTitle('/indexes')).toBe(pageTitle('/'))
    expect(pageTitle('/feed')).toBe('Stock news for index ideas | Inphinity')
    expect(pageTitle(`/index/${MAG7}`)).toBe('Index · Inphinity')
    expect(pageTitle(`/index/${MAG7}`, 'MAG7')).toBe('MAG7 · Inphinity')
    expect(pageTitle('/nope')).toBe('Inphinity')
  })
})

describe('middleware link previews', () => {
  const real = globalThis.fetch
  afterEach(() => { globalThis.fetch = real })
  const req = (path: string, ua: string, h: Record<string, string> = {}) =>
    new Request(`https://www.inphinity.trade${path}`, { headers: { 'user-agent': ua, ...h } })
  const bankr = (body: unknown, status = 200) => {
    globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch
  }

  test('a crawler on an index page gets that index\'s tags', async () => {
    bankr({ symbol: 'MAG7', name: 'MAG7', components: [{ symbol: 'AAPLc' }, { symbol: 'NVDAc' }] })
    const res = await middleware(req(`/index/${MAG7}?ref=x-abc`, UA.x))
    expect(res.headers.get('content-type')).toContain('text/html')
    const html = await res.text()
    expect(html).toContain('<meta property="og:title" content="MAG7: an index of 2 tokenized stocks on Base">')
    expect(html).toContain('AAPL, NVDA.')
  })
  test('people get the app (no preview page) and their location cookie', async () => {
    bankr({ symbol: 'MAG7', components: [] })
    const res = await middleware(req(`/index/${MAG7}`, UA.person, { 'x-vercel-ip-country': 'IN' }))
    expect(res.headers.get('x-middleware-next')).toBe('1')
    expect(res.headers.get('set-cookie')).toContain('inphinity_geo=IN')
  })
  test('Bankr down or unknown index: a crawler falls back to the normal page', async () => {
    bankr({ error: 'not found' }, 404)
    expect((await middleware(req(`/index/${MAG7}`, UA.x))).headers.get('x-middleware-next')).toBe('1')
    globalThis.fetch = (() => Promise.reject(new Error('timeout'))) as unknown as typeof fetch
    expect((await middleware(req(`/index/${MAG7}`, UA.x))).headers.get('x-middleware-next')).toBe('1')
  })
  test('a crawler on another page gets the normal page (index.html tags)', async () => {
    expect((await middleware(req('/feed', UA.x))).headers.get('x-middleware-next')).toBe('1')
  })
  test('search engines are pointed at the readable index page (DECISIONS §53); shares keep the app link', () => {
    const p = indexPreview({ address: MAG7, symbol: 'MAG7', name: 'Magnificent 7', components: ['AAPLc'] })
    expect(p.canonical).toBe('https://www.inphinity.trade/stock-indexes/mag7')
    const html = previewHtml(p)
    expect(html).toContain('<link rel="canonical" href="https://www.inphinity.trade/stock-indexes/mag7">')
    expect(html).toContain(`<meta property="og:url" content="https://inphinity.trade/index/${MAG7}">`)
    expect(indexPreview({ address: MAG7, symbol: '🚀', components: [] }).canonical).toBeUndefined()
  })
})
