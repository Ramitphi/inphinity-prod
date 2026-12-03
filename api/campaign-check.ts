/**
 * POST /api/campaign-check[?since=YYYY-MM-DD&minUsd=N] → Gifted Stock's Partner API task for "buy an Inphinity
 * index" (server/campaign-check.ts, DECISIONS §49). 200 when the wallet has a qualifying buy through Inphinity, 400
 * with a message when not yet. With `GIFTEDSTOCK_TASK_KEY` set (the same key saved in the campaign task), every call
 * must carry a valid signature; anything else gets 401, which Gifted Stock shows as "the API did not answer", never
 * as a failed task. Only POST is exported. A miss also starts a background sync so a fresh buy counts soon.
 */
import { waitUntil } from '@vercel/functions'
import { db } from '../server/db.js'
import { checkParams, inphinityBuy, notYetMessage, signedByGiftedStock, walletOf } from '../server/campaign-check.js'
import { maybeSync } from '../server/sync.js'
import { createLimiter, tooMany } from '../src/lib/ratelimit.js'
import type { Sql } from '../server/db.js'

export type Deps = { key: string | null; sql: () => Sql; nowS: () => number; afterMiss: (sql: Sql) => void }

const limiter = createLimiter(300)
export const resetCampaignCheckForTests = () => limiter.reset()
const answer = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return answer(405, { message: 'POST only' })
  if (limiter.limited(req)) return tooMany()
  const raw = await req.text()
  if (deps.key && !signedByGiftedStock(deps.key, req.headers.get('x-giftedstock-timestamp'), req.headers.get('x-giftedstock-signature'), raw, deps.nowS())) {
    return answer(401, { message: 'unsigned' })
  }
  const params = checkParams(new URL(req.url))
  if ('error' in params) return answer(500, { message: params.error }) // a misconfigured task URL, not the participant's fault
  let body: unknown
  try { body = JSON.parse(raw) } catch { return answer(400, { message: 'Send the wallet as accounts.wallet.' }) }
  const wallet = walletOf(body)
  if (!wallet) return answer(400, { message: 'Send the wallet as accounts.wallet.' })
  try {
    const sql = deps.sql()
    const usd = await inphinityBuy(sql, wallet, params)
    if (usd !== null) return answer(200, { message: 'Done: you bought an index on Inphinity.' })
    deps.afterMiss(sql)
    return answer(400, { message: notYetMessage(params) })
  } catch (e) {
    console.error(e)
    return answer(503, { message: 'try again in a minute' })
  }
}

export const POST = (req: Request) => handle(req, {
  key: process.env.GIFTEDSTOCK_TASK_KEY?.trim() || null,
  sql: db,
  nowS: () => Math.floor(Date.now() / 1000),
  // Catch up on recent trades in the background, so a buy made just now counts on the next Verify.
  afterMiss: (sql) => waitUntil(maybeSync(sql, { inlineMs: 0, backgroundMs: 20_000, waitUntil }).then(() => undefined)),
})
