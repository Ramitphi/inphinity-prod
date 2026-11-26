/**
 * Storage for the ingested Feed: three small JSON documents in Vercel Blob.
 *   feed/stories.json  the stories served by /api/feed (rolling window)
 *   feed/state.json    ids already seen, retry counts, the ticker→CIK map, the last run time
 *   feed/metrics.json  per-story and per-run records for evals (/api/metrics)
 *
 * Credentials, either of:
 * - OIDC (how Vercel connects new stores): `BLOB_STORE_ID` in the env, plus a short-lived Vercel OIDC token that
 *   Vercel adds to each function request (`x-vercel-oidc-token`, or `VERCEL_OIDC_TOKEN`). No long-lived secret.
 * - A read-write token: `BLOB_READ_WRITE_TOKEN` (older stores).
 * With neither, the caller gets null and the app stays on the sample stories. `BLOB_ACCESS` must match the store's
 * access ("private" is the default and recommended, so metrics and state are not public). Server-only.
 */
import { get, put } from '@vercel/blob'

export const KEYS = { stories: 'feed/stories.json', state: 'feed/state.json', metrics: 'feed/metrics.json', recommendSpend: 'feed/recommend-spend.json', recommendLock: 'feed/recommend-lock.json' } as const

export interface Store {
  read<T>(key: string): Promise<T | null>
  write(key: string, value: unknown): Promise<void>
}

/** Why storeFromEnv returned null, for responses and notes. */
export const NO_STORE = 'No Blob store connected (neither BLOB_STORE_ID nor BLOB_READ_WRITE_TOKEN is set)'

/**
 * The Vercel Blob store from the environment, or null when no store is connected. Pass the incoming request so its
 * OIDC token is used explicitly; without it the SDK looks for the token in Vercel's request context and env.
 */
export function storeFromEnv(env: Record<string, string | undefined> = process.env, request?: Request): Store | null {
  const token = env.BLOB_READ_WRITE_TOKEN?.trim()
  const storeId = env.BLOB_STORE_ID?.trim()
  if (!token && !storeId) return null
  const oidcToken = request?.headers.get('x-vercel-oidc-token')?.trim() || undefined
  // OIDC first when the store id is set (Vercel's current way); the read-write token otherwise.
  const auth = storeId ? { storeId, ...(oidcToken ? { oidcToken } : {}) } : { token }
  const access = env.BLOB_ACCESS === 'public' ? 'public' : 'private'
  return {
    async read<T>(key: string) {
      const res = await get(key, { access, ...auth, useCache: false })
      if (!res || res.statusCode !== 200) return null
      return JSON.parse(await new Response(res.stream).text()) as T
    },
    async write(key, value) {
      await put(key, JSON.stringify(value), {
        access, ...auth, contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60,
      })
    },
  }
}

/** In-memory store for tests and dry runs. */
export function memoryStore(init: Record<string, unknown> = {}): Store & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(init)
  return {
    data,
    read<T>(key: string) { return Promise.resolve(key in data ? (structuredClone(data[key]) as T) : null) },
    write(key, value) { data[key] = structuredClone(value); return Promise.resolve() },
  }
}
