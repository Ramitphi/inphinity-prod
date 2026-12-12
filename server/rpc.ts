import { http, type HttpTransport } from 'viem'
import { upstreamFrom } from '../src/lib/rpc-proxy.js'

/**
 * Base RPC transport for server code (API routes, crons): the `RPC_URL` Secret with `RPC_SECRET` as Basic auth and
 * the Origin header, exactly as `/api/rpc` and the P&L indexer send them (DECISIONS §18), or the public Base RPC when
 * `RPC_URL` is unset. A plain `http(RPC_URL)` is refused by the provider: the recurring-buy API and keeper failed
 * with "HTTP request failed." on staging until they used this (12 Dec).
 */
export function serverTransport(env: Record<string, string | undefined> = process.env): HttpTransport {
  const up = upstreamFrom(env)
  return http(up.url, { retryCount: 2, retryDelay: 400, fetchOptions: { headers: up.headers } })
}
