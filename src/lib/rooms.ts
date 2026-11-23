/**
 * Index rooms (DECISIONS §12): every Inphinity-listed index has an in-app room. The index's creator owns it, holders
 * post, anyone reads. Shared by the browser (builds the messages it asks the wallet to sign) and the server
 * (`src/lib/rooms-server.ts`, `api/rooms.ts`), so no browser-only and no Blob code here.
 *
 * Blob key layout (all lowercase index addresses):
 *   rooms/<index>/room.json                                  the Room
 *   rooms/<index>/coin.json                                  the RoomCoin, written once (DECISIONS §13)
 *   rooms/<index>/posts/<inverted ms, 13 digits>-<id>.json   one Post per blob, so concurrent posts never collide
 * The inverted timestamp (9999999999999 − ms) makes a prefix list come back newest first.
 */
import { getAddress, isAddress, keccak256, sha256, stringToBytes, type Address, type Hex } from 'viem'
import type { IndexDetail } from './bankr.js'

// ── Rules ──────────────────────────────────────────────────────────────────────────────────────────────────────
export const MAX_CHARS = 500
export const COOLDOWN_MS = 30_000
/** How far a signed time may be from the server's clock. */
export const MAX_SKEW_MS = 5 * 60_000
/** Posts a GET returns. */
export const PAGE_SIZE = 50
export const DEFAULT_MIN_USD = 1
/** The label the index page already uses for creator-written text. */
export const CREATOR_LABEL = "From the index's creator, not Inphinity"

// ── Types ──────────────────────────────────────────────────────────────────────────────────────────────────────
export type Room = {
  v: 1
  /** The index token (checksummed). */
  index: Address
  symbol: string
  name: string
  /** The index's creator on Bankr; the room's owner. Set by the server from Bankr's API, never by a client. */
  owner: Address
  /** When the index was created (Bankr's `createdAt`). */
  indexCreatedAt: string
  /** When Inphinity first built this room. */
  createdAt: string
  /** The room's community coin (DECISIONS §13), set once by the `coin` action after it is checked onchain. */
  coin?: RoomCoin
}

/**
 * The room's community coin (DECISIONS §13). Every field is read from Base by the server (`launchInfo` and the token's
 * ERC-20 reads), never taken from the client.
 */
export type RoomCoin = {
  /** The coin (checksummed). */
  address: Address
  symbol: string
  name: string
  /** When Inphinity attached it to the room. */
  attachedAt: string
  /** The coin's launcher, which the server requires to be the room's owner. */
  attachedBy: Address
  /** The token the coin is priced in: always this room's index. */
  quote: Address
  /** Inphinity's launchpad id on Bankr's registry, as a decimal string (JSON has no bigint). */
  launchpadId: string
  /** The coin's Uniswap v4 pool, and what the browser needs to rebuild its key (see `coinPoolKey`). */
  poolId: Hex
  hook: Address
  tokenIsCurrency0: boolean
}

export type Post = {
  /** Hash of the author and the signed message (see `postId`); `welcome` for the system post. */
  id: string
  /** The index (checksummed). */
  index: Address
  kind: 'system' | 'user'
  /** null for the system welcome post. */
  author: Address | null
  /** Plain text. Never rendered as HTML. */
  text: string
  /** The `Time:` line the author signed (ISO). For the welcome post, the index's creation time. */
  time: string
  /** When the server stored it (ISO). */
  createdAt: string
  /** The author's EIP-191 signature over `postMessage(…)`; kept so anyone can re-verify. Not in GET responses. */
  signature?: Hex
  /** Set when the owner or an admin hides the post; hidden posts are left out of GET. */
  hidden?: { by: Address; at: string }
}

/** A post as GET returns it (no signature). */
export type PublicPost = Omit<Post, 'signature'>

export type RoomRules = { minUsd: number; maxChars: number; cooldownSec: number }

/** GET /api/rooms?index=0x… */
export type RoomResponse = {
  room: Room
  /** Latest visible posts, newest first (at most PAGE_SIZE). */
  posts: PublicPost[]
  rules: RoomRules
  /** Who can hide posts: the owner plus ROOM_ADMINS. */
  moderators: Address[]
  /** Set when posts are not stored (no Blob store connected). */
  note?: string
}

/** POST /api/rooms bodies. `time` is the ISO time inside the signed message. */
export type PostRequest = { action: 'post'; index: string; text: string; time: string; address: string; signature: Hex }
export type HideRequest = { action: 'hide'; index: string; postId: string; time: string; address: string; signature: Hex }
/** Attaches the room's community coin. No signature: the server checks the coin onchain instead. */
export type CoinRequest = { action: 'coin'; index: string; token: string }
export type RoomRequest = PostRequest | HideRequest | CoinRequest

/** POST responses: `{ post }` on success, `{ error }` otherwise. */
export type RoomPostResponse = { post: PublicPost } | { error: string }
/** The `coin` action's response: the room with its coin. */
export type RoomCoinResponse = { room: Room } | { error: string }

// ── Text ───────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The text exactly as stored and hashed: Windows newlines folded, control characters other than newline and tab
 * dropped, at most two blank lines in a row, trimmed. Client and server both call this before hashing.
 */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Length in characters (code points, so an emoji counts once). */
export const charCount = (s: string) => [...s].length

/** Why `text` (already normalized) can't be posted, or null. */
export function textProblem(text: string): string | null {
  const n = charCount(text)
  if (n === 0) return 'Write something first.'
  if (n > MAX_CHARS) return `Posts are at most ${MAX_CHARS} characters (this one is ${n}).`
  return null
}

export const textHash = (text: string): Hex => sha256(stringToBytes(text))

// ── Signed messages (EIP-191 personal_sign) ────────────────────────────────────────────────────────────────────
/** The server rebuilds these from the request; the client never supplies the text that gets verified. */
export function postMessage(index: Address, text: string, time: string): string {
  return ['Inphinity room post', `Index: ${getAddress(index)}`, `Text SHA-256: ${textHash(text)}`, `Time: ${time}`].join('\n')
}

export function hideMessage(index: Address, postId: string, time: string): string {
  return ['Inphinity room hide', `Index: ${getAddress(index)}`, `Post: ${postId}`, `Time: ${time}`].join('\n')
}

/** A canonical ISO time (as `Date#toISOString` writes it), or null. */
export function parseTime(time: unknown): number | null {
  if (typeof time !== 'string') return null
  const ms = Date.parse(time)
  return Number.isFinite(ms) && new Date(ms).toISOString() === time ? ms : null
}

/**
 * The post id: a hash of the author and the exact signed message. One signed message makes one id, so a replayed
 * signature lands on the same Blob key and is refused. (Hashing the message rather than the signature bytes means a
 * re-encoded signature, e.g. the other ECDSA `s`, can't make a second id for the same authorization.)
 */
export const postId = (author: Address, message: string): string =>
  keccak256(stringToBytes(`${author.toLowerCase()}\n${message}`)).slice(2, 34)

// ── Keys ───────────────────────────────────────────────────────────────────────────────────────────────────────
const MAX_MS = 9_999_999_999_999

export const roomPrefix = (index: string) => `rooms/${index.toLowerCase()}/`
export const roomKey = (index: string) => `${roomPrefix(index)}room.json`
/** Written once (no overwrite) before room.json gets its coin, so two attaches can't both win. */
export const coinKey = (index: string) => `${roomPrefix(index)}coin.json`
export const postsPrefix = (index: string) => `${roomPrefix(index)}posts/`
export const invertedTime = (ms: number) => String(MAX_MS - Math.floor(ms)).padStart(13, '0')
export const postKey = (index: string, ms: number, id: string) => `${postsPrefix(index)}${invertedTime(ms)}-${id}.json`

/** The time and id encoded in a post key, or null for a key that isn't one. */
export function parsePostKey(key: string): { ms: number; id: string } | null {
  const m = /\/posts\/(\d{13})-([0-9a-z]+)\.json$/.exec(key)
  return m ? { ms: MAX_MS - Number(m[1]), id: m[2] } : null
}

// ── Building a room from Bankr ─────────────────────────────────────────────────────────────────────────────────
/** Inphinity lists stock-only indexes (the Indexes page's rule); only those get rooms. */
export const qualifies = (d: Pick<IndexDetail, 'kind'>) => d.kind === 'stocks'

export const normalizeIndex = (index: unknown): Address | null =>
  typeof index === 'string' && isAddress(index, { strict: false }) ? getAddress(index) : null

/** Coinbase B20 tokens are c-suffixed (AAPLc); show the plain ticker. Same as format.ts, kept here for the server. */
const plainTicker = (symbol: string) => symbol.replace(/c$/, '')
const pctOf = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`

export function buildRoom(d: IndexDetail, now: Date): Room {
  return {
    v: 1, index: getAddress(d.address), symbol: d.symbol, name: d.name, owner: getAddress(d.creator),
    indexCreatedAt: new Date(d.createdAt).toISOString(), createdAt: now.toISOString(),
  }
}

/** The room's first post, written by Inphinity from the basket, quoting the creator's description when there is one. */
export function welcomePost(d: IndexDetail, room: Room): Post {
  const basket = d.components
    .filter((c) => c.lifecycle === 'active')
    .sort((a, b) => b.targetBps - a.targetBps)
    .map((c) => `${c.isStock ? plainTicker(c.symbol) : c.symbol} ${pctOf(c.targetBps)}`)
    .join(' · ')
  const lines = [
    `Welcome to the ${d.symbol} room. ${d.symbol} holders can post here; anyone can read.`,
    `Basket (target weights): ${basket}.`,
  ]
  const desc = d.description?.trim()
  if (desc) lines.push(`${CREATOR_LABEL}:\n${[...desc].slice(0, 600).join('')}${charCount(desc) > 600 ? '…' : ''}`)
  return {
    id: 'welcome', index: room.index, kind: 'system', author: null, text: lines.join('\n\n'),
    time: room.indexCreatedAt, createdAt: room.indexCreatedAt,
  }
}

export const toPublic = ({ signature: _s, ...p }: Post): PublicPost => p
