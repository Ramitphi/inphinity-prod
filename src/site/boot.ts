/**
 * Analytics for the marketing site, loaded once the page is idle (src/site/main.ts), exactly as in the app
 * (src/main.tsx): page views to Vercel Web Analytics, PostHog and OneDollarStats, cookieless with no consent popup
 * (DECISIONS §35). PostHog's library is most of the weight, so it never delays the page itself.
 */
import { inject, track as vercelTrack } from '@vercel/analytics'
import { cleanUrl, setSender, track } from '../lib/analytics'
import { capture, startPosthog } from '../lib/posthog'
import { oneDollarEvent, startOneDollarStats } from '../lib/onedollarstats'

startPosthog()
startOneDollarStats()
setSender((name, props) => { vercelTrack(name, props); capture(name, props); oneDollarEvent(name, props) })
inject({ beforeSend: (e) => ({ ...e, url: cleanUrl(e.url) }) })

/** A click on a call to action (`data-cta`) on the marketing site. */
export function cta(name: string, page: string) {
  track('site_cta_clicked', { cta: name, page })
}
