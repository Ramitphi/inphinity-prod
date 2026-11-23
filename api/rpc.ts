/**
 * POST /api/rpc: the browser's Base RPC (DECISIONS §14). Forwards read-only JSON-RPC to the server-side `RPC_URL`
 * Secret (a private provider URL with its key), or to the public Base RPC when unset. The checks (method allowlist,
 * batch and body caps, Origin, per-IP limit, timeout, scrubbing) live in src/lib/rpc-proxy.ts. Only POST is exported,
 * so Vercel answers other methods with 405. Not cached.
 */
import { handleRpc } from '../src/lib/rpc-proxy.js'

export function POST(request: Request): Promise<Response> {
  return handleRpc(request, { env: process.env })
}
