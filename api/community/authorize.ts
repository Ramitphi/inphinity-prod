/**
 * /api/community/authorize: approves one community-coin launch on Inphinity's launchpad (DECISIONS §13; logic in
 * src/lib/community-server.ts). The browser's `client.launch` reaches it through `remoteAuthorizer`.
 *
 * POST <the SDK's authorization request JSON> → 200 { nonce, deadline, signature, paramsHash } (valid for 600 s, once)
 *      or { error } with 400, 403, 409 (room has a coin, or the index can't be paired now), 451 (restricted location),
 *      502 or 503 (not set up: COMMUNITY_LAUNCHPAD_ID or COMMUNITY_SIGNER_KEY missing).
 *
 * Env (server-only): COMMUNITY_LAUNCHPAD_ID, COMMUNITY_SIGNER_KEY (the launchpad signer's private key; Vercel env only,
 * never committed), the rooms' Blob store, RPC_URL (optional).
 */
import { authorizeRoute } from '../../src/lib/community-server.js'

export function POST(request: Request): Promise<Response> {
  return authorizeRoute(process.env, request)
}
