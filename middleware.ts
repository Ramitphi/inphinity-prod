/**
 * Vercel Routing Middleware: tags every page load with the visitor's country (Vercel IP geolocation) in a cookie that
 * the app reads to turn off trading and creating in the US, the UK and sanctioned regions (`src/lib/geo.ts`). Visitors
 * there can still browse the read-only pages. The in-app self-attestation stays as a second layer, since IP location
 * can be wrong or masked by a VPN.
 */
import { geolocation, next } from '@vercel/functions'
import { GEO_COOKIE } from './src/lib/geo'

export const config = {
  // Pages only: skip the hashed build assets, static files and API routes (api/feed.ts is CDN-cached, and Vercel
  // does not cache a response that sets a cookie)
  matcher: ['/((?!assets/|api/|favicon|.*\\.(?:js|css|svg|png|jpg|webp|ico|woff2?|txt|json)$).*)'],
}

export default function middleware(request: Request) {
  const { country, countryRegion } = geolocation(request)
  if (!country) return next()
  const value = encodeURIComponent(countryRegion ? `${country}-${countryRegion}` : country)
  // Middleware runs on every request, before Vercel's cache, so each visitor gets their own cookie
  return next({ headers: { 'Set-Cookie': `${GEO_COOKIE}=${value}; Path=/; Max-Age=3600; SameSite=Lax; Secure` } })
}
