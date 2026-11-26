/// <reference types="bun" />
import { beforeEach, describe, expect, test } from 'bun:test'
import { CALLS_PER_IP_PER_MIN, handleRpc, MAX_BODY_BYTES, PUBLIC_RPC, resetRpcProxyForTests, scrub, upstreamFrom } from './rpc-proxy'
import { RPC_MAX_BATCH } from './rpc-methods'

const SECRET = 'https://base-mainnet.g.alchemy.com/v2/AbCdEfGhIjKlMnOpQrStUvWx123456'
const KEY = 'AbCdEfGhIjKlMnOpQrStUvWx123456'

type Sent = { url: string; body: unknown; headers: Record<string, string> }
type Call = { id: number; method: string }
type Resp = { jsonrpc: '2.0'; id: unknown; result?: unknown; error?: { code: number; message: string; data?: unknown } }
const one = async (r: Response) => (await r.json()) as Resp
const many = async (r: Response) => (await r.json()) as Resp[]
const bodyOf = (init: RequestInit) => JSON.parse(typeof init.body === 'string' ? init.body : '') as Call | Call[]
/** A fake upstream: answers each call with `answer(call)` and records what was sent. */
function upstream(answer: (call: Call) => unknown = (c) => ({ jsonrpc: '2.0', id: c.id, result: '0x2105' })) {
  const sent: Sent[] = []
  const fetcher = ((url: string, init: RequestInit) => {
    const body = bodyOf(init)
    sent.push({ url, body, headers: { ...(init.headers as Record<string, string>) } })
    const out = Array.isArray(body) ? body.map(answer) : answer(body)
    return Promise.resolve(new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } }))
  }) as unknown as typeof fetch
  return { sent, fetcher }
}

const call = (method: string, id: number | string = 1, params: unknown[] = []) => ({ jsonrpc: '2.0', id, method, params })
function req(body: unknown, headers: Record<string, string> = {}, method = 'POST') {
  return new Request('https://base.inphinity.trade/api/rpc', {
    method,
    headers: { 'content-type': 'application/json', origin: 'https://base.inphinity.trade', 'x-real-ip': '1.2.3.4', ...headers },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  })
}
const env = { RPC_URL: SECRET }

beforeEach(() => resetRpcProxyForTests())

describe('rpc proxy', () => {
  test('forwards an allowed method to RPC_URL and returns the answer with the client id', async () => {
    const u = upstream()
    const res = await handleRpc(req(call('eth_chainId', 42)), { env, fetcher: u.fetcher })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 42, result: '0x2105' })
    expect(u.sent).toHaveLength(1)
    expect(u.sent[0].url).toBe(SECRET)
    expect(u.sent[0].body).toMatchObject({ method: 'eth_chainId', id: 0 })
  })

  test('falls back to the public RPC when RPC_URL is unset', async () => {
    const u = upstream()
    await handleRpc(req(call('eth_blockNumber')), { env: {}, fetcher: u.fetcher })
    expect(u.sent[0].url).toBe(PUBLIC_RPC)
  })

  test('rejects a disallowed method without contacting upstream', async () => {
    const u = upstream()
    for (const m of ['eth_sendRawTransaction', 'debug_traceCall', 'trace_block', 'admin_peers', 'eth_getLogs']) {
      const res = await handleRpc(req(call(m, 7)), { env, fetcher: u.fetcher })
      const body = await one(res)
      expect(body.id).toBe(7)
      expect(body.error?.code).toBe(-32601)
    }
    expect(u.sent).toHaveLength(0)
  })

  test('a mixed batch forwards only allowed calls and keeps order and ids', async () => {
    const u = upstream((c) => ({ jsonrpc: '2.0', id: c.id, result: c.method }))
    const res = await handleRpc(req([call('eth_chainId', 'a'), call('eth_sendRawTransaction', 'b', ['0x00']), call('eth_call', 'c')]),
      { env, fetcher: u.fetcher })
    const body = await many(res)
    expect(body.map((r) => r.id)).toEqual(['a', 'b', 'c'])
    expect(body[0].result).toBe('eth_chainId')
    expect(body[1].error?.code).toBe(-32601)
    expect(body[2].result).toBe('eth_call')
    expect((u.sent[0].body as { method: string }[]).map((c) => c.method)).toEqual(['eth_chainId', 'eth_call'])
  })

  test('matches out-of-order upstream batch answers by id', async () => {
    const fetcher = ((_u: string, init: RequestInit) => {
      const body = bodyOf(init) as Call[]
      return Promise.resolve(new Response(JSON.stringify(body.map((c) => ({ jsonrpc: '2.0', id: c.id, result: c.method })).reverse())))
    }) as unknown as typeof fetch
    const res = await handleRpc(req([call('eth_chainId', 1), call('eth_blockNumber', 1)]), { env, fetcher })
    expect((await many(res)).map((r) => r.result)).toEqual(['eth_chainId', 'eth_blockNumber'])
  })

  test(`rejects a batch over ${RPC_MAX_BATCH} calls`, async () => {
    const u = upstream()
    const res = await handleRpc(req(Array.from({ length: RPC_MAX_BATCH + 1 }, (_, i) => call('eth_chainId', i))), { env, fetcher: u.fetcher })
    expect(res.status).toBe(413)
    expect(u.sent).toHaveLength(0)
    const ok = await handleRpc(req(Array.from({ length: RPC_MAX_BATCH }, (_, i) => call('eth_chainId', i))), { env, fetcher: u.fetcher })
    expect(ok.status).toBe(200)
  })

  test('rejects an oversize body', async () => {
    const u = upstream()
    const big = JSON.stringify(call('eth_call', 1, [{ data: `0x${'00'.repeat(MAX_BODY_BYTES)}` }]))
    const res = await handleRpc(req(big), { env, fetcher: u.fetcher })
    expect(res.status).toBe(413)
    expect(u.sent).toHaveLength(0)
  })

  test('rejects bad JSON, empty batches and malformed calls', async () => {
    const u = upstream()
    expect((await handleRpc(req('{nope'), { env, fetcher: u.fetcher })).status).toBe(400)
    expect((await handleRpc(req([]), { env, fetcher: u.fetcher })).status).toBe(400)
    const bad = await one(await handleRpc(req({ id: 1, method: 'eth_chainId' }), { env, fetcher: u.fetcher }))
    expect(bad.error?.code).toBe(-32600)
    expect(u.sent).toHaveLength(0)
  })

  test('only POST', async () => {
    const res = await handleRpc(req(null, {}, 'GET'), { env })
    expect(res.status).toBe(405)
  })

  test('rejects another site by Origin or Referer; allows production, same origin, listed origins and none', async () => {
    const u = upstream()
    const run = (h: Record<string, string>, e: Record<string, string> = env) => handleRpc(req(call('eth_chainId'), h), { env: e, fetcher: u.fetcher })
    expect((await run({ origin: 'https://evil.example' })).status).toBe(403)
    expect((await run({ origin: 'null' })).status).toBe(403)
    expect((await run({ origin: '', referer: '' })).status).toBe(403)
    const noOrigin = new Request('https://base.inphinity.trade/api/rpc', { method: 'POST', body: JSON.stringify(call('eth_chainId')), headers: { referer: 'https://evil.example/page' } })
    expect((await handleRpc(noOrigin, { env, fetcher: u.fetcher })).status).toBe(403)
    expect(u.sent).toHaveLength(0)

    expect((await run({ origin: 'https://base.inphinity.trade' })).status).toBe(200)
    // Production (apex and www) is allowed from any deployment, e.g. a request routed to the staging host.
    expect((await run({ origin: 'https://www.inphinity.trade' })).status).toBe(200)
    expect((await run({ origin: 'https://inphinity.trade' })).status).toBe(200)
    const preview = new Request('https://inphinity-abc.vercel.app/api/rpc', { method: 'POST', body: JSON.stringify(call('eth_chainId')), headers: { origin: 'https://inphinity-abc.vercel.app' } })
    expect((await handleRpc(preview, { env, fetcher: u.fetcher })).status).toBe(200)
    expect((await run({ origin: 'http://localhost:5173' }, { ...env, RPC_ALLOWED_ORIGINS: 'http://localhost:5173/' })).status).toBe(200)
    const bare = new Request('https://base.inphinity.trade/api/rpc', { method: 'POST', body: JSON.stringify(call('eth_chainId')) })
    expect((await handleRpc(bare, { env, fetcher: u.fetcher })).status).toBe(200)
  })

  test('scrubs the upstream URL and key from error text; keeps revert data', async () => {
    const u = upstream((c) => ({ jsonrpc: '2.0', id: c.id, error: { code: 3, message: `execution reverted (via ${SECRET}) key ${KEY}`, data: '0xdeadbeef' } }))
    const res = await handleRpc(req(call('eth_call')), { env, fetcher: u.fetcher })
    const text = await res.text()
    expect(text).not.toContain(KEY)
    expect(text).not.toContain('alchemy')
    const body = JSON.parse(text) as Resp
    expect(body.error?.code).toBe(3)
    expect(body.error?.message).toContain('execution reverted')
    expect(body.error?.data).toBe('0xdeadbeef')
  })

  test('an upstream HTTP failure or timeout is a generic 502 with no upstream text', async () => {
    const leaky = (() => Promise.resolve(new Response(`Unauthorized for ${SECRET}`, { status: 401 }))) as unknown as typeof fetch
    const res = await handleRpc(req([call('eth_chainId', 1), call('eth_blockNumber', 2)]), { env, fetcher: leaky })
    expect(res.status).toBe(502)
    const text = await res.text()
    expect(text).not.toContain(KEY)
    expect(text).not.toContain('alchemy')
    expect((JSON.parse(text) as Resp[]).map((r) => r.id)).toEqual([1, 2])

    const throws = (() => Promise.reject(new TypeError(`fetch failed: ${SECRET}`))) as unknown as typeof fetch
    const res2 = await handleRpc(req(call('eth_chainId')), { env, fetcher: throws })
    expect(res2.status).toBe(502)
    expect(await res2.text()).not.toContain(KEY)
  })

  test('sends Origin upstream (RPC_ORIGIN, default production) and no Authorization without a secret', async () => {
    const u = upstream()
    await handleRpc(req(call('eth_chainId')), { env, fetcher: u.fetcher })
    expect(u.sent[0].headers.origin).toBe('https://inphinity.trade')
    expect(u.sent[0].headers.authorization).toBeUndefined()
    await handleRpc(req(call('eth_chainId')), { env: { ...env, RPC_ORIGIN: 'https://base.inphinity.trade' }, fetcher: u.fetcher })
    expect(u.sent[1].headers.origin).toBe('https://base.inphinity.trade')
  })

  const INFURA = 'https://base-mainnet.infura.io/v3/0123456789abcdef0123456789abcdef'
  const RPC_SECRET = 'Sup3rS3cretValue+/=xyz'
  const BASIC = `Basic ${Buffer.from(`:${RPC_SECRET}`).toString('base64')}`

  test('RPC_SECRET is sent as Basic auth with an empty username, and scrubbed from upstream errors', async () => {
    const u = upstream((c) => ({ jsonrpc: '2.0', id: c.id, error: { code: -32000, message: `bad auth ${RPC_SECRET} (${BASIC}) at ${INFURA}` } }))
    const res = await handleRpc(req(call('eth_call')), { env: { RPC_URL: INFURA, RPC_SECRET }, fetcher: u.fetcher })
    expect(u.sent[0].url).toBe(INFURA)
    expect(u.sent[0].headers.authorization).toBe(BASIC)
    const text = await res.text()
    for (const leak of [RPC_SECRET, BASIC.slice(6), '0123456789abcdef0123456789abcdef', 'infura']) expect(text).not.toContain(leak)

    const leaky = (() => Promise.resolve(new Response(`denied: ${RPC_SECRET}`, { status: 401 }))) as unknown as typeof fetch
    const res2 = await handleRpc(req(call('eth_chainId')), { env: { RPC_URL: INFURA, RPC_SECRET }, fetcher: leaky })
    expect(res2.status).toBe(502)
    expect(await res2.text()).not.toContain(RPC_SECRET)
  })

  test('credentials embedded in RPC_URL are moved into the Authorization header', async () => {
    const embedded = `https://:${encodeURIComponent(RPC_SECRET)}@base-mainnet.infura.io/v3/0123456789abcdef0123456789abcdef`
    const up = upstreamFrom({ RPC_URL: embedded })
    expect(up.url).toBe(INFURA)
    expect(up.headers.authorization).toBe(BASIC)
    const u = upstream((c) => ({ jsonrpc: '2.0', id: c.id, error: { code: -32000, message: `echo ${embedded} ${RPC_SECRET}` } }))
    const text = await (await handleRpc(req(call('eth_call')), { env: { RPC_URL: embedded }, fetcher: u.fetcher })).text()
    expect(u.sent[0].url).toBe(INFURA)
    expect(text).not.toContain(RPC_SECRET)
    expect(text).not.toContain(encodeURIComponent(RPC_SECRET))
  })

  test('scrub() removes URL, host and key segments', () => {
    const s = scrub(`a ${SECRET} b ${KEY} c base-mainnet.g.alchemy.com d https://other.example/x?k=1`, SECRET)
    expect(s).not.toContain(KEY)
    expect(s).not.toContain('alchemy')
    expect(s).not.toContain('other.example')
  })

  test('rate limit gives 429 per IP, counted in calls', async () => {
    const u = upstream()
    let t = 1_000_000
    const deps = { env, fetcher: u.fetcher, now: () => t }
    const batch = Array.from({ length: RPC_MAX_BATCH }, (_, i) => call('eth_chainId', i))
    for (let i = 0; i < CALLS_PER_IP_PER_MIN / RPC_MAX_BATCH; i++) expect((await handleRpc(req(batch), deps)).status).toBe(200)
    const over = await handleRpc(req(call('eth_chainId')), deps)
    expect(over.status).toBe(429)
    expect(over.headers.get('retry-after')).toBe('60')
    // Another IP is unaffected; the first recovers after a minute.
    expect((await handleRpc(req(call('eth_chainId'), { 'x-real-ip': '5.6.7.8' }), deps)).status).toBe(200)
    t += 61_000
    expect((await handleRpc(req(call('eth_chainId')), deps)).status).toBe(200)
  })
})
