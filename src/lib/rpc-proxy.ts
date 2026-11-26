/**
 * The logic behind POST /api/rpc (DECISIONS §18): forwards the app's JSON-RPC reads to a private Base RPC whose URL
 * (with its API key) lives only in the server-side `RPC_URL` Secret, so the key never reaches the browser bundle.
 * Without `RPC_URL` it forwards to the public Base RPC.
 *
 * - Read methods only (`RPC_READ_METHODS`); anything else gets a per-item JSON-RPC error and never reaches upstream.
 * - JSON-RPC batches up to `RPC_MAX_BATCH` calls, bodies up to `MAX_BODY_BYTES`.
 * - Browsers on another site are refused (Origin, or Referer when there is no Origin). Requests with neither are not
 *   from a page on another site (browsers always send Origin on a cross-site POST), so they pass and are only rate
 *   limited: a scraper with curl gets no more than a scraper of mainnet.base.org would.
 * - A best-effort per-instance, per-IP limit counted in calls (a batch of 20 counts 20), as in api/recommend.ts. The
 *   real limits are the provider's own quota and, if needed, a Vercel WAF rule.
 * - 10 s upstream timeout, `cache-control: no-store`, and the upstream URL, key, secret and host are never returned:
 *   upstream failures become a generic error and upstream error text is scrubbed.
 * - Upstream requests carry `Origin: RPC_ORIGIN` (default the production site), for a provider key with an Origins
 *   allowlist, and `Authorization: Basic base64(':' + RPC_SECRET)` when set (Infura's "API key secret"). Credentials
 *   embedded in `RPC_URL` (`https://:secret@host/…`) are moved into that header, since Node's fetch refuses them.
 *
 * Plain Web APIs only (no Node or browser imports): Vercel runs it on Node, tests run it on bun.
 */
import { RPC_MAX_BATCH, RPC_READ_METHODS } from './rpc-methods.js'

export const PUBLIC_RPC = 'https://mainnet.base.org'
export const MAX_BODY_BYTES = 64 * 1024
export const UPSTREAM_TIMEOUT_MS = 10_000
/** Calls (not requests) per IP per minute, per function instance. A busy page makes well under 100. */
export const CALLS_PER_IP_PER_MIN = 600
/** Production (AGENTS.md, 23 Nov): inphinity.trade, which 308-redirects to www. Sent upstream as Origin by default. */
export const PRODUCTION_ORIGIN = 'https://inphinity.trade'
/** The site's own hosts: production (apex and www) and staging. Always allowed to call /api/rpc. */
export const SITE_ORIGINS = ['https://inphinity.trade', 'https://www.inphinity.trade', 'https://base.inphinity.trade'] as const

const ALLOWED = new Set<string>(RPC_READ_METHODS)

type Id = string | number | null
type RpcRequest = { jsonrpc: '2.0'; id: Id; method: string; params?: unknown[] | Record<string, unknown> }
type RpcError = { code: number; message: string; data?: unknown }
type RpcResponse = { jsonrpc: '2.0'; id: Id; result?: unknown; error?: RpcError }

export type RpcDeps = {
  env: Record<string, string | undefined>
  fetcher?: typeof fetch
  now?: () => number
}

const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' }
const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } })
const rpcError = (id: Id, code: number, message: string): RpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } })

// ── Rate limit ───────────────────────────────────────────────────────────────────────────────────────────────────
const hits = new Map<string, { start: number; n: number }>()
function clientIp(request: Request): string {
  return request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}
function limited(ip: string, calls: number, t: number): boolean {
  if (hits.size > 5_000) for (const [k, h] of hits) if (t - h.start > 60_000) hits.delete(k)
  const h = hits.get(ip)
  if (!h || t - h.start > 60_000) { hits.set(ip, { start: t, n: calls }); return calls > CALLS_PER_IP_PER_MIN }
  h.n += calls
  return h.n > CALLS_PER_IP_PER_MIN
}

/** For tests: forget the per-instance counters. */
export function resetRpcProxyForTests() { hits.clear() }

// ── Origin check ─────────────────────────────────────────────────────────────────────────────────────────────────
function originOf(value: string | null): string | null {
  if (value === null) return null
  try { return new URL(value).origin } catch { return 'invalid' }
}

/** The production site, the deployment's own origin (previews), and any listed in `RPC_ALLOWED_ORIGINS`. */
export function originAllowed(request: Request, env: RpcDeps['env']): boolean {
  const origin = request.headers.get('origin') !== null ? originOf(request.headers.get('origin')) : originOf(request.headers.get('referer'))
  if (origin === null) return true
  const allowed = new Set<string>([...SITE_ORIGINS, new URL(request.url).origin])
  const fwdHost = request.headers.get('x-forwarded-host')
  if (fwdHost) allowed.add(`https://${fwdHost}`)
  for (const o of (env.RPC_ALLOWED_ORIGINS ?? '').split(',')) if (o.trim()) allowed.add(o.trim().replace(/\/+$/, ''))
  return allowed.has(origin)
}

// ── Upstream ─────────────────────────────────────────────────────────────────────────────────────────────────────
export type Upstream = { url: string; headers: Record<string, string>; secrets: string[] }

const base64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))

/** Where and how to call the provider: URL without embedded credentials, Origin and auth headers, what to scrub. */
export function upstreamFrom(env: RpcDeps['env']): Upstream {
  const raw = env.RPC_URL?.trim() || PUBLIC_RPC
  const secrets = [raw]
  let url = raw
  let basic: string | null = null
  try {
    const u = new URL(raw)
    if (u.username || u.password) {
      const user = decodeURIComponent(u.username)
      const pass = decodeURIComponent(u.password)
      secrets.push(u.username, u.password, user, pass)
      basic = `${user}:${pass}`
      u.username = ''
      u.password = ''
      url = u.toString()
      secrets.push(url)
    }
  } catch { /* a bad RPC_URL fails at fetch and is reported scrubbed */ }
  const secret = env.RPC_SECRET?.trim()
  if (secret) { basic = `:${secret}`; secrets.push(secret) }
  const headers: Record<string, string> = { 'content-type': 'application/json', origin: env.RPC_ORIGIN?.trim() || PRODUCTION_ORIGIN }
  if (basic) {
    headers.authorization = `Basic ${base64(basic)}`
    secrets.push(base64(basic), basic)
  }
  return { url, headers, secrets: secrets.filter((x) => x.length >= 4) }
}

// ── Scrubbing ────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Removes the upstream URL, its host, every path segment or query value long enough to be a key, and any `extra`
 * strings (the secret, its Basic header value).
 */
export function scrub(text: string, upstream: string, extra: string[] = []): string {
  const secrets = new Set<string>([upstream, upstream.replace(/\/+$/, ''), ...extra])
  try {
    const u = new URL(upstream)
    secrets.add(u.host)
    for (const seg of u.pathname.split('/')) if (seg.length >= 8) secrets.add(seg)
    for (const [, v] of u.searchParams) if (v.length >= 8) secrets.add(v)
    if (u.username) secrets.add(u.username)
    if (u.password) secrets.add(u.password)
  } catch { /* not a URL: the whole string is already listed */ }
  let out = text
  for (const s of [...secrets].filter(Boolean).sort((a, b) => b.length - a.length)) out = out.split(s).join('[redacted]')
  return out.replace(/\b(?:https?|wss?):\/\/[^\s"'<>]+/gi, '[redacted]')
}

const HEX = /^0x[0-9a-fA-F]*$/
function cleanError(error: unknown, up: Upstream): RpcError {
  const clean = (t: string) => scrub(t, up.url, up.secrets).slice(0, 500)
  if (!error || typeof error !== 'object') return { code: -32603, message: 'Internal error' }
  const e = error as { code?: unknown; message?: unknown; data?: unknown }
  const out: RpcError = {
    code: typeof e.code === 'number' ? e.code : -32603,
    message: clean(typeof e.message === 'string' ? e.message : 'Internal error'),
  }
  // Revert data (hex) passes untouched so the app can decode it; anything else is scrubbed text or dropped.
  if (typeof e.data === 'string') out.data = HEX.test(e.data) ? e.data : clean(e.data)
  else if (e.data && typeof e.data === 'object' && typeof (e.data as { data?: unknown }).data === 'string' && HEX.test((e.data as { data: string }).data))
    out.data = (e.data as { data: string }).data
  return out
}

// ── Validation ───────────────────────────────────────────────────────────────────────────────────────────────────
function validId(id: unknown): id is Id {
  return id === null || typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))
}

/** Checks one call; returns the call, or the error response to send back for it. */
function check(item: unknown): RpcRequest | RpcResponse {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return rpcError(null, -32600, 'Invalid Request')
  const r = item as Record<string, unknown>
  const id = validId(r.id) ? r.id : null
  if (r.jsonrpc !== '2.0' || typeof r.method !== 'string' || !validId(r.id)) return rpcError(id, -32600, 'Invalid Request')
  if (r.params !== undefined && (typeof r.params !== 'object' || r.params === null)) return rpcError(id, -32602, 'Invalid params')
  if (!ALLOWED.has(r.method)) return rpcError(id, -32601, `Method not allowed by this proxy: ${r.method.slice(0, 64)}`)
  return { jsonrpc: '2.0', id, method: r.method, ...(r.params !== undefined ? { params: r.params as RpcRequest['params'] } : {}) }
}
const isRequest = (x: RpcRequest | RpcResponse): x is RpcRequest => 'method' in x

// ── Handler ──────────────────────────────────────────────────────────────────────────────────────────────────────
export async function handleRpc(request: Request, deps: RpcDeps): Promise<Response> {
  if (request.method !== 'POST') return reply({ error: 'POST only' }, 405, { allow: 'POST' })
  if (!originAllowed(request, deps.env)) return reply(rpcError(null, -32600, 'Origin not allowed'), 403)

  const declared = Number(request.headers.get('content-length'))
  if (declared > MAX_BODY_BYTES) return reply(rpcError(null, -32600, 'Request too large'), 413)
  const raw = await request.text()
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return reply(rpcError(null, -32600, 'Request too large'), 413)

  let body: unknown
  try { body = JSON.parse(raw) } catch { return reply(rpcError(null, -32700, 'Parse error'), 400) }
  const batch = Array.isArray(body)
  const items = batch ? (body as unknown[]) : [body]
  if (items.length === 0) return reply(rpcError(null, -32600, 'Empty batch'), 400)
  if (items.length > RPC_MAX_BATCH) return reply(rpcError(null, -32600, `Batch too large (max ${RPC_MAX_BATCH})`), 413)

  const now = deps.now ?? Date.now
  if (limited(clientIp(request), items.length, now())) return reply(rpcError(null, -32005, 'Too many requests'), 429, { 'retry-after': '60' })

  const checked = items.map(check)
  const calls = checked.flatMap((c, i) => (isRequest(c) ? [{ i, call: c }] : []))
  const out: RpcResponse[] = checked.map((c) => (isRequest(c) ? rpcError(c.id, -32603, 'Internal error') : c))

  if (calls.length) {
    const up = upstreamFrom(deps.env)
    // Fresh ids upstream (0..n-1), so duplicate or odd client ids can't mix answers up.
    const sent = calls.map(({ call }, k) => ({ ...call, id: k }))
    const fetcher = deps.fetcher ?? fetch
    let answers: unknown
    try {
      const res = await fetcher(up.url, {
        method: 'POST',
        headers: up.headers,
        body: JSON.stringify(batch ? sent : sent[0]),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      })
      if (!res.ok) throw new Error(`upstream HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
      answers = await res.json()
    } catch (e) {
      // Logged scrubbed, never returned. 502 lets the browser's fallback transport move on to the public RPC.
      console.error(`rpc upstream failed: ${scrub(e instanceof Error ? `${e.name}: ${e.message}` : String(e), up.url, up.secrets).slice(0, 300)}`)
      const failed = calls.map(({ call }) => rpcError(call.id, -32603, 'Upstream RPC unavailable'))
      return reply(batch ? failed : failed[0], 502)
    }
    const list = Array.isArray(answers) ? answers : [answers]
    for (const a of list) {
      if (!a || typeof a !== 'object') continue
      const ans = a as { id?: unknown; result?: unknown; error?: unknown }
      const k = typeof ans.id === 'number' ? ans.id : Number(ans.id)
      const slot = Number.isInteger(k) ? calls[k] : undefined
      if (!slot) continue
      out[slot.i] = 'error' in ans && ans.error !== undefined
        ? { jsonrpc: '2.0', id: slot.call.id, error: cleanError(ans.error, up) }
        : { jsonrpc: '2.0', id: slot.call.id, result: ans.result ?? null }
    }
  }
  return reply(batch ? out : out[0])
}
