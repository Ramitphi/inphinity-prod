/**
 * GET /api/geo → { blocked, unknown }: whether buying and creating are off where this request comes from, from
 * Vercel's IP geolocation headers (`geoAnswer` in src/lib/geo.ts). For the iOS app, which can't read the web's
 * middleware cookie (DECISIONS §46). Only the restriction is returned, never the country or region. Per request, so
 * never cached; selling and redeeming don't depend on it.
 */
import { geoAnswer } from '../src/lib/geo.js'

export function GET(request: Request): Response {
  return Response.json(geoAnswer(request.headers), { headers: { 'cache-control': 'private, no-store' } })
}
