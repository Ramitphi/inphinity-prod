/**
 * Best-effort per-instance, per-IP request limit for public API routes (/api/pnl, /api/stats), the same shape as the
 * limits in api/recommend.ts and src/lib/rpc-proxy.ts. Each Vercel function instance counts on its own, so this only
 * stops one client hammering one instance; the real limit is a Vercel WAF rule (security review, 26 Nov 2026).
 * Plain Web APIs only: Vercel runs it on Node, tests run it on bun.
 */
export function clientIp(request: Request): string {
  return request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}

export function createLimiter(perMinute: number, windowMs = 60_000) {
  const hits = new Map<string, { start: number; n: number }>()
  return {
    /** True when this request goes over the limit. */
    limited(request: Request, t = Date.now()): boolean {
      if (hits.size > 5_000) for (const [k, h] of hits) if (t - h.start > windowMs) hits.delete(k)
      const ip = clientIp(request)
      const h = hits.get(ip)
      if (!h || t - h.start > windowMs) { hits.set(ip, { start: t, n: 1 }); return false }
      return ++h.n > perMinute
    },
    reset() { hits.clear() },
  }
}

export const tooMany = () =>
  Response.json({ error: 'too many requests' }, { status: 429, headers: { 'retry-after': '60', 'cache-control': 'no-store' } })

/**
 * Keeps one value for `ttlMs` per instance, so query-string variants that miss the CDN cache (`/api/stats?x=1`)
 * don't each run the full-table aggregate. Concurrent callers share the same in-flight promise; a failure is not kept.
 */
export function memo<T>(ttlMs: number) {
  let hit: { at: number; value: Promise<T> } | null = null
  return {
    get(load: () => Promise<T>, t = Date.now()): Promise<T> {
      if (hit && t - hit.at < ttlMs) return hit.value
      const value = load()
      const entry = { at: t, value }
      hit = entry
      value.catch(() => { if (hit === entry) hit = null })
      return value
    },
    reset() { hit = null },
  }
}

/**
 * `memo` with a key: one value per key for `ttlMs` per instance, at most `max` keys (the oldest is dropped). For
 * routes whose answer depends on a few query parameters (/api/nav-history), so a burst that misses the CDN cache
 * shares one chain read per key. A failure is not kept.
 */
export function memoBy<T>(ttlMs: number, max = 200) {
  const hits = new Map<string, { at: number; value: Promise<T> }>()
  return {
    get(key: string, load: () => Promise<T>, t = Date.now()): Promise<T> {
      const hit = hits.get(key)
      if (hit && t - hit.at < ttlMs) return hit.value
      const value = load()
      hits.delete(key)
      hits.set(key, { at: t, value })
      if (hits.size > max) hits.delete(hits.keys().next().value as string)
      value.catch(() => { if (hits.get(key)?.value === value) hits.delete(key) })
      return value
    },
    reset() { hits.clear() },
  }
}

