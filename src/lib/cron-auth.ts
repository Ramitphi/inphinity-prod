/**
 * Checks `Authorization: Bearer <CRON_SECRET>` on the protected routes (api/cron/ingest.ts, api/metrics.ts).
 * Vercel Cron sends this header itself when the project has a CRON_SECRET env var. With no secret configured,
 * every request is refused. No browser-only code.
 */
export function authorized(request: Request, secret: string | undefined): boolean {
  if (!secret) return false
  const got = request.headers.get('authorization') ?? ''
  const want = `Bearer ${secret}`
  // Constant-time compare, so the response time doesn't leak how much of the secret matched.
  let diff = got.length ^ want.length
  for (let i = 0; i < want.length; i++) diff |= (got.charCodeAt(i) || 0) ^ want.charCodeAt(i)
  return diff === 0
}

export const unauthorized = () =>
  new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
