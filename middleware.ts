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

export const config = {
  // Pages only: skip the hashed build assets, static files and API routes (api/feed.ts is CDN-cached, and Vercel
  // does not cache a response that sets a cookie)
  matcher: ['/((?!assets/|api/|favicon|.*\\.(?:js|css|svg|png|jpg|webp|ico|woff2?|txt|json)$).*)'],
}

/** Vercel's "continue to the page" response, optionally adding headers to it. */
const next = (headers: Record<string, string> = {}) => new Response(null, { headers: { ...headers, 'x-middleware-next': '1' } })

export default function middleware(request: Request) {
  const country = request.headers.get('x-vercel-ip-country')?.trim()
  const region = request.headers.get('x-vercel-ip-country-region')?.trim()
  if (!country) return next()
  const value = encodeURIComponent(region ? `${country}-${region}` : country)
  // Middleware runs on every request, before Vercel's cache, so each visitor gets their own cookie
  return next({ 'Set-Cookie': `${GEO_COOKIE}=${value}; Path=/; Max-Age=3600; SameSite=Lax; Secure` })
}
