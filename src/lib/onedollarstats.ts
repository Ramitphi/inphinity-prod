/**
 * OneDollarStats (DECISIONS §48): simple page-view and event counts, next to Vercel Web Analytics and PostHog.
 *
 * Checked in the package (0.0.25, pinned exactly) before adding it:
 * - **Nothing stored in the browser:** no cookies, localStorage or sessionStorage, so no consent banner (Ramit).
 * - **What it sends:** the page URL with the query string and hash removed, an external referrer, UTM tags, and the
 *   properties we pass. Custom events get the same cleaned properties as every other provider (`clean` in
 *   analytics.ts: no wallet address, transaction hash or exact amount), as strings, which is what it accepts.
 * - **Where:** https://collector.onedollarstats.com/events, by image beacon first, then sendBeacon or fetch, so the
 *   CSP allows that host for img-src and connect-src (vercel.json). It skips localhost and automated browsers.
 * Page views are collected automatically, including in-app navigation (it follows pushState and popstate).
 */
import { configure, event } from 'onedollarstats'
import { toStringProps } from './analytics'

let started = false

/**
 * The site name OneDollarStats files events under. It defaults to the page's hostname, and production runs on
 * www.inphinity.trade (the apex redirects there), so events never matched the `inphinity.trade` site in the dashboard
 * (DECISIONS §48 update, 7 Dec 2026). Production reports as `inphinity.trade`; staging and previews keep their own
 * hostname, so test visits stay out of the production numbers.
 */
export function oneDollarHostname(hostname: string): string | undefined {
  return hostname === 'www.inphinity.trade' || hostname === 'inphinity.trade' ? 'inphinity.trade' : undefined
}

export function startOneDollarStats() {
  if (started || typeof window === 'undefined') return
  try {
    const hostname = oneDollarHostname(window.location.hostname)
    configure(hostname ? { autocollect: true, hostname } : { autocollect: true })
    started = true
  } catch { /* analytics must never break the app */ }
}

/** One custom event, with properties already cleaned by `track` (analytics.ts). */
export function oneDollarEvent(name: string, props: Record<string, string | number | boolean | null | undefined>) {
  if (!started) return
  try {
    const p = toStringProps(props)
    const sent = Object.keys(p).length ? event(name, p) : event(name)
    void Promise.resolve(sent).catch(() => { /* a failed send must not surface */ })
  } catch { /* ignore */ }
}
