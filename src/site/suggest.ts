/**
 * The language suggestion (DECISIONS §54): a small bar offering this page in the visitor's language. Nobody is
 * redirected, and the HTML is the same for every visitor and every search engine. The bar is added in the browser
 * after the page loads, fixed to the bottom so nothing on the page moves. This is the pattern Google recommends over
 * redirecting by location.
 *
 * Which language: the one they picked before (cookie), else their browser's, else their country's (the geo cookie
 * the middleware sets), and only when this page exists in it (its `hreflang` links). Taking the offer or closing the
 * bar records a choice, so it isn't shown again.
 */
import { parseGeo, GEO_COOKIE } from '../lib/geo.js'
import { isLang, LANG_COOKIE, LANGS, LOCALE, preferredLang, type Lang } from './i18n.js'

/** The bar's words, in the language it offers. */
export const SUGGEST_TEXT: Record<Lang, { text: string; go: string; close: string }> = {
  en: { text: 'This page is also in English.', go: 'Read in English', close: 'Close' },
  es: { text: 'Esta página también está en español.', go: 'Leer en español', close: 'Cerrar' },
  'pt-BR': { text: 'Esta página também está em português.', go: 'Ler em português', close: 'Fechar' },
  id: { text: 'Halaman ini juga tersedia dalam Bahasa Indonesia.', go: 'Baca dalam Bahasa Indonesia', close: 'Tutup' },
}

export const readCookie = (cookies: string, name: string) =>
  cookies.split(';').map((c) => c.trim().split('=')).find(([k]) => k === name)?.[1] ?? null

/**
 * What to offer on this page, or null. `alternates` maps each `hreflang` to its URL, as in the page's head.
 */
export function suggestion(o: {
  pageLang: string
  alternates: Record<string, string>
  cookies: string
  languages: readonly string[]
}): { lang: Lang; href: string } | null {
  const pageLang = LANGS.find((l) => LOCALE[l].htmlLang === o.pageLang)
  if (!pageLang) return null
  const picked = readCookie(o.cookies, LANG_COOKIE)
  const country = parseGeo(readCookie(o.cookies, GEO_COOKIE)).country
  const lang = preferredLang({ cookie: isLang(picked) ? picked : null, acceptLanguage: o.languages.join(','), country })
  if (lang === pageLang) return null
  const url = o.alternates[LOCALE[lang].htmlLang]
  if (!url) return null
  const path = url.startsWith('http') ? new URL(url).pathname : url
  return { lang, href: `${path}?lang=${lang}` }
}

/** Closing the bar keeps the page's language as the choice, for a year. */
export const dismissCookie = (pageLang: Lang) => `${LANG_COOKIE}=${pageLang}; Path=/; Max-Age=31536000; SameSite=Lax`

/** Add the bar to the page, if there is something to offer. Called once the page is idle. */
export function showSuggestion(doc: Document = document): void {
  const alternates: Record<string, string> = {}
  for (const l of doc.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')) {
    const h = l.getAttribute('hreflang')
    if (h && h !== 'x-default') alternates[h] = l.href
  }
  const pageLang = doc.documentElement.lang
  const s = suggestion({ pageLang, alternates, cookies: doc.cookie, languages: navigator.languages ?? [navigator.language] })
  if (!s) return
  const t = SUGGEST_TEXT[s.lang]
  const bar = doc.createElement('aside')
  bar.className = 's-langbar'
  bar.lang = LOCALE[s.lang].htmlLang
  bar.setAttribute('aria-label', t.text)
  const text = doc.createElement('p')
  text.textContent = t.text
  const go = doc.createElement('a')
  go.className = 's-btn s-btn-signal'
  go.href = s.href
  go.hreflang = LOCALE[s.lang].htmlLang
  go.textContent = t.go
  go.setAttribute('data-cta', `lang-suggest-${s.lang}`)
  const close = doc.createElement('button')
  close.type = 'button'
  close.className = 's-langbar-x'
  close.setAttribute('aria-label', t.close)
  close.setAttribute('data-cta', 'lang-suggest-close')
  close.textContent = '×'
  close.addEventListener('click', () => {
    const page = LANGS.find((l) => LOCALE[l].htmlLang === pageLang)
    if (page) doc.cookie = dismissCookie(page)
    bar.remove()
  })
  bar.append(text, go, close)
  doc.body.append(bar)
}
