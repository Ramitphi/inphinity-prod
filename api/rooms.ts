/**
 * /api/rooms: the in-app room of each Inphinity index (DECISIONS §12; logic in src/lib/rooms-server.ts).
 *
 * GET  ?index=0x…  → RoomResponse: the room (built from Bankr on first request; owner = the index's creator) and its
 *                    latest 50 visible posts, newest first. CDN-cached for 5 seconds.
 * POST {action: 'post', index, text, time, address, signature}  → 201 {post}
 *      {action: 'hide', index, postId, time, address, signature} → 200 {post}
 *      {action: 'coin', index, token}                            → 201 {room} (200 when already attached)
 *      The server rebuilds the signed message from these fields (src/lib/rooms.ts) and verifies it on Base. `coin`
 *      needs no signature: the server reads the coin from Bankr's launch contracts (DECISIONS §13).
 *      Errors are {error} with 400, 401, 403, 404, 409, 429, 451 (restricted location) or 503 (no Blob store).
 *
 * Env: the Feed's Blob store (BLOB_STORE_ID or BLOB_READ_WRITE_TOKEN), ROOM_ADMINS (comma-separated addresses that
 * can hide posts anywhere), ROOM_MIN_USD (smallest holding that may post, default 1), RPC_URL (Base RPC, optional),
 * COMMUNITY_LAUNCHPAD_ID (Inphinity's launchpad; the `coin` action answers 503 without it).
 */
import { createRoomCache, depsFromEnv, roomsHandler } from '../src/lib/rooms-server.js'

export type { RoomResponse, RoomPostResponse, RoomRequest } from '../src/lib/rooms.js'

// Post bodies and rooms built without a store, kept while this function instance is warm.
const cache = createRoomCache()

export function GET(request: Request): Promise<Response> {
  return roomsHandler(depsFromEnv(process.env, request, cache)).GET(request)
}

export function POST(request: Request): Promise<Response> {
  return roomsHandler(depsFromEnv(process.env, request, cache)).POST(request)
}
