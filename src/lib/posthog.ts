/**
 * PostHog for funnels, paths and behaviour across pages (DECISIONS §35). It receives the same custom events as Vercel
 * Web Analytics (src/lib/analytics.ts) plus page views and page leaves.
 *
 * - **Cookieless, no banner (Ramit, 29 Nov):** `cookieless_mode: 'always'`. PostHog never stores anything in the
 *   browser (no cookies, no local or session storage); it counts a visitor with a hash of IP and user agent and a salt
 *   that changes daily, computed on PostHog's servers. So there is nothing to ask consent for, and no popup. The cost:
 *   a visitor is one "person" for a day on one device; there is no session replay and no wallet linking.
 * - **Through our own domain:** requests go to `/ingest`, which vercel.json forwards to PostHog US. The CSP stays
 *   `'self'` and ad blockers don't drop the events.
 * - **No on-screen text:** autocapture is off (it would record element text, including amounts); heatmap click
 *   positions are on.
 * - **URLs lose their query** (amounts from the Feed, share tags), keeping only the share channel (`cleanUrl`).
 *
 * Needs "Cookieless server hash mode" on in the PostHog project's settings; without it PostHog drops these events.
 * Off when `VITE_POSTHOG_KEY` is unset (local dev, previews without the key).
 */
import posthog from 'posthog-js'
import { cleanUrl } from './analytics'

const KEY = import.meta.env.VITE_POSTHOG_KEY?.trim()
let started = false

/** Starts PostHog once (main.tsx). */
export function startPosthog() {
  if (!KEY || started || typeof window === 'undefined') return
  started = true
  posthog.init(KEY, {
    api_host: '/ingest',
    ui_host: 'https://us.posthog.com',
    defaults: '2025-11-30',
    cookieless_mode: 'always',
    capture_pageview: 'history_change',
    capture_pageleave: true,
    autocapture: false,
    enable_heatmaps: true,
    capture_dead_clicks: false,
    disable_session_recording: true,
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
}

/** The same custom events Vercel gets (wired in main.tsx). */
export function capture(name: string, props: Record<string, string | number | boolean>) {
  if (started) posthog.capture(name, props)
}
