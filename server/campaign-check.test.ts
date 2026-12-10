/// <reference types="bun" />
/**
 * Gifted Stock's Partner API task (DECISIONS §49): only Gifted Stock's signed calls are answered when a key is set,
 * a wallet with a qualifying buy through Inphinity gets 200, anyone else 400 with a one-line message.
 */
import { beforeEach, describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { checkParams, NOT_ELIGIBLE_MESSAGE, notYetMessage, signedByGiftedStock, walletOf } from './campaign-check'
import { CAMPAIGN_EXCLUDE } from './campaign-lists'
import { handle, resetCampaignCheckForTests, type Deps } from '../api/campaign-check'
import type { Sql } from './db'

const KEY = 'test-key-123'
const NOW = 1_800_000_000
const W = '0x02f9be9d8844afe421fe622025956340963e7a22'
const sign = (raw: string, ts = String(NOW), key = KEY) => createHmac('sha256', key).update(`${ts}.${raw}`).digest('hex')
const body = (wallet = W) => JSON.stringify({ userId: wallet, communityId: 'inphinity', questId: '412', requestId: 'r', accounts: { wallet }, blockchain: 'base', chainId: 8453, campaignId: 'abcde' })

describe('signedByGiftedStock', () => {
  const raw = body()
  test('accepts their HMAC of "<timestamp>.<raw body>"', () => {
    expect(signedByGiftedStock(KEY, String(NOW), sign(raw), raw, NOW)).toBe(true)
  })
  test('refuses another key, a changed body, a replay after 5 minutes, or missing headers', () => {
    expect(signedByGiftedStock(KEY, String(NOW), sign(raw, String(NOW), 'other'), raw, NOW)).toBe(false)
    expect(signedByGiftedStock(KEY, String(NOW), sign(raw), raw.replace('412', '413'), NOW)).toBe(false)
    expect(signedByGiftedStock(KEY, String(NOW), sign(raw), raw, NOW + 301)).toBe(false)
    expect(signedByGiftedStock(KEY, null, sign(raw), raw, NOW)).toBe(false)
    expect(signedByGiftedStock(KEY, String(NOW), 'zz', raw, NOW)).toBe(false)
  })
})

describe('task settings and wallet', () => {
  test('since and minUsd come from the endpoint URL saved in the task', () => {
    expect(checkParams(new URL('https://x/api/campaign-check'))).toEqual({ since: null, minUsd: 1, excluded: new Set() })
    const p = checkParams(new URL('https://x/api/campaign-check?since=2026-12-05&minUsd=5'))
    expect('error' in p ? null : [p.since?.toISOString(), p.minUsd]).toEqual(['2026-12-05T00:00:00.000Z', 5])
    expect(checkParams(new URL('https://x/?since=soon'))).toHaveProperty('error')
    expect(checkParams(new URL('https://x/?minUsd=-1'))).toHaveProperty('error')
  })
  test('reads accounts.wallet (or userId), lowercased; refuses anything else', () => {
    expect(walletOf({ accounts: { wallet: W.toUpperCase().replace('0X', '0x') } })).toBe(W)
    expect(walletOf({ userId: W })).toBe(W)
    expect(walletOf({ accounts: { wallet: 'nope' } })).toBeNull()
  })
  test('the not-yet message fits Gifted Stock\'s 200-character line', () => {
    const p = checkParams(new URL('https://x/?since=2026-12-05&minUsd=5'))
    if ('error' in p) throw new Error(p.error)
    expect(notYetMessage(p).length).toBeLessThanOrEqual(200)
    expect(notYetMessage(p)).toContain('since 2026-12-05')
  })
})

describe('POST /api/campaign-check', () => {
  let buys: Record<string, number>
  let misses: number
  /** A buy the indexer has not stored yet: it lands when the handler catches up. */
  let pending: number
  const sql = ((_: TemplateStringsArray, ...vals: unknown[]) => Promise.resolve([{ usd: buys[String(vals[0])] ?? null }])) as unknown as Sql
  const deps = (key: string | null = KEY): Deps => ({ key, sql: () => sql, nowS: () => NOW, catchUp: () => { misses++; if (pending) { buys[W] = pending; pending = 0 } return Promise.resolve() } })
  const req = (raw: string, url = 'https://www.inphinity.trade/api/campaign-check', signed = true) => new Request(url, {
    method: 'POST', body: raw,
    headers: signed ? { 'x-giftedstock-timestamp': String(NOW), 'x-giftedstock-signature': sign(raw), 'x-real-ip': '1.2.3.4' } : { 'x-real-ip': '1.2.3.4' },
  })
  beforeEach(() => { resetCampaignCheckForTests(); buys = {}; misses = 0; pending = 0 })

  test('a wallet that bought through Inphinity is done (200)', async () => {
    buys[W] = 25
    const r = await handle(req(body()), deps())
    expect(r.status).toBe(200)
    expect(misses).toBe(0)
  })
  test('a buy the indexer has not stored yet passes on the first Verify: a miss catches up, then looks again', async () => {
    pending = 2
    const r = await handle(req(body()), deps())
    expect(r.status).toBe(200)
    expect(misses).toBe(1)
  })
  test('a wallet with no buy gets 400 with the message after one catch-up', async () => {
    const r = await handle(req(body()), deps())
    expect(r.status).toBe(400)
    expect(((await r.json()) as { message: string }).message).toContain('inphinity.trade')
    expect(misses).toBe(1)
  })
  test('a buy under minUsd does not count', async () => {
    buys[W] = 0.5
    expect((await handle(req(body()), deps())).status).toBe(400)
  })
  test('with a key set, an unsigned or forged call gets 401 (shown as "API did not answer", not a failed task)', async () => {
    buys[W] = 25
    expect((await handle(req(body(), undefined, false), deps())).status).toBe(401)
    const raw = body()
    const forged = new Request('https://x/api/campaign-check', { method: 'POST', body: raw, headers: { 'x-giftedstock-timestamp': String(NOW), 'x-giftedstock-signature': sign(raw, String(NOW), 'wrong') } })
    expect((await handle(forged, deps())).status).toBe(401)
  })
  test('a wallet on the task\'s exclusion list (an earlier campaign\'s winners) is not eligible, whatever it bought', async () => {
    CAMPAIGN_EXCLUDE['test-winners'] = [W.toUpperCase().replace('0X', '0x')]
    buys[W] = 25
    let queried = 0
    const counting = { ...deps(), sql: () => { queried++; return sql } }
    const r = await handle(req(body(), 'https://www.inphinity.trade/api/campaign-check?since=2026-12-11&exclude=test-winners'), counting)
    expect(r.status).toBe(400)
    expect(((await r.json()) as { message: string }).message).toBe(NOT_ELIGIBLE_MESSAGE)
    expect(queried).toBe(0)
    expect(NOT_ELIGIBLE_MESSAGE.length).toBeLessThanOrEqual(200)
    // Anyone else on the same task is checked as usual.
    buys['0x905040585a59c5b0e83be2b247fc15a81ff4e533'] = 25
    expect((await handle(req(body('0x905040585a59c5b0e83be2b247fc15a81ff4e533'), 'https://www.inphinity.trade/api/campaign-check?exclude=test-winners'), deps())).status).toBe(200)
    delete CAMPAIGN_EXCLUDE['test-winners']
  })
  test('the first campaign\'s winners list: 25 distinct lowercase addresses', () => {
    const list = CAMPAIGN_EXCLUDE['winners-2026-12']
    expect(list.length).toBe(25)
    expect(new Set(list).size).toBe(25)
    for (const w of list) expect(w).toMatch(/^0x[0-9a-f]{40}$/)
    expect(list).toContain('0x70d9b2084d24823789073d3732a327b2c18a7e6f')
  })
  test('a task URL naming a list that doesn\'t exist is a 500 (the campaign is misconfigured), not a failed task', async () => {
    expect((await handle(req(body(), 'https://x/api/campaign-check?exclude=nope'), deps())).status).toBe(500)
    expect(checkParams(new URL('https://x/?exclude=winners-2026-12'))).not.toHaveProperty('error')
  })
  test('without a key, unsigned calls are answered; a bad task URL is a 500; GET is refused', async () => {
    buys[W] = 25
    expect((await handle(req(body(), undefined, false), deps(null))).status).toBe(200)
    expect((await handle(req(body(), 'https://x/api/campaign-check?since=bad'), deps())).status).toBe(500)
    expect((await handle(new Request('https://x/api/campaign-check'), deps())).status).toBe(405)
  })
})
