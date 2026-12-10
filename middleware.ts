/**
 * Vercel Routing Middleware: tags every page load with the visitor's country (Vercel IP geolocation) in a cookie that
 * the app reads to turn off buying and creating in the US, the UK and sanctioned regions (`src/lib/geo.ts`). Visitors
 * there can still browse, and sell or redeem what they hold. The in-app self-attestation stays as a second layer, since IP location
 * can be wrong or masked by a VPN.
 *
 * No `@vercel/functions` import: its root entry also loads OIDC and AWS credential helpers that need Node.js, and
 * middleware runs on the Edge runtime, so the import crashed every page (500 MIDDLEWARE_INVOCATION_FAILED on the
 * preview, 17 Nov). The two pieces used are plain HTTP: Vercel's geolocation request headers, and the
 * `x-middleware-next` response header that tells Vercel to continue to the page.
 */
import { GEO_COOKIE } from './src/lib/geo.js'
import { indexAddressOf, indexPreview, isCrawler, previewHtml } from './src/lib/og.js'
import { isLang, LANG_COOKIE } from './src/site/i18n.js'

export const config = {
  // Pages only: skip the hashed build assets, static files, API routes (api/feed.ts is CDN-cached, and Vercel
  // does not cache a response that sets a cookie) and the PostHog forwarding under /ingest
  matcher: ['/((?!assets/|api/|ingest/|favicon|.*\\.(?:js|css|svg|png|jpg|webp|ico|woff2?|txt|json|xml)$).*)'],
}

/** Vercel's "continue to the page" response, setting any cookies given. */
function next(cookies: string[] = []): Response {
  const headers = new Headers({ 'x-middleware-next': '1' })
  for (const c of cookies) headers.append('Set-Cookie', c)
  return new Response(null, { headers })
}

/**
 * A language the visitor picked (the footer's language links and the language suggestion carry `?lang=`, DECISIONS
 * §54): remember it for a year, so the suggestion stops offering another one. Nobody is ever redirected.
 */
export function languageChoice(request: Request): string | null {
  const lang = new URL(request.url).searchParams.get('lang')
  return isLang(lang) ? `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax; Secure` : null
}

/**
 * A link-preview crawler asking for an index page gets that index's preview tags (src/lib/og.ts), so a shared index
 * link unfurls as the index, not the generic card. Any failure (Bankr slow or down, unknown address) falls back to
 * the normal page with app.html's site-wide tags. People never take this path.
 */
async function indexPreviewFor(request: Request): Promise<Response | null> {
  const address = indexAddressOf(new URL(request.url).pathname)
  if (!address || !isCrawler(request.headers.get('user-agent'))) return null
  try {
    const res = await fetch(`https://api.bankr.bot/indexes/${address}?chain=base`, { signal: AbortSignal.timeout(2500) })
    if (!res.ok) return null
    const d = (await res.json()) as { symbol?: string; name?: string | null; components?: { symbol?: string }[] }
    if (!d.symbol) return null
    const html = previewHtml(indexPreview({ address, symbol: d.symbol, name: d.name, components: (d.components ?? []).map((c) => c.symbol ?? '') }))
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300, s-maxage=3600' } })
  } catch { return null }
}

/**
 * analytics.inphinity.trade shows the app's analytics page at every path (DECISIONS §44). Its `/` would otherwise be
 * the static landing page (DECISIONS §51), so that host is served the app's shell instead.
 */
export function analyticsHostRewrite(request: Request): Response | null {
  const url = new URL(request.url)
  if (!url.hostname.startsWith('analytics.')) return null
  return new Response(null, { headers: { 'x-middleware-rewrite': new URL('/app.html', url).toString() } })
}

export default async function middleware(request: Request) {
  const analytics = analyticsHostRewrite(request)
  if (analytics) return analytics
  const preview = await indexPreviewFor(request)
  if (preview) return preview
  const cookies: string[] = []
  const choice = languageChoice(request)
  if (choice) cookies.push(choice)
  const country = request.headers.get('x-vercel-ip-country')?.trim()
  const region = request.headers.get('x-vercel-ip-country-region')?.trim()
  if (country) {
    const value = encodeURIComponent(region ? `${country}-${region}` : country)
    // Middleware runs on every request, before Vercel's cache, so each visitor gets their own cookie
    cookies.push(`${GEO_COOKIE}=${value}; Path=/; Max-Age=3600; SameSite=Lax; Secure`)
  }
  return next(cookies)
}
