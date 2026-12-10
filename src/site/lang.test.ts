/**
 * Offering a visitor's language (DECISIONS §54): which language, when the bar shows, and that nobody, person or
 * search engine, is ever redirected.
 */
import { describe, expect, test } from 'bun:test'
import middleware, { languageChoice } from '../../middleware'
import { browserLang, LANGS, LOCALE, preferredLang } from './i18n'
import { dismissCookie, readCookie, SUGGEST_TEXT, suggestion } from './suggest'

const CHROME = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const ALTS = {
  en: 'https://www.inphinity.trade/learn/redeem-index-tokens',
  es: 'https://www.inphinity.trade/es/aprende/canjear-tokens-de-indice',
  'pt-BR': 'https://www.inphinity.trade/pt-br/aprenda/resgatar-tokens-de-indice',
  id: 'https://www.inphinity.trade/id/belajar/menukarkan-token-indeks',
}
const on = (pageLang: string, cookies = '', languages: string[] = ['en-US']) => suggestion({ pageLang, alternates: ALTS, cookies, languages })

describe('which language', () => {
  test('the browser\'s first language, when the site has it', () => {
    expect(browserLang('id-ID,id;q=0.9,en-US;q=0.8')).toBe('id')
    expect(browserLang('pt-PT,pt;q=0.9')).toBe('pt-BR')
    expect(browserLang('es-419')).toBe('es')
    expect(browserLang('en-GB,en;q=0.9,id;q=0.8')).toBe('en')
    expect(browserLang('de-DE,de;q=0.9')).toBeNull()
    expect(browserLang('')).toBeNull()
  })
  test('the picked language wins, then the browser, then the country', () => {
    expect(preferredLang({ cookie: 'en', acceptLanguage: 'id', country: 'ID' })).toBe('en')
    expect(preferredLang({ acceptLanguage: 'en-US', country: 'ID' })).toBe('en') // an English browser in Jakarta reads English
    expect(preferredLang({ acceptLanguage: 'de-DE', country: 'ID' })).toBe('id')
    expect(preferredLang({ country: 'br' })).toBe('pt-BR')
    expect(preferredLang({ country: 'MX' })).toBe('es')
    expect(preferredLang({ country: 'IN' })).toBe('en')
    expect(preferredLang({ cookie: 'fr', country: 'ID' })).toBe('id')
  })
})

describe('the suggestion bar', () => {
  test('a visitor in Indonesia on an English page is offered the same page in Bahasa Indonesia', () => {
    expect(on('en', 'inphinity_geo=ID-JK', ['de-DE'])).toEqual({ lang: 'id', href: '/id/belajar/menukarkan-token-indeks?lang=id' })
    expect(on('en', '', ['id-ID', 'en'])).toEqual({ lang: 'id', href: '/id/belajar/menukarkan-token-indeks?lang=id' })
    expect(on('en', 'inphinity_geo=BR-SP', ['pt-BR'])).toEqual({ lang: 'pt-BR', href: '/pt-br/aprenda/resgatar-tokens-de-indice?lang=pt-BR' })
  })
  test('someone on a translated page who reads English is offered English', () => {
    expect(on('id', 'inphinity_geo=US-CA')).toEqual({ lang: 'en', href: '/learn/redeem-index-tokens?lang=en' })
  })
  test('nothing to offer: already in their language, an English browser abroad, a closed bar, no such page', () => {
    expect(on('en', 'inphinity_geo=IN-MH')).toBeNull()
    expect(on('id', 'inphinity_geo=ID', ['id-ID'])).toBeNull()
    expect(on('en', 'inphinity_geo=ID')).toBeNull() // English browser: stays English
    expect(on('en', `inphinity_geo=ID; ${dismissCookie('en').split(';')[0]}`, ['id-ID'])).toBeNull()
    expect(suggestion({ pageLang: 'en', alternates: { en: ALTS.en }, cookies: '', languages: ['id-ID'] })).toBeNull()
    expect(suggestion({ pageLang: 'fr', alternates: ALTS, cookies: '', languages: ['id-ID'] })).toBeNull()
  })
  test('words for every language, and closing remembers the page\'s language', () => {
    for (const l of LANGS) expect(Object.values(SUGGEST_TEXT[l]).every(Boolean)).toBe(true)
    expect(dismissCookie('id')).toBe('inphinity_lang=id; Path=/; Max-Age=31536000; SameSite=Lax')
    expect(readCookie('a=1; inphinity_lang=es; b=2', 'inphinity_lang')).toBe('es')
    expect(LOCALE['pt-BR'].htmlLang).toBe('pt-BR')
  })
})

describe('middleware: never a redirect', () => {
  const req = (path: string, h: Record<string, string> = {}) =>
    new Request(`https://www.inphinity.trade${path}`, { headers: { accept: 'text/html', 'user-agent': CHROME, ...h } })
  test('a visitor from Indonesia, and Googlebot, both get the page they asked for', async () => {
    for (const ua of [CHROME, 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)']) {
      const r = await middleware(req('/', { 'x-vercel-ip-country': 'ID', 'accept-language': 'id-ID', 'user-agent': ua }))
      expect(r.status).toBe(200)
      expect(r.headers.get('x-middleware-next')).toBe('1')
      expect(r.headers.get('location')).toBeNull()
    }
  })
  test('the footer\'s and the bar\'s ?lang= is remembered for a year, next to the geo cookie', async () => {
    expect(languageChoice(req('/?lang=en'))).toBe('inphinity_lang=en; Path=/; Max-Age=31536000; SameSite=Lax; Secure')
    expect(languageChoice(req('/?lang=fr'))).toBeNull()
    const r = await middleware(req('/id?lang=id', { 'x-vercel-ip-country': 'ID' }))
    const cookies = r.headers.getSetCookie()
    expect(cookies.some((c) => c.startsWith('inphinity_lang=id;'))).toBe(true)
    expect(cookies.some((c) => c.startsWith('inphinity_geo=ID;'))).toBe(true)
  })
})
