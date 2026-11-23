/// <reference types="bun" />
/**
 * Index rooms (src/lib/rooms.ts, src/lib/rooms-server.ts, api/rooms.ts): signed messages, the posting rules, the Blob
 * key order, the memory store's list/delete, and the room built from a Bankr index. The handler runs on Request
 * objects with a memory store, a fixed clock and real signatures from viem local accounts. No network, except one
 * test that points the production verifier at a dead RPC to show EOAs still verify.
 */
import { describe, expect, test } from 'bun:test'
import { concat, getAddress, hexToBigInt, numberToHex, parseSignature, toHex, verifyMessage, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { BankrApiError, type IndexDetail } from './bankr.ts'
import { KeyExists, memoryStore, type Store } from './store.ts'
import {
  CREATOR_LABEL, MAX_CHARS, buildRoom, hideMessage, normalizeText, parsePostKey, parseTime, postId, postKey, postMessage,
  coinKey, postsPrefix, roomKey, textHash, textProblem, welcomePost, type Post, type PublicPost, type Room, type RoomResponse,
} from './rooms.ts'
import { createRoomCache, depsFromEnv, parseAdmins, parseMinUsd, roomsHandler, type RoomDeps } from './rooms-server.ts'
import type { CoinRead } from './community-server.ts'

// ── Fixtures ───────────────────────────────────────────────────────────────────────────────────────────────────
const OWNER = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d')
const HOLDER = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a')
const SMALL = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6')
const ADMIN = privateKeyToAccount('0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a')
const STOCKS = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address // MAG7 on Base, lowercase as Bankr returns it
const TOKENS = '0x1111111111111111111111111111111111111111' as Address
const T0 = Date.parse('2026-11-22T10:00:00.000Z')
const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n

const component = (symbol: string, targetBps: number, lifecycle = 'active') => ({
  address: '0x0000000000000000000000000000000000000001' as Address, symbol, name: symbol, decimals: 8, imageUrl: null, isStock: true,
  lifecycle, targetBps, currentBps: targetBps, balanceRaw: '0', valueUsd: 0, priceUsd: 0, priceSource: 'chainlink',
  depth2PctUsd: 0, state: 'ok', sessionOnly: false,
})

/** Trimmed from the live MAG7 detail (22 Nov 2026), with a description added and one retired component. */
function fixture(over: Partial<IndexDetail> = {}): IndexDetail {
  return {
    address: STOCKS, name: 'MAG7', symbol: 'MAG7', imageUrl: null, kind: 'stocks',
    strengthUsd: 408170, navUsd: 156.43, change24hPct: 0.63, vol24hUsd: 0,
    creator: OWNER.address.toLowerCase() as Address, createdAt: '2026-11-11T23:24:27.000Z',
    description: 'The Magnificent 7 at market-cap weights.\nRebalanced monthly.', feeRecipient: OWNER.address, rebalancer: OWNER.address,
    stockBearing: true, navPerShareUsd: 1.95, navAsOf: '2026-11-22T10:00:00.000Z', circulatingSupplyRaw: '80185965923731820703',
    feeBps: 50, holderShareBps: 2000, fees: { totalBps: 50, bankrBps: 20, creatorBps: 24, holdersBps: 6 },
    rebalance: { mode: 'auto', rule: 'monthly', driftBps: 0, pending: null }, plan: null,
    status: { buysBlocked: null, sellsBlocked: null, marketOpen: false, navStale: false },
    components: [
      component('NVDAc', 1984), component('AAPLc', 2195), component('MSFTc', 1738), component('GOOGLc', 1533),
      component('AMZNc', 1237), component('METAc', 688), component('TSLAc', 625), component('INTCc', 0, 'removed'),
    ],
    ...over,
  }
}

type Setup = {
  deps: RoomDeps; store: Store & { data: Record<string, unknown> }; clock: { t: number }; holdings: Map<string, number>; bankrCalls: { n: number }
  /** Tokens Bankr's launch contracts "launched", for the `coin` action. */
  coins: Map<string, CoinRead>
}

/** Inphinity's launchpad id in these tests. */
const PAD = 7n

function setup(opts: { store?: boolean } = {}): Setup {
  const store = memoryStore()
  const clock = { t: T0 }
  const holdings = new Map<string, number>([[HOLDER.address.toLowerCase(), 25], [SMALL.address.toLowerCase(), 0.5]])
  const bankrCalls = { n: 0 }
  const coins = new Map<string, CoinRead>()
  const deps: RoomDeps = {
    store: opts.store === false ? null : store,
    loadIndex: (index) => {
      bankrCalls.n++
      if (index.toLowerCase() === STOCKS) return Promise.resolve(fixture())
      if (index.toLowerCase() === TOKENS) return Promise.resolve(fixture({ address: TOKENS, kind: 'tokens', symbol: 'MEME' }))
      return Promise.reject(new BankrApiError('Bankr API 404: not found', 404, null))
    },
    verify: async (address, message, signature) => {
      try { return await verifyMessage({ address, message, signature }) } catch { return false }
    },
    holdingUsd: (_index, address) => Promise.resolve(holdings.get(address.toLowerCase()) ?? 0),
    now: () => clock.t,
    minUsd: 1,
    admins: [ADMIN.address],
    cache: createRoomCache(),
    launchpadId: PAD,
    readCoin: (token) => Promise.resolve(coins.get(token.toLowerCase()) ?? null),
  }
  return { deps, store, clock, holdings, bankrCalls, coins }
}

type Account = typeof OWNER
const iso = (ms: number) => new Date(ms).toISOString()

async function postBody(who: Account, text: string, ms: number, index: string = STOCKS) {
  const time = iso(ms)
  const signature = await who.signMessage({ message: postMessage(getAddress(index), normalizeText(text), time) })
  return { action: 'post', index, text, time, address: who.address, signature }
}
async function hideBody(who: Account, id: string, ms: number) {
  const time = iso(ms)
  const signature = await who.signMessage({ message: hideMessage(getAddress(STOCKS), id, time) })
  return { action: 'hide', index: STOCKS, postId: id, time, address: who.address, signature }
}

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://base.inphinity.trade/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const getReq = (index: string = STOCKS) => new Request(`https://base.inphinity.trade/api/rooms?index=${index}`)

async function send(s: Setup, body: unknown, headers?: Record<string, string>) {
  const res = await roomsHandler(s.deps).POST(req(body, headers))
  return { status: res.status, headers: res.headers, body: (await res.json()) as { post?: PublicPost; error?: string } }
}
async function read(s: Setup, index: string = STOCKS) {
  const res = await roomsHandler(s.deps).GET(getReq(index))
  return { status: res.status, headers: res.headers, body: (await res.json()) as RoomResponse & { error?: string } }
}

// ── Messages ───────────────────────────────────────────────────────────────────────────────────────────────────
describe('signed messages', () => {
  test('a post message names the index, the text hash and the time, one per line', () => {
    const m = postMessage(STOCKS, 'gm holders', '2026-11-22T10:00:00.000Z')
    expect(m).toBe([
      'Inphinity room post',
      'Index: 0x4A2F6e708868d503fd6401c24Dd13Bb44136591f',
      `Text SHA-256: ${textHash('gm holders')}`,
      'Time: 2026-11-22T10:00:00.000Z',
    ].join('\n'))
    expect(textHash('gm holders')).toMatch(/^0x[0-9a-f]{64}$/)
  })

  test('a hide message has its own type line and names the post', () => {
    expect(hideMessage(STOCKS, 'abc', '2026-11-22T10:00:00.000Z').split('\n')).toEqual([
      'Inphinity room hide', 'Index: 0x4A2F6e708868d503fd6401c24Dd13Bb44136591f', 'Post: abc', 'Time: 2026-11-22T10:00:00.000Z',
    ])
  })

  test('text is normalized the same way before hashing, and limited to 1–500 characters', () => {
    expect(normalizeText('  hi\r\nthere\u0000\n\n\n\nbye\t ')).toBe('hi\nthere\n\nbye')
    expect(textProblem('')).toContain('Write something')
    expect(textProblem('x'.repeat(MAX_CHARS))).toBeNull()
    expect(textProblem('x'.repeat(MAX_CHARS + 1))).toContain('at most 500')
    expect(textProblem('🚀'.repeat(MAX_CHARS))).toBeNull() // code points, not UTF-16 units
  })

  test('only canonical ISO times parse', () => {
    expect(parseTime('2026-11-22T10:00:00.000Z')).toBe(T0)
    expect(parseTime('2026-11-22T10:00:00Z')).toBeNull()
    expect(parseTime('yesterday')).toBeNull()
    expect(parseTime(12)).toBeNull()
  })

  test('a viem local account signature verifies for its message only', async () => {
    const m = postMessage(STOCKS, 'gm', iso(T0))
    const signature = await HOLDER.signMessage({ message: m })
    expect(await verifyMessage({ address: HOLDER.address, message: m, signature })).toBe(true)
    expect(await verifyMessage({ address: HOLDER.address, message: postMessage(STOCKS, 'gn', iso(T0)), signature })).toBe(false)
    expect(await verifyMessage({ address: OWNER.address, message: m, signature })).toBe(false)
  })

  test('the production verifier (viem publicClient.verifyMessage) accepts an EOA even when the RPC is down', async () => {
    const deps = depsFromEnv({ RPC_URL: 'http://127.0.0.1:9' }, getReq(), createRoomCache())
    const m = postMessage(STOCKS, 'gm', iso(T0))
    const signature = await HOLDER.signMessage({ message: m })
    expect(await deps.verify(HOLDER.address, m, signature)).toBe(true)
    expect(await deps.verify(OWNER.address, m, signature)).toBe(false)
  }, 30_000)

  test('the post id depends on the author and message, not on how the signature is encoded', () => {
    const m = postMessage(STOCKS, 'gm', iso(T0))
    expect(postId(HOLDER.address, m)).toMatch(/^[0-9a-f]{32}$/)
    expect(postId(HOLDER.address, m)).toBe(postId(getAddress(HOLDER.address.toLowerCase()), m))
    expect(postId(HOLDER.address, m)).not.toBe(postId(OWNER.address, m))
    expect(postId(HOLDER.address, m)).not.toBe(postId(HOLDER.address, postMessage(STOCKS, 'gm', iso(T0 + 1))))
  })
})

// ── Keys and the store ─────────────────────────────────────────────────────────────────────────────────────────
describe('keys and the memory store', () => {
  test('post keys sort newest first and round-trip their time and id', () => {
    const a = postKey(STOCKS, T0, 'aaaa')
    const b = postKey(STOCKS, T0 + 1, 'zzzz')
    const c = postKey(STOCKS, T0 + 86_400_000, 'mmmm')
    expect([a, b, c].sort()).toEqual([c, b, a])
    expect(a).toBe(`rooms/${STOCKS}/posts/${String(9_999_999_999_999 - T0).padStart(13, '0')}-aaaa.json`)
    expect(parsePostKey(c)).toEqual({ ms: T0 + 86_400_000, id: 'mmmm' })
    expect(parsePostKey(roomKey(STOCKS))).toBeNull()
    expect(postKey(getAddress(STOCKS), T0, 'x')).toBe(postKey(STOCKS, T0, 'x')) // lowercase index in keys
  })

  test('list filters by prefix, returns ascending keys in pages, and versions change on write', async () => {
    const s = memoryStore({ 'a/1': 1, 'a/3': 3, 'b/1': 0 })
    await s.write('a/2', 2)
    const p1 = await s.list('a/', { limit: 2 })
    expect(p1.items.map((i) => i.key)).toEqual(['a/1', 'a/2'])
    expect(p1.cursor).not.toBeNull()
    const p2 = await s.list('a/', { limit: 2, cursor: p1.cursor! })
    expect(p2.items.map((i) => i.key)).toEqual(['a/3'])
    expect(p2.cursor).toBeNull()
    const v = p1.items[0].version
    await s.write('a/1', 'changed')
    expect((await s.list('a/')).items[0].version).not.toBe(v)
  })

  test('delete removes a key; write without overwrite refuses an existing key', async () => {
    const s = memoryStore({ k: 1 })
    expect(s.write('k', 2, { overwrite: false })).rejects.toBeInstanceOf(KeyExists)
    expect(await s.read('k')).toBe(1)
    await s.delete('k')
    expect(await s.read('k')).toBeNull()
    expect((await s.list('')).items).toEqual([])
    await s.write('k', 3, { overwrite: false })
    expect(await s.read('k')).toBe(3)
  })
})

// ── The room from Bankr ────────────────────────────────────────────────────────────────────────────────────────
describe('the room built from a Bankr index', () => {
  test('owner is the creator; name, symbol and created time come from Bankr', () => {
    const r = buildRoom(fixture(), new Date(T0))
    expect(r).toEqual({
      v: 1, index: getAddress(STOCKS), symbol: 'MAG7', name: 'MAG7', owner: OWNER.address,
      indexCreatedAt: '2026-11-11T23:24:27.000Z', createdAt: iso(T0),
    })
    expect(r.coin).toBeUndefined()
  })

  test('the welcome post lists active tickers by target weight and labels the creator description', () => {
    const d = fixture()
    const w = welcomePost(d, buildRoom(d, new Date(T0)))
    expect(w).toMatchObject({ id: 'welcome', kind: 'system', author: null, time: '2026-11-11T23:24:27.000Z' })
    expect(w.text).toContain('Basket (target weights): AAPL 21.95% · NVDA 19.84% · MSFT 17.38% · GOOGL 15.33% · AMZN 12.37% · META 6.88% · TSLA 6.25%.')
    expect(w.text).not.toContain('INTC')
    expect(w.text).toContain(`${CREATOR_LABEL}:\nThe Magnificent 7 at market-cap weights.\nRebalanced monthly.`)
    expect(welcomePost(fixture({ description: null }), buildRoom(d, new Date(T0))).text).not.toContain(CREATOR_LABEL)
  })
})

// ── The handler ────────────────────────────────────────────────────────────────────────────────────────────────
describe('GET /api/rooms', () => {
  test('creates the room once on first request, with the welcome post, and caches for 5 s', async () => {
    const s = setup()
    const [a, b] = await Promise.all([read(s), read(s)])
    expect(a.status).toBe(200)
    expect(a.headers.get('cache-control')).toBe('public, s-maxage=5')
    expect(a.body.room.owner).toBe(OWNER.address)
    expect(a.body.posts.map((p) => p.id)).toEqual(['welcome'])
    expect(b.body.posts.map((p) => p.id)).toEqual(['welcome'])
    expect(a.body.rules).toEqual({ minUsd: 1, maxChars: 500, cooldownSec: 30 })
    expect(a.body.moderators).toEqual([OWNER.address, ADMIN.address])
    expect(Object.keys(s.store.data).sort()).toEqual([postKey(STOCKS, Date.parse('2026-11-11T23:24:27.000Z'), 'welcome'), roomKey(STOCKS)])
    const calls = s.bankrCalls.n // two racing first requests may both ask Bankr; they still write one room
    s.deps.cache = createRoomCache()
    await read(s)
    expect(s.bankrCalls.n).toBe(calls) // the stored room is read back, not rebuilt
  })

  test('only stock-only Bankr indexes get rooms; bad input is a 400', async () => {
    const s = setup()
    expect((await read(s, TOKENS)).status).toBe(404)
    expect((await read(s, '0x2222222222222222222222222222222222222222')).status).toBe(404)
    expect((await read(s, 'nope')).status).toBe(400)
    expect(Object.keys(s.store.data)).toEqual([])
  })

  test('with no Blob store: the generated room with only the welcome post and a note', async () => {
    const s = setup({ store: false })
    const r = await read(s)
    expect(r.status).toBe(200)
    expect(r.body.posts.map((p) => p.kind)).toEqual(['system'])
    expect(r.body.note).toContain('No Blob store')
  })

  test('returns the latest 50 visible posts, newest first, without signatures', async () => {
    const s = setup()
    await read(s)
    for (let i = 0; i < 60; i++) {
      s.clock.t = T0 + i * 31_000
      const who = i % 2 ? HOLDER : OWNER
      expect((await send(s, await postBody(who, `post ${i}`, s.clock.t))).status).toBe(201)
    }
    const r = await read(s)
    expect(r.body.posts).toHaveLength(50)
    expect(r.body.posts[0].text).toBe('post 59')
    expect(r.body.posts[49].text).toBe('post 10')
    expect(r.body.posts.every((p) => !('signature' in p))).toBe(true)
    // the stored post keeps its signature for re-verification
    const stored = Object.entries(s.store.data).find(([k]) => k.startsWith(postsPrefix(STOCKS)) && (s.store.data[k] as Post).text === 'post 59')![1] as Post
    expect(stored.signature).toMatch(/^0x/)
  })
})

describe('POST /api/rooms: posting rules', () => {
  test('the owner may post without holding the index', async () => {
    const s = setup()
    const r = await send(s, await postBody(OWNER, '  Welcome, holders.  ', T0))
    expect(r.status).toBe(201)
    expect(r.body.post).toMatchObject({ author: OWNER.address, text: 'Welcome, holders.', kind: 'user', createdAt: iso(T0) })
    expect((await read(s)).body.posts.map((p) => p.text)[0]).toBe('Welcome, holders.')
  })

  test('a holder at or above ROOM_MIN_USD may post; below it or with nothing, 403', async () => {
    const s = setup()
    expect((await send(s, await postBody(HOLDER, 'gm', T0))).status).toBe(201)
    const small = await send(s, await postBody(SMALL, 'gm', T0))
    expect(small.status).toBe(403)
    expect(small.body.error).toBe('Hold at least $1 of MAG7 (at NAV) to post.')
    expect((await send(s, await postBody(ADMIN, 'gm', T0))).status).toBe(403) // admins moderate, they don't post for free
    s.deps.minUsd = 0.5
    expect((await send(s, await postBody(SMALL, 'gm', T0))).status).toBe(201)
  })

  test('a failed balance read is a 503, not a pass', async () => {
    const s = setup()
    s.deps.holdingUsd = () => Promise.reject(new Error('rpc down'))
    expect((await send(s, await postBody(HOLDER, 'gm', T0))).status).toBe(503)
  })

  test('one post per 30 seconds per address, checked against that address\'s latest post', async () => {
    const s = setup()
    expect((await send(s, await postBody(HOLDER, 'one', T0))).status).toBe(201)
    s.clock.t = T0 + 10_000
    const r = await send(s, await postBody(HOLDER, 'two', s.clock.t))
    expect(r.status).toBe(429)
    expect(r.headers.get('retry-after')).toBe('20')
    expect((await send(s, await postBody(OWNER, 'other author', s.clock.t))).status).toBe(201) // per address
    s.clock.t = T0 + 30_000
    expect((await send(s, await postBody(HOLDER, 'two', s.clock.t))).status).toBe(201)
  })

  test('the cooldown uses server time, so signing with an older time does not dodge it', async () => {
    const s = setup()
    expect((await send(s, await postBody(HOLDER, 'one', T0))).status).toBe(201)
    s.clock.t = T0 + 5_000
    expect((await send(s, await postBody(HOLDER, 'two', T0 - 4 * 60_000))).status).toBe(429)
  })

  test('a signed time more than 5 minutes off is refused', async () => {
    const s = setup()
    expect((await send(s, await postBody(HOLDER, 'late', T0 - 5 * 60_000 - 1))).status).toBe(400)
    expect((await send(s, await postBody(HOLDER, 'early', T0 + 5 * 60_000 + 1))).status).toBe(400)
    expect((await send(s, await postBody(HOLDER, 'edge', T0 + 5 * 60_000))).status).toBe(201)
  })

  test('a replayed signature cannot post twice, even after the cooldown or re-encoded', async () => {
    const s = setup()
    const body = await postBody(HOLDER, 'only once', T0)
    expect((await send(s, body)).status).toBe(201)
    expect((await send(s, body)).status).toBe(409)
    s.clock.t = T0 + 60_000
    const again = await send(s, body)
    expect(again.status).toBe(409)
    expect(again.body.error).toContain('already used')
    // The same authorization re-encoded: v as 0/1, and the other ECDSA s (n − s, flipped v). viem accepts both as
    // valid, so an id hashed from the signature bytes would let them post again.
    const sig = parseSignature(body.signature)
    const v01 = concat([sig.r, sig.s, numberToHex(sig.yParity, { size: 1 })])
    const highS = concat([sig.r, toHex(SECP256K1_N - hexToBigInt(sig.s), { size: 32 }), numberToHex(sig.yParity ? 27 : 28, { size: 1 })])
    for (const signature of [v01, highS]) {
      expect(await verifyMessage({ address: HOLDER.address, message: postMessage(getAddress(STOCKS), 'only once', body.time), signature })).toBe(true)
      expect((await send(s, { ...body, signature })).status).toBe(409)
    }
    const posts = Object.keys(s.store.data).filter((k) => parsePostKey(k)?.id && parsePostKey(k)!.id !== 'welcome')
    expect(posts).toHaveLength(1)
  })

  test('the server rebuilds the message: changing the text, index or time after signing fails', async () => {
    const s = setup()
    const body = await postBody(HOLDER, 'original', T0)
    expect((await send(s, { ...body, text: 'edited' })).status).toBe(401)
    expect((await send(s, { ...body, time: iso(T0 + 1) })).status).toBe(401)
    expect((await send(s, { ...body, address: OWNER.address })).status).toBe(401) // can't claim to be the owner
    expect((await send(s, { ...body, index: TOKENS })).status).toBe(404)
  })

  test('text limits: 1–500 characters after trimming', async () => {
    const s = setup()
    expect((await send(s, await postBody(HOLDER, '    ', T0))).status).toBe(400)
    expect((await send(s, await postBody(HOLDER, 'x'.repeat(501), T0))).status).toBe(400)
    expect((await send(s, await postBody(HOLDER, `  ${'x'.repeat(500)}  `, T0))).status).toBe(201)
  })

  test('HTML stays plain text', async () => {
    const s = setup()
    const text = '<img src=x onerror=alert(1)> https://example.com'
    expect((await send(s, await postBody(HOLDER, text, T0))).body.post?.text).toBe(text)
  })

  test('posting is blocked from restricted locations (451); reading is not', async () => {
    const s = setup()
    const us = await send(s, await postBody(HOLDER, 'gm', T0), { 'x-vercel-ip-country': 'US', 'x-vercel-ip-country-region': 'CA' })
    expect(us.status).toBe(451)
    expect(us.body.error).toBe('Posting is not available in the US. You can still read the room.')
    expect((await send(s, await postBody(HOLDER, 'gm', T0), { 'x-vercel-ip-country': 'UA', 'x-vercel-ip-country-region': '43' })).status).toBe(451)
    expect((await send(s, await postBody(HOLDER, 'gm', T0), { 'x-vercel-ip-country': 'IN', 'x-vercel-ip-country-region': 'MH' })).status).toBe(201)
    expect((await read(s)).status).toBe(200)
  })

  test('with no Blob store, POST is a 503 with a clear message', async () => {
    const s = setup({ store: false })
    const r = await send(s, await postBody(OWNER, 'gm', T0))
    expect(r.status).toBe(503)
    expect(r.body.error).toContain('no storage is connected')
  })

  test('malformed bodies are 400s', async () => {
    const s = setup()
    const good = await postBody(HOLDER, 'gm', T0)
    expect((await send(s, [])).status).toBe(400)
    expect((await send(s, { ...good, action: 'delete' })).status).toBe(400)
    expect((await send(s, { ...good, address: 'me' })).status).toBe(400)
    expect((await send(s, { ...good, signature: 'nope' })).status).toBe(400)
    expect((await send(s, { ...good, time: 'now' })).status).toBe(400)
  })
})

describe('POST /api/rooms: hiding', () => {
  async function withPost() {
    const s = setup()
    const r = await send(s, await postBody(HOLDER, 'spam spam', T0))
    return { s, id: r.body.post!.id }
  }

  test('the owner hides a post: it is rewritten in place and left out of GET', async () => {
    const { s, id } = await withPost()
    s.clock.t = T0 + 1000
    const r = await send(s, await hideBody(OWNER, id, s.clock.t))
    expect(r.status).toBe(200)
    expect(r.body.post?.hidden).toEqual({ by: OWNER.address, at: iso(T0 + 1000) })
    const key = Object.keys(s.store.data).find((k) => parsePostKey(k)?.id === id)!
    expect((s.store.data[key] as Post).hidden?.by).toBe(OWNER.address)
    expect((s.store.data[key] as Post).text).toBe('spam spam')
    expect((await read(s)).body.posts.map((p) => p.id)).toEqual(['welcome'])
  })

  test('an address in ROOM_ADMINS can hide; anyone else gets 403', async () => {
    const { s, id } = await withPost()
    expect((await send(s, await hideBody(HOLDER, id, T0))).status).toBe(403)
    expect((await send(s, await hideBody(ADMIN, id, T0))).status).toBe(200)
  })

  test('a post signature cannot be used as a hide, and unknown posts are 404', async () => {
    const { s, id } = await withPost()
    const hide = await hideBody(OWNER, id, T0)
    const post = await postBody(OWNER, id, T0)
    expect((await send(s, { ...hide, signature: post.signature })).status).toBe(401)
    expect((await send(s, await hideBody(OWNER, 'f'.repeat(32), T0))).status).toBe(404)
  })
})

describe('env parsing', () => {
  test('ROOM_MIN_USD defaults to 1; ROOM_ADMINS keeps valid addresses only', () => {
    expect(parseMinUsd(undefined)).toBe(1)
    expect(parseMinUsd('')).toBe(1)
    expect(parseMinUsd('-3')).toBe(1)
    expect(parseMinUsd('abc')).toBe(1)
    expect(parseMinUsd('5')).toBe(5)
    expect(parseAdmins(` ${ADMIN.address.toLowerCase()}, nope ,${OWNER.address}`)).toEqual([ADMIN.address, OWNER.address])
    expect(parseAdmins(undefined)).toEqual([])
  })
})


// ── Community coin (DECISIONS §13) ─────────────────────────────────────────────────────────────────────────────────
describe('the coin action', () => {
  const COIN = '0xC0C0000000000000000000000000000000000001' as Address
  const OTHER = '0xC0C0000000000000000000000000000000000002' as Address
  const launched = (over: Partial<CoinRead> = {}): CoinRead => ({
    launchpadId: PAD, launcher: getAddress(OWNER.address), quote: getAddress(STOCKS),
    poolId: `0x${'ab'.repeat(32)}`, hook: '0xf8Df392d399aF9c1235B02e5df8c56fEdb7978Cc', tokenIsCurrency0: true,
    symbol: 'MAG7C', name: 'MAG7 Community', ...over,
  })
  const attach = (s: Setup, token: string = COIN) => send(s, { action: 'coin', index: STOCKS, token }) as Promise<{ status: number; body: { room?: Room; error?: string } }>

  test('attaches a coin launched on our launchpad by the owner and priced in the index, once', async () => {
    const s = setup()
    s.coins.set(COIN.toLowerCase(), launched())
    const r = await attach(s)
    expect(r.status).toBe(201)
    expect(r.body.room?.coin).toEqual({
      address: getAddress(COIN), symbol: 'MAG7C', name: 'MAG7 Community', attachedAt: iso(T0), attachedBy: getAddress(OWNER.address),
      quote: getAddress(STOCKS), launchpadId: '7', poolId: `0x${'ab'.repeat(32)}`, hook: '0xf8Df392d399aF9c1235B02e5df8c56fEdb7978Cc', tokenIsCurrency0: true,
    })
    // GET shows it, and coin.json holds the same coin.
    expect((await read(s)).body.room.coin?.address).toBe(getAddress(COIN))
    expect((s.store.data[coinKey(STOCKS)] as { address: string }).address).toBe(getAddress(COIN))
    // The same coin again is a no-op (a retry after a timeout), not an error.
    expect((await attach(s)).status).toBe(200)
  })

  test('409 when the room already has a coin', async () => {
    const s = setup()
    s.coins.set(COIN.toLowerCase(), launched())
    s.coins.set(OTHER.toLowerCase(), launched({ symbol: 'MAG7C2' }))
    expect((await attach(s)).status).toBe(201)
    const r = await attach(s, OTHER)
    expect(r.status).toBe(409)
    expect(r.body.error).toContain('already has a community coin (MAG7C)')
  })

  test('409 when another coin won the write-once coin.json (a race), even before room.json has it', async () => {
    const s = setup()
    await read(s) // creates the room
    s.store.data[coinKey(STOCKS)] = { address: getAddress(OTHER), symbol: 'FIRST' }
    s.coins.set(COIN.toLowerCase(), launched())
    const r = await attach(s)
    expect(r.status).toBe(409)
    expect(r.body.error).toContain('(FIRST)')
  })

  test('refuses a coin from another launchpad', async () => {
    const s = setup()
    s.coins.set(COIN.toLowerCase(), launched({ launchpadId: 1n }))
    const r = await attach(s)
    expect(r.status).toBe(403)
    expect(r.body.error).toContain("another launchpad, not Inphinity's")
    expect(s.store.data[coinKey(STOCKS)]).toBeUndefined()
  })

  test("refuses a coin launched by anyone but the room's owner", async () => {
    const s = setup()
    s.coins.set(COIN.toLowerCase(), launched({ launcher: getAddress(HOLDER.address) }))
    const r = await attach(s)
    expect(r.status).toBe(403)
    expect(r.body.error).toContain("not launched by the MAG7 room's owner")
  })

  test('refuses a coin priced in anything but the index', async () => {
    const s = setup()
    s.coins.set(COIN.toLowerCase(), launched({ quote: '0x4200000000000000000000000000000000000006' }))
    const r = await attach(s)
    expect(r.status).toBe(403)
    expect(r.body.error).toContain('not priced in MAG7')
  })

  test('404 for a token Bankr did not launch, 400 for a bad address, 503 when the read fails', async () => {
    const s = setup()
    expect((await attach(s)).status).toBe(404)
    expect((await attach(s, 'not-an-address')).status).toBe(400)
    s.deps.readCoin = () => Promise.reject(new Error('rpc down'))
    const r = await attach(s)
    expect(r.status).toBe(503)
    expect(r.body.error).toContain('rpc down')
  })

  test('503 while community coins are off (no launchpad id) or there is no store', async () => {
    const off = setup()
    off.deps.launchpadId = null
    off.coins.set(COIN.toLowerCase(), launched())
    const r = await attach(off)
    expect(r.status).toBe(503)
    expect(r.body.error).toContain('not set up')
    expect((await attach(setup({ store: false }))).status).toBe(503)
  })

  test('reads COMMUNITY_LAUNCHPAD_ID from the env, and leaves coins off without it', () => {
    expect(depsFromEnv({ COMMUNITY_LAUNCHPAD_ID: '12' }, getReq(), createRoomCache()).launchpadId).toBe(12n)
    expect(depsFromEnv({}, getReq(), createRoomCache()).launchpadId).toBeNull()
    expect(depsFromEnv({ COMMUNITY_LAUNCHPAD_ID: '0' }, getReq(), createRoomCache()).launchpadId).toBeNull()
  })
})
