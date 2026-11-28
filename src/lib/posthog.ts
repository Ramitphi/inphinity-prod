/**
 * PostHog for per-person funnels, paths, retention and session replay (DECISIONS §35). It receives the same custom
 * events as Vercel Web Analytics (src/lib/analytics.ts) plus page views and page leaves.
 *
 * - **Through our own domain:** requests go to `/ingest`, which vercel.json forwards to PostHog US. The CSP stays
 *   `'self'` and ad blockers don't drop the events.
 * - **Nothing stored until the visitor accepts:** until then (and after "No thanks") PostHog runs in cookieless mode:
 *   no cookies or browser storage, an anonymous ID computed on PostHog's servers, no session replay. "Allow" turns on
 *   normal persistence (funnels across visits), the hashed-wallet link and replay. The choice is kept in this browser.
 * - **Replay masks every input and every number** (`.num`, `.mono`, `[data-ph-mask]`): amounts, balances, addresses.
 * - **No raw wallet address ever:** a connected wallet is linked as `w_` + SHA-256 of a fixed app prefix and the
 *   lower-case address, so the same wallet on a phone and a laptop counts as one person.
 * - **URLs lose their query** (amounts from the Feed, share tags), keeping only the share channel (`cleanUrl`).
 *
 * Off when `VITE_POSTHOG_KEY` is unset (local dev, previews without the key).
 */
import posthog from 'posthog-js'
import { cleanUrl, walletId } from './analytics'

const KEY = import.meta.env.VITE_POSTHOG_KEY?.trim()
const CONSENT_KEY = 'inphinity.analytics.consent'
export type Consent = 'granted' | 'denied' | 'pending'

export const posthogOn = !!KEY
let started = false

export function readConsent(): Consent {
  try {
    const v = localStorage.getItem(CONSENT_KEY)
    return v === 'granted' || v === 'denied' ? v : 'pending'
  } catch { return 'pending' }
}

/** Starts PostHog once (main.tsx). */
export function startPosthog() {
  if (!KEY || started || typeof window === 'undefined') return
  started = true
  posthog.init(KEY, {
    api_host: '/ingest',
    ui_host: 'https://us.posthog.com',
    defaults: '2025-11-30',
    capture_pageview: 'history_change',
    capture_pageleave: true,
    // Our own events only, plus click positions for heatmaps: autocapture would record element text (amounts).
    autocapture: false,
    enable_heatmaps: true,
    capture_dead_clicks: false,
    person_profiles: 'identified_only',
    // Consent: opted out (so cookieless) until "Allow", then normal persistence.
    opt_out_capturing_by_default: true,
    cookieless_mode: 'on_reject',
    disable_session_recording: true,
    session_recording: { maskAllInputs: true, maskTextSelector: '.num, .mono, [data-ph-mask]' },
    disable_surveys: true,
    before_send: (event) => {
      if (!event) return null
      const p = event.properties as Record<string, unknown> | undefined
      if (p) {
        for (const k of ['$current_url', '$referrer', '$prev_pageview_pathname']) {
          const v = p[k]
          if (typeof v === 'string' && /^https?:/.test(v)) p[k] = cleanUrl(v)
        }
      }
      return event
    },
  })
  if (readConsent() === 'granted') grant(false)
}

/** "Allow": persistent anonymous ID, the hashed-wallet link and masked replay. */
export function grant(store = true) {
  if (store) try { localStorage.setItem(CONSENT_KEY, 'granted') } catch { /* private mode */ }
  if (!started) return
  posthog.opt_in_capturing()
  posthog.startSessionRecording()
}

/** "No thanks": stays cookieless; nothing stored, no replay, no wallet link. */
export function deny() {
  try { localStorage.setItem(CONSENT_KEY, 'denied') } catch { /* private mode */ }
  if (!started) return
  posthog.stopSessionRecording()
  posthog.opt_out_capturing()
}

/** The same custom events Vercel gets (wired in main.tsx). */
export function capture(name: string, props: Record<string, string | number | boolean>) {
  if (started) posthog.capture(name, props)
}

/** Links this browser to a wallet (hashed), only after "Allow". */
export async function identifyWallet(address: string) {
  if (!started || readConsent() !== 'granted') return
  posthog.identify(await walletId(address))
}

/** On disconnect: a fresh anonymous ID, so the next wallet isn't merged with this one. */
export function resetPerson() {
  if (started && readConsent() === 'granted') posthog.reset()
}
