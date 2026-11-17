/**
 * Storage for the ingested Feed: three small JSON documents in Vercel Blob.
 *   feed/stories.json  the stories served by /api/feed (rolling window)
 *   feed/state.json    ids already seen, retry counts, the ticker→CIK map, the last run time
 *   feed/metrics.json  per-story and per-run records for evals (/api/metrics)
 *
 * `BLOB_READ_WRITE_TOKEN` is added to the project by Vercel when a Blob store is connected. Without it the caller
 * gets null and the app stays on the sample stories. `BLOB_ACCESS` must match the store's access ("private" is
 * the default and recommended, so metrics and state are not public). Server-only.
 */
import { get, put } from '@vercel/blob'

export const KEYS = { stories: 'feed/stories.json', state: 'feed/state.json', metrics: 'feed/metrics.json' } as const

export interface Store {
  read<T>(key: string): Promise<T | null>
  write(key: string, value: unknown): Promise<void>
}

/** The Vercel Blob store from the environment, or null when no store is connected. */
export function storeFromEnv(env: Record<string, string | undefined> = process.env): Store | null {
  const token = env.BLOB_READ_WRITE_TOKEN
  if (!token) return null
  const access = env.BLOB_ACCESS === 'public' ? 'public' : 'private'
  return {
    async read<T>(key: string) {
      const res = await get(key, { access, token, useCache: false })
      if (!res || res.statusCode !== 200) return null
      return JSON.parse(await new Response(res.stream).text()) as T
    },
    async write(key, value) {
      await put(key, JSON.stringify(value), {
        access, token, contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60,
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
