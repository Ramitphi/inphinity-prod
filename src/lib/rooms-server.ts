/**
 * Server side of index rooms (DECISIONS §12), used by `api/rooms.ts`. Everything it touches comes in `RoomDeps`, so
 * tests run it with a memory store, a local signature check and a fixed clock.
 *
 * Trust: the room (owner, name, symbol) is built here from Bankr's public API, never from the client. A post is
 * accepted only when its EIP-191 signature (EOA, ERC-1271 or ERC-6492, via viem's `verifyMessage` on Base) covers the
 * message the server rebuilds from the request, the signed time is within 5 minutes of the server's clock, the author
 * owns the room or holds at least ROOM_MIN_USD of the index at NAV, and the author has not posted in the last 30
 * seconds. Posting is refused (HTTP 451) from restricted locations (`src/lib/geo.ts`); reading is open.
 *
 * The `coin` action (DECISIONS §13) attaches the room's community coin once. It carries no signature: the server reads
 * the coin from Base (`launchInfo`) and requires Inphinity's launchpad, the room's owner as launcher and the room's
 * index as quote, so anyone may send it and only the real coin can land.
 */
import { createPublicClient, getAddress, http, isAddress, isHex, type Address, type Hex } from 'viem'
import { base } from 'viem/chains'
import { BANKR, BankrApiError, bankrApi, lensAbi, vaultAbi, type IndexDetail } from './bankr.js'
import { restriction } from './geo.js'
import { KeyExists, NO_STORE, storeFromEnv, type ListedKey, type Store } from './store.js'
import { readCoinOnchain, type CoinRead } from './community-server.js'
import { parseLaunchpadId } from './community.js'
import {
  COOLDOWN_MS, DEFAULT_MIN_USD, MAX_CHARS, MAX_SKEW_MS, PAGE_SIZE, buildRoom, coinKey, hideMessage, normalizeIndex, normalizeText,
  parsePostKey, parseTime, postId, postKey, postMessage, postsPrefix, qualifies, roomKey, textProblem, toPublic, welcomePost,
  type Post, type PublicPost, type Room, type RoomCoin, type RoomResponse,
} from './rooms.js'

export type RoomDeps = {
  /** null when no Blob store is connected: GET serves the welcome post only, POST answers 503. */
  store: Store | null
  /** Bankr's index detail; throws BankrApiError with status 404 for an unknown index. */
  loadIndex(index: Address): Promise<IndexDetail>
  /** True when `signature` is `address`'s EIP-191 signature of `message`. */
  verify(address: Address, message: string, signature: Hex): Promise<boolean>
  /** `address`'s holding of `index` valued at NAV, in USD. */
  holdingUsd(index: Address, address: Address): Promise<number>
  now(): number
  /** ROOM_MIN_USD: the smallest holding that may post. */
  minUsd: number
  /** ROOM_ADMINS: may hide posts in any room. */
  admins: Address[]
  /** Kept across requests by the function instance (api/rooms.ts); a fresh one per test. */
  cache: RoomCache
  /** COMMUNITY_LAUNCHPAD_ID: Inphinity's launchpad on Bankr's registry, or null while community coins are off. */
  launchpadId: bigint | null
  /** A token as Bankr's launch contracts hold it (`launchInfo`) plus its ERC-20 name and symbol; null for a stranger. */
  readCoin(token: Address): Promise<CoinRead | null>
}

/** Post bodies by key and version (posts only change when hidden), and rooms built without a store. */
export type RoomCache = { posts: Map<string, { version: string; post: Post }>; built: Map<string, { at: number; room: Room; welcome: Post }> }
export const createRoomCache = (): RoomCache => ({ posts: new Map(), built: new Map() })

/** ROOM_MIN_USD, default 1; anything unparsable or negative falls back to the default. */
export function parseMinUsd(v: string | undefined): number {
  const n = Number(v?.trim() || NaN)
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_MIN_USD
}

/** ROOM_ADMINS: comma-separated addresses; anything that isn't one is ignored. */
export const parseAdmins = (v: string | undefined): Address[] =>
  (v ?? '').split(',').map((s) => s.trim()).filter((s) => isAddress(s, { strict: false })).map((s) => getAddress(s))

/** The real dependencies: Vercel Blob, Bankr's API and Base mainnet (RPC_URL or the public RPC). */
export function depsFromEnv(env: Record<string, string | undefined>, request: Request, cache: RoomCache): RoomDeps {
  const client = createPublicClient({ chain: base, transport: http(env.RPC_URL?.trim() || undefined) })
  return {
    store: storeFromEnv(env, request),
    loadIndex: (index) => bankrApi.getIndex(index),
    verify: async (address, message, signature) => {
      try { return await client.verifyMessage({ address, message, signature }) } catch { return false }
    },
    holdingUsd: async (index, address) => {
      const [shares, nav] = await Promise.all([
        client.readContract({ address: index, abi: vaultAbi, functionName: 'balanceOf', args: [address] }),
        client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [index] }),
      ])
      // shares (18 decimals) × NAV per share (USD, 18 decimals) → USD in cents, then to a number
      return Number((shares * nav[2]) / 10n ** 34n) / 100
    },
    now: () => Date.now(),
    minUsd: parseMinUsd(env.ROOM_MIN_USD),
    admins: parseAdmins(env.ROOM_ADMINS),
    cache,
    launchpadId: parseLaunchpadId(env.COMMUNITY_LAUNCHPAD_ID),
    readCoin: (token) => readCoinOnchain(env, token),
  }
}

// ── Responses ──────────────────────────────────────────────────────────────────────────────────────────────────
const json = (body: unknown, status: number, cache = 'no-store', extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache, ...extra } })
const fail = (status: number, error: string, extra: Record<string, string> = {}) => json({ error }, status, 'no-store', extra)

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160)

// ── Rooms ──────────────────────────────────────────────────────────────────────────────────────────────────────
const BUILT_TTL_MS = 5 * 60_000

/** Builds the room and its welcome post from Bankr, or throws 404 when the index isn't one Inphinity lists. */
async function build(deps: RoomDeps, index: Address): Promise<{ room: Room; welcome: Post }> {
  const hit = deps.cache.built.get(index.toLowerCase())
  if (hit && deps.now() - hit.at < BUILT_TTL_MS) return hit
  let d: IndexDetail
  try { d = await deps.loadIndex(index) } catch (e) {
    if (e instanceof BankrApiError && (e.status === 404 || e.status === 400)) throw new HttpError(404, 'No Bankr index at this address on Base.')
    throw new HttpError(502, `Could not load the index from Bankr: ${errText(e)}`)
  }
  if (!qualifies(d)) throw new HttpError(404, 'Rooms are only for indexes Inphinity lists (made entirely of tokenized stocks).')
  const room = buildRoom(d, new Date(deps.now()))
  const out = { at: deps.now(), room, welcome: welcomePost(d, room) }
  deps.cache.built.set(index.toLowerCase(), out)
  return out
}

/**
 * The stored room, created on first request: the welcome post first (its key is fixed, so two first requests write
 * the same blob), then room.json without overwriting (the loser of a race reads the winner's).
 */
async function roomFor(deps: RoomDeps, index: Address): Promise<{ room: Room; welcome?: Post }> {
  const store = deps.store
  if (!store) return build(deps, index)
  const stored = await store.read<Room>(roomKey(index))
  if (stored) return { room: stored }
  const { room, welcome } = await build(deps, index)
  await store.write(postKey(index, Date.parse(welcome.time), welcome.id), welcome)
  try {
    await store.write(roomKey(index), room, { overwrite: false })
    return { room, welcome }
  } catch (e) {
    if (!(e instanceof KeyExists)) throw e
    return { room: (await store.read<Room>(roomKey(index))) ?? room }
  }
}

// ── Posts ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Post keys newest first, a page at a time, until `stop` says so or `maxKeys` have been seen. */
async function* keys(store: Store, index: Address, maxKeys: number): AsyncGenerator<ListedKey & { ms: number; id: string }> {
  let cursor: string | undefined
  let seen = 0
  do {
    const page = await store.list(postsPrefix(index), { limit: 100, cursor })
    for (const k of page.items) {
      const p = parsePostKey(k.key)
      if (!p) continue
      if (++seen > maxKeys) return
      yield { ...k, ...p }
    }
    cursor = page.cursor ?? undefined
  } while (cursor)
}

async function readPost(deps: RoomDeps, k: ListedKey): Promise<Post | null> {
  const hit = deps.cache.posts.get(k.key)
  if (hit && hit.version === k.version) return hit.post
  const post = await deps.store!.read<Post>(k.key)
  if (post) {
    if (deps.cache.posts.size > 5000) deps.cache.posts.clear()
    deps.cache.posts.set(k.key, { version: k.version, post })
  }
  return post
}

/** The latest visible posts, newest first. Reads keys in pages of 100 and stops after 1,000. */
async function visiblePosts(deps: RoomDeps, index: Address, limit = PAGE_SIZE): Promise<Post[]> {
  const out: Post[] = []
  let batch: ListedKey[] = []
  const flush = async () => {
    for (const p of await Promise.all(batch.map((k) => readPost(deps, k)))) if (p && !p.hidden && out.length < limit) out.push(p)
    batch = []
  }
  for await (const k of keys(deps.store!, index, 1000)) {
    batch.push(k)
    if (batch.length >= limit - out.length) await flush()
    if (out.length >= limit) break
  }
  await flush()
  return out
}

/** Milliseconds until `author` may post again (0 = now). Only posts signed in the last cooldown + skew can matter. */
async function cooldownLeft(deps: RoomDeps, index: Address, author: Address): Promise<number> {
  const now = deps.now()
  const since = now - COOLDOWN_MS - MAX_SKEW_MS
  let latest = 0
  for await (const k of keys(deps.store!, index, 1000)) {
    if (k.ms < since) break
    const p = await readPost(deps, k)
    if (p?.author && p.author.toLowerCase() === author.toLowerCase()) latest = Math.max(latest, Date.parse(p.createdAt))
  }
  return Math.max(0, latest + COOLDOWN_MS - now)
}

async function findPost(deps: RoomDeps, index: Address, id: string): Promise<ListedKey | null> {
  for await (const k of keys(deps.store!, index, 50_000)) if (k.id === id) return k
  return null
}

// ── Handlers ───────────────────────────────────────────────────────────────────────────────────────────────────
const moderators = (room: Room, admins: Address[]) =>
  [room.owner, ...admins].filter((a, i, all) => all.findIndex((b) => b.toLowerCase() === a.toLowerCase()) === i)

const isMod = (room: Room, admins: Address[], a: Address) => moderators(room, admins).some((m) => m.toLowerCase() === a.toLowerCase())

export function roomsHandler(deps: RoomDeps) {
  async function GET(request: Request): Promise<Response> {
    const index = normalizeIndex(new URL(request.url).searchParams.get('index'))
    if (!index) return fail(400, 'Missing or invalid index address (index=0x…).')
    try {
      const { room, welcome } = await roomFor(deps, index)
      const rules = { minUsd: deps.minUsd, maxChars: MAX_CHARS, cooldownSec: COOLDOWN_MS / 1000 }
      let posts: PublicPost[]
      let note: string | undefined
      if (!deps.store) {
        posts = welcome ? [toPublic(welcome)] : []
        note = `${NO_STORE}; only the welcome post is shown and posting is off.`
      } else posts = (await visiblePosts(deps, index)).map(toPublic)
      const body: RoomResponse = { room, posts, rules, moderators: moderators(room, deps.admins), ...(note ? { note } : {}) }
      return json(body, 200, 'public, s-maxage=5')
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message)
      console.error(`rooms GET failed: ${errText(e)}`)
      return fail(500, `Could not load the room: ${errText(e)}`)
    }
  }

  async function POST(request: Request): Promise<Response> {
    if (!deps.store) return fail(503, 'Posting is off: no storage is connected to this deployment yet. You can still read the room.')
    let body: Record<string, unknown>
    try {
      const raw: unknown = await request.json()
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not an object')
      body = raw as Record<string, unknown>
    } catch { return fail(400, 'Send a JSON object.') }

    const action = body.action
    if (action !== 'post' && action !== 'hide' && action !== 'coin') return fail(400, 'action must be "post", "hide" or "coin".')
    const index = normalizeIndex(body.index)
    if (!index) return fail(400, 'Missing or invalid index address.')
    if (action === 'coin') {
      try { return await attachCoin(index, body.token) } catch (e) {
        if (e instanceof HttpError) return fail(e.status, e.message)
        console.error(`rooms coin failed: ${errText(e)}`)
        return fail(500, `Could not attach the coin: ${errText(e)}`)
      }
    }
    if (typeof body.address !== 'string' || !isAddress(body.address, { strict: false })) return fail(400, 'Missing or invalid address.')
    const address = getAddress(body.address)
    const signature = body.signature
    if (typeof signature !== 'string' || !isHex(signature) || signature.length < 4 || signature.length > 20_000) return fail(400, 'Missing or invalid signature.')
    const time = typeof body.time === 'string' ? body.time : ''
    const ms = parseTime(time)
    if (ms === null) return fail(400, 'time must be an ISO timestamp (as toISOString() writes it).')
    const now = deps.now()
    if (Math.abs(now - ms) > MAX_SKEW_MS) return fail(400, 'The signed time is more than 5 minutes from ours. Check your device clock and sign again.')

    if (action === 'post') {
      const where = restriction(request.headers.get('x-vercel-ip-country'), request.headers.get('x-vercel-ip-country-region'))
      if (where) return fail(451, `Posting is not available in ${where}. You can still read the room.`)
    }

    try {
      const { room } = await roomFor(deps, index)
      return action === 'post'
        ? await createPost(room, address, typeof body.text === 'string' ? body.text : '', time, ms, signature)
        : await hidePost(room, address, typeof body.postId === 'string' ? body.postId : '', time, signature)
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message)
      console.error(`rooms POST failed: ${errText(e)}`)
      return fail(500, `Could not save: ${errText(e)}`)
    }
  }

  async function createPost(room: Room, author: Address, raw: string, time: string, ms: number, signature: Hex): Promise<Response> {
    const text = normalizeText(raw)
    const problem = textProblem(text)
    if (problem) return fail(400, problem)
    const message = postMessage(room.index, text, time)
    if (!(await deps.verify(author, message, signature))) return fail(401, 'The signature does not match this post and address. Sign again.')

    if (author.toLowerCase() !== room.owner.toLowerCase()) {
      let usd: number
      try { usd = await deps.holdingUsd(room.index, author) } catch (e) {
        return fail(503, `Could not check your ${room.symbol} balance on Base (${errText(e)}). Try again.`)
      }
      if (!(usd >= deps.minUsd) || usd <= 0) return fail(403, `Hold at least $${deps.minUsd} of ${room.symbol} (at NAV) to post.`)
    }

    const id = postId(author, message)
    const key = postKey(room.index, ms, id)
    const store = deps.store!
    if (await store.read(key)) return fail(409, 'This signed post was already used.')
    const wait = await cooldownLeft(deps, room.index, author)
    if (wait > 0) {
      const s = Math.ceil(wait / 1000)
      return fail(429, `One post every ${COOLDOWN_MS / 1000} seconds. Try again in ${s} s.`, { 'retry-after': String(s) })
    }
    const post: Post = { id, index: room.index, kind: 'user', author, text, time, createdAt: new Date(deps.now()).toISOString(), signature }
    try { await store.write(key, post, { overwrite: false }) } catch (e) {
      if (e instanceof KeyExists) return fail(409, 'This signed post was already used.')
      throw e
    }
    return json({ post: toPublic(post) }, 201)
  }

  async function hidePost(room: Room, by: Address, id: string, time: string, signature: Hex): Promise<Response> {
    if (!/^(?:[0-9a-f]{32}|welcome)$/.test(id)) return fail(400, 'Missing or invalid postId.')
    if (!(await deps.verify(by, hideMessage(room.index, id, time), signature))) return fail(401, 'The signature does not match this request and address. Sign again.')
    if (!isMod(room, deps.admins, by)) return fail(403, "Only the room's owner or an Inphinity admin can hide posts.")
    const k = await findPost(deps, room.index, id)
    const post = k && (await readPost(deps, k))
    if (!k || !post) return fail(404, 'No such post in this room.')
    if (post.hidden) return json({ post: toPublic(post) }, 200)
    const hidden: Post = { ...post, hidden: { by, at: new Date(deps.now()).toISOString() } }
    await deps.store!.write(k.key, hidden)
    deps.cache.posts.delete(k.key)
    return json({ post: toPublic(hidden) }, 200)
  }

  /**
   * Sets `room.coin` once, from what Base says about `token`. coin.json is written first without overwriting, so of two
   * racing attaches only one coin wins; a retry with the same coin finishes a half-done attach and answers 200.
   */
  async function attachCoin(index: Address, rawToken: unknown): Promise<Response> {
    if (deps.launchpadId === null) return fail(503, 'Community coins are not set up on this deployment yet.')
    if (typeof rawToken !== 'string' || !isAddress(rawToken, { strict: false })) return fail(400, 'Missing or invalid token address.')
    const token = getAddress(rawToken)
    const store = deps.store!
    const { room } = await roomFor(deps, index)
    const taken = room.coin ?? (await store.read<RoomCoin>(coinKey(index)))
    if (taken && taken.address.toLowerCase() !== token.toLowerCase()) return fail(409, `This room already has a community coin (${taken.symbol}).`)
    if (room.coin) return json({ room }, 200)

    let c: CoinRead | null
    try { c = await deps.readCoin(token) } catch (e) {
      return fail(503, `Could not read the coin on Base (${errText(e)}). Try again.`)
    }
    if (!c) return fail(404, "Bankr's launch contracts did not launch this token (or the launch is not visible yet). Try again in a few seconds.")
    if (c.launchpadId !== deps.launchpadId) return fail(403, "This coin was launched on another launchpad, not Inphinity's.")
    if (c.launcher.toLowerCase() !== room.owner.toLowerCase()) return fail(403, `This coin was not launched by the ${room.symbol} room's owner (the index's creator).`)
    if (c.quote.toLowerCase() !== room.index.toLowerCase()) return fail(403, `This coin is not priced in ${room.symbol}.`)

    const coin: RoomCoin = taken ?? {
      address: token, symbol: c.symbol, name: c.name, attachedAt: new Date(deps.now()).toISOString(), attachedBy: c.launcher,
      quote: c.quote, launchpadId: c.launchpadId.toString(), poolId: c.poolId, hook: c.hook, tokenIsCurrency0: c.tokenIsCurrency0,
    }
    if (!taken) {
      try { await store.write(coinKey(index), coin, { overwrite: false }) } catch (e) {
        if (!(e instanceof KeyExists)) throw e
        const winner = await store.read<RoomCoin>(coinKey(index))
        if (winner && winner.address.toLowerCase() !== token.toLowerCase()) return fail(409, `This room already has a community coin (${winner.symbol}).`)
      }
    }
    const updated: Room = { ...room, coin }
    await store.write(roomKey(index), updated)
    return json({ room: updated }, 201)
  }

  return { GET, POST }
}
