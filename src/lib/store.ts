/**
 * Server storage in Vercel Blob: small JSON documents.
 *   feed/stories.json  the stories served by /api/feed (rolling window)
 *   feed/state.json    ids already seen, retry counts, the ticker→CIK map, the last run time
 *   feed/metrics.json  per-story and per-run records for evals (/api/metrics)
 *   rooms/…            index rooms (src/lib/rooms.ts has the key layout): one blob per post, listed by prefix
 *
 * Credentials, either of:
 * - OIDC (how Vercel connects new stores): `BLOB_STORE_ID` in the env, plus a short-lived Vercel OIDC token that
 *   Vercel adds to each function request (`x-vercel-oidc-token`, or `VERCEL_OIDC_TOKEN`). No long-lived secret.
 * - A read-write token: `BLOB_READ_WRITE_TOKEN` (older stores).
 * With neither, the caller gets null and the app stays on the sample stories. `BLOB_ACCESS` must match the store's
 * access ("private" is the default and recommended, so metrics and state are not public). Server-only.
 */
import { del, get, list, put } from '@vercel/blob'

export const KEYS = { stories: 'feed/stories.json', state: 'feed/state.json', metrics: 'feed/metrics.json', recommendSpend: 'feed/recommend-spend.json' } as const

/** One key from `list`, with a version that changes on every write (the blob's ETag), for caching bodies. */
export type ListedKey = { key: string; version: string }

export type ListOptions = { limit?: number; cursor?: string }
/** A page of keys in ascending key order; `cursor` is null on the last page. */
export type ListPage = { items: ListedKey[]; cursor: string | null }

export type WriteOptions = {
  /** false: refuse to replace an existing key and throw `KeyExists` instead. Default true. */
  overwrite?: boolean
}

export interface Store {
  read<T>(key: string): Promise<T | null>
  write(key: string, value: unknown, opts?: WriteOptions): Promise<void>
  /** Keys starting with `prefix`, in ascending (lexicographic) order, a page at a time. */
  list(prefix: string, opts?: ListOptions): Promise<ListPage>
  delete(key: string): Promise<void>
}

/** Thrown by `write(…, { overwrite: false })` when the key already exists. */
export class KeyExists extends Error {
  constructor(readonly key: string) { super(`${key} already exists`) }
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
  const read = async <T>(key: string) => {
    const res = await get(key, { access, ...auth, useCache: false })
    if (!res || res.statusCode !== 200) return null
    return JSON.parse(await new Response(res.stream).text()) as T
  }
  return {
    read,
    async write(key, value, opts) {
      const overwrite = opts?.overwrite ?? true
      try {
        await put(key, JSON.stringify(value), {
          access, ...auth, contentType: 'application/json', addRandomSuffix: false, allowOverwrite: overwrite, cacheControlMaxAge: 60,
        })
      } catch (e) {
        // The SDK has no dedicated "already exists" error; check before reporting one.
        if (!overwrite && (await read(key).catch(() => null)) !== null) throw new KeyExists(key)
        throw e
      }
    },
    async list(prefix, opts) {
      const res = await list({ ...auth, prefix, limit: opts?.limit, cursor: opts?.cursor })
      // Blob lists in pathname order; sort anyway so a page is always ascending.
      const items = res.blobs.map((b) => ({ key: b.pathname, version: b.etag })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      return { items, cursor: res.hasMore && res.cursor ? res.cursor : null }
    },
    async delete(key) {
      await del(key, auth)
    },
  }
}

/** In-memory store for tests and dry runs. `list` pages are cursor = offset into the sorted matching keys. */
export function memoryStore(init: Record<string, unknown> = {}): Store & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(init)
  const versions = new Map<string, number>()
  let writes = 0
  const bump = (key: string) => versions.set(key, ++writes)
  for (const k of Object.keys(data)) bump(k)
  return {
    data,
    read<T>(key: string) { return Promise.resolve(key in data ? (structuredClone(data[key]) as T) : null) },
    write(key, value, opts) {
      if (opts?.overwrite === false && key in data) return Promise.reject(new KeyExists(key))
      data[key] = structuredClone(value)
      bump(key)
      return Promise.resolve()
    },
    list(prefix, opts) {
      const keys = Object.keys(data).filter((k) => k.startsWith(prefix)).sort()
      const start = Number(opts?.cursor ?? 0) || 0
      const limit = Math.max(1, Math.min(opts?.limit ?? 1000, 1000))
      const items = keys.slice(start, start + limit).map((key) => ({ key, version: String(versions.get(key)) }))
      return Promise.resolve({ items, cursor: start + limit < keys.length ? String(start + limit) : null })
    },
    delete(key) {
      delete data[key]
      versions.delete(key)
      return Promise.resolve()
    },
  }
}
