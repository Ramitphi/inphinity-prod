/**
 * The marketing site's only script (DECISIONS §51). The pages are static HTML and work without it; once the page is
 * idle it loads analytics (src/site/boot.ts) and the language suggestion (src/site/suggest.ts, DECISIONS §54), and it
 * reports clicks on calls to action (`data-cta`).
 */
import './site.css'

let boot: Promise<typeof import('./boot')> | null = null
const load = () => (boot ??= import('./boot'))

const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
const idle = (cb: () => void) => (w.requestIdleCallback ? w.requestIdleCallback(cb, { timeout: 3000 }) : window.setTimeout(cb, 1500))
idle(() => void load())
// The bar offering this page in the visitor's language (DECISIONS §54). Never a redirect; the HTML stays the same.
idle(() => void import('./suggest.js').then((m) => m.showSuggestion()).catch(() => undefined))

document.addEventListener('click', (ev) => {
  const el = (ev.target as Element | null)?.closest?.('[data-cta]')
  const name = el?.getAttribute('data-cta')
  if (name) void load().then((m) => m.cta(name, window.location.pathname))
})
