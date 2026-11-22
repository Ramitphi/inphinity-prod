/**
 * /api/coin-metadata: a community coin's metadata JSON, its `metadataUri` (DECISIONS §13; logic in
 * src/lib/community-server.ts and src/lib/community.ts).
 *
 * GET ?index=0x…&name=…&symbol=…[&description=…] → { name, symbol, description, image, external_url }
 *     The launch fixes the link (no metadata admin), so the answer never changes and the CDN keeps it for a day.
 *     Errors are { error } with 400 (bad query), 404 (not an index Inphinity lists) or 502 (Bankr unavailable).
 */
import { bankrApi } from '../src/lib/bankr.js'
import { metadataHandler } from '../src/lib/community-server.js'

export const GET = metadataHandler({ loadIndex: (index) => bankrApi.getIndex(index) })
