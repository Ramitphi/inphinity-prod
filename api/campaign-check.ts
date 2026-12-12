/**
 * POST /api/campaign-check[?since=YYYY-MM-DD&minUsd=N&exclude=<list>] → Gifted Stock's Partner API task for "buy an Inphinity
 * index" (server/campaign-check.ts, DECISIONS §49). 200 when the wallet has a qualifying buy through Inphinity, 400
 * with a message when not yet. With `GIFTEDSTOCK_TASK_KEY` set (the same key saved in the campaign task), every call
 * must carry a valid signature; anything else gets 401, which Gifted Stock shows as "the API did not answer", never
 * as a failed task. Only POST is exported. On a miss the indexer catches up for up to ~4 s before we look again, so a
 * buy made a few seconds ago usually passes on the first Verify; anything still pending keeps syncing in the
 * background for 20 s, so a second Verify a minute later passes (DECISIONS §49).
 */
import { waitUntil } from '@vercel/functions'
import { db } from '../server/db.js'
import { checkParams, inphinityBuy, NOT_ELIGIBLE_MESSAGE, notYetMessage, signedByGiftedStock, walletOf } from '../server/campaign-check.js'
import { maybeSync } from '../server/sync.js'
import { createLimiter, tooMany } from '../src/lib/ratelimit.js'
import type { Sql } from '../server/db.js'

/** `catchUp` brings the indexer up to date (bounded in time; never throws) before a miss is re-checked. */
export type Deps = { key: string | null; sql: () => Sql; nowS: () => number; catchUp: (sql: Sql) => Promise<unknown> }

/** The longest a miss waits for the indexer before answering (Gifted Stock gives up at 10 s). */
export const CATCH_UP_WAIT_MS = 6_000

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
  // An earlier campaign's winners can't take part (the task URL's ?exclude=): answered before any database work.
  if (params.excluded.has(wallet)) return answer(400, { message: NOT_ELIGIBLE_MESSAGE })
  try {
    const sql = deps.sql()
    let usd = await inphinityBuy(sql, wallet, params)
    if (usd === null) {
      await deps.catchUp(sql)
      usd = await inphinityBuy(sql, wallet, params)
    }
    if (usd !== null) return answer(200, { message: 'Done: you bought an index on Inphinity.' })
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
  // Catch up on recent trades before answering a miss: sync if the last round is over 5 s old (not the usual 60 s),
  // for up to ~4 s inline, then 20 s in the background. Capped at CATCH_UP_WAIT_MS so Gifted Stock's 10 s timeout is
  // never hit; a sync still running then carries on under waitUntil.
  catchUp: (sql) => {
    const run = maybeSync(sql, { maxAgeMs: 5_000, inlineMs: 4_000, backgroundMs: 20_000, waitUntil })
    waitUntil(run)
    return Promise.race([run, new Promise((ok) => setTimeout(ok, CATCH_UP_WAIT_MS))])
  },
})
