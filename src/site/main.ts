/**
 * The marketing site's only script (DECISIONS §51). The pages are static HTML and work without it; it only loads
 * analytics (src/site/boot.ts) once the page is idle, and reports clicks on calls to action (`data-cta`).
 */
import './site.css'

let boot: Promise<typeof import('./boot')> | null = null
const load = () => (boot ??= import('./boot'))

const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
if (w.requestIdleCallback) w.requestIdleCallback(() => void load(), { timeout: 3000 })
else window.setTimeout(() => void load(), 1500)

document.addEventListener('click', (ev) => {
  const el = (ev.target as Element | null)?.closest?.('[data-cta]')
  const name = el?.getAttribute('data-cta')
  if (name) void load().then((m) => m.cta(name, window.location.pathname))
})
