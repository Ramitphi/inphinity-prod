import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, useSignMessage } from 'wagmi'
import { getAddress, type Address } from 'viem'
import { hideMessage, normalizeText, postMessage, type PublicPost, type RoomPostResponse, type RoomResponse } from '../lib/rooms'

/** The room refreshes every 15 seconds (the CDN keeps a response for 5). */
export const ROOM_POLL = 15_000

/**
 * Posts this browser just made or hid, kept for 30 s: the CDN may still serve a response from before them, and a
 * poll shouldn't make a new post vanish or a hidden one come back.
 */
const LOCAL_MS = 30_000
const recent = new Map<string, { added: { at: number; post: PublicPost }[]; hidden: Map<string, number> }>()
const local = (index: string) => {
  const k = index.toLowerCase()
  let r = recent.get(k)
  if (!r) recent.set(k, (r = { added: [], hidden: new Map() }))
  return r
}

function withLocal(index: string, data: RoomResponse): RoomResponse {
  const r = local(index)
  const now = Date.now()
  r.added = r.added.filter((a) => now - a.at < LOCAL_MS)
  for (const [id, at] of r.hidden) if (now - at >= LOCAL_MS) r.hidden.delete(id)
  const ids = new Set(data.posts.map((p) => p.id))
  const posts = [...r.added.map((a) => a.post).filter((p) => !ids.has(p.id)), ...data.posts]
    .filter((p) => !r.hidden.has(p.id))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  return { ...data, posts }
}

/** An error answer from /api/rooms: `status` lets the UI react (451 turns the composer read-only). */
export class RoomApiError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function readJson<T>(res: Response): Promise<T & { error?: string }> {
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!body) {
    throw new RoomApiError(
      res.ok ? 'Rooms need the server (they do not run under `bun run dev`).' : `The room server is unavailable right now (HTTP ${res.status}). Try again shortly.`,
      res.ok ? 500 : res.status,
    )
  }
  if (!res.ok) throw new RoomApiError(typeof body.error === 'string' && body.error ? body.error : `The room server answered HTTP ${res.status}.`, res.status)
  return body
}

/** fetch, with a plain message when the request never reaches the server. */
async function call(url: string, init?: RequestInit): Promise<Response> {
  try { return await fetch(url, init) } catch {
    throw new RoomApiError("Could not reach Inphinity's server. Check your connection and try again.", 0)
  }
}

export function useRoom(index: Address | undefined) {
  return useQuery({
    queryKey: ['room', index?.toLowerCase()],
    queryFn: async () => withLocal(index!, await readJson<RoomResponse>(await call(`/api/rooms?index=${index}`))),
    enabled: !!index,
    refetchInterval: ROOM_POLL,
    retry: 1,
  })
}

async function send(body: Record<string, unknown>): Promise<PublicPost> {
  const res = await call('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const out = await readJson<Exclude<RoomPostResponse, { error: string }>>(res)
  return out.post
}

/** Signs the post in the connected wallet (EIP-191, no transaction) and sends it. */
export function usePostToRoom(index: Address) {
  const { address } = useAccount()
  const { signMessageAsync } = useSignMessage()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (raw: string) => {
      if (!address) throw new Error('Connect your wallet first.')
      const text = normalizeText(raw)
      const time = new Date().toISOString()
      const signature = await signMessageAsync({ message: postMessage(getAddress(index), text, time) })
      return send({ action: 'post', index, text, time, address, signature })
    },
    onSuccess: (post) => {
      local(index).added.push({ at: Date.now(), post })
      qc.setQueryData<RoomResponse>(['room', index.toLowerCase()], (d) => (d ? withLocal(index, d) : d))
    },
  })
}

/** Signs a hide request (owner or admin) and sends it. */
export function useHidePost(index: Address) {
  const { address } = useAccount()
  const { signMessageAsync } = useSignMessage()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (postId: string) => {
      if (!address) throw new Error('Connect your wallet first.')
      const time = new Date().toISOString()
      const signature = await signMessageAsync({ message: hideMessage(getAddress(index), postId, time) })
      return send({ action: 'hide', index, postId, time, address, signature })
    },
    onSuccess: (post) => {
      local(index).hidden.set(post.id, Date.now())
      qc.setQueryData<RoomResponse>(['room', index.toLowerCase()], (d) => (d ? withLocal(index, d) : d))
    },
  })
}
