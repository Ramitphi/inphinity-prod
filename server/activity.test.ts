/// <reference types="bun" />
/**
 * Creates, redeems and claims for the public analytics (DECISIONS §44): only a successful transaction that carries
 * Inphinity's Builder Code and does what its kind says is stored, once. The create case is Ramit's real GANS index
 * (29 Nov 2026), sent through MetaMask's DelegationManager, so the Builder Code sits inside the calldata, not at the end.
 */
import { beforeEach, describe, expect, test } from 'bun:test'
import type { Hex } from 'viem'
import fixture from './fixtures/create-gans.json'
import { parseActivity, type TxFacts } from './activity'
import { handle, resetActivityForTests, type Deps } from '../api/activity'
import { BANKR } from '../src/lib/bankr'
import type { Sql } from './db'

const SFX = '62635f633876627963696b0b0080218021802180218021802180218021'
const C = { factory: BANKR.factory, feeSplitter: BANKR.feeSplitter, usdc: BANKR.usdc }
const RAMIT = '0x02f9be9d8844afe421fe622025956340963e7a22'
const GANS_TX = fixture as unknown as TxFacts
const T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef' as Hex
const pad = (a: string) => `0x${a.slice(2).toLowerCase().padStart(64, '0')}` satisfies Hex
const word = (n: bigint) => `0x${n.toString(16).padStart(64, '0')}` satisfies Hex
const VAULT = '0x290eea2815a04e991a6e4b6da0f46ef847701fa9'
const withCode = `0x12345678${SFX}` as Hex

describe('parseActivity', () => {
  test('create: the index and the creator come from IndexCreated, the value from the USDC the creator paid', () => {
    const r = parseActivity('create', GANS_TX, SFX, C)
    if ('error' in r) throw new Error(r.error)
    expect(r.wallet).toBe(RAMIT)
    expect(r.vault).toMatch(/^0x[0-9a-f]{40}$/)
    expect(Number(r.usdcRaw) / 1e6).toBeCloseTo(106.2, 1)
  })
  test('refuses a transaction without the Builder Code, a failed one, or the wrong kind', () => {
    expect(parseActivity('create', { ...GANS_TX, input: '0x1234' }, SFX, C)).toEqual({ error: 'the transaction was not sent through Inphinity' })
    expect(parseActivity('create', { ...GANS_TX, status: 'reverted' }, SFX, C)).toEqual({ error: 'the transaction did not succeed' })
    expect(parseActivity('claim', GANS_TX, SFX, C)).toEqual({ error: 'Bankr\'s fee splitter was not involved' })
  })
  test('redeem: shares burned from the wallet', () => {
    const tx: TxFacts = { status: 'success', input: withCode, from: RAMIT, logs: [{ address: VAULT, topics: [T, pad(RAMIT), pad('0x0')], data: word(5n * 10n ** 18n) }] }
    expect(parseActivity('redeem', tx, SFX, C)).toEqual({ wallet: RAMIT, vault: VAULT, usdcRaw: 0n, sharesRaw: 5n * 10n ** 18n })
    expect(parseActivity('redeem', { ...tx, logs: [] }, SFX, C)).toEqual({ error: 'no index shares were burned' })
  })
  test('claim: USDC paid out by the fee splitter', () => {
    const tx: TxFacts = { status: 'success', input: withCode, from: RAMIT, logs: [{ address: BANKR.usdc, topics: [T, pad(BANKR.feeSplitter), pad(RAMIT)], data: word(543_800n) }] }
    expect(parseActivity('claim', tx, SFX, C)).toEqual({ wallet: RAMIT, vault: null, usdcRaw: 543_800n, sharesRaw: 0n })
  })
})

/** A stand-in for postgres.js: records inserts, answers "already stored?" from them. */
function fakeSql() {
  const stored: unknown[][] = []
  const sql = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
    const q = strings.join('?')
    if (q.includes('insert into app_activity')) { stored.push(vals); return Promise.resolve([{ tx_hash: vals[0] }]) }
    if (q.includes('from app_activity')) return Promise.resolve(stored.some((v) => v[0] === vals[0]) ? [{ '?column?': 1 }] : [])
    return Promise.resolve([])
  }) as unknown as Sql & { unsafe: () => Promise<unknown> }
  ;(sql as unknown as { unsafe: () => Promise<unknown> }).unsafe = () => Promise.resolve([])
  return { sql, stored }
}

describe('POST /api/activity', () => {
  const H = '0xf228a0896d19250b9111b926b142a9574566e237d14f0275f709f2527c9ab486'
  const post = (body: unknown, ip = '9.9.9.9') => new Request('https://www.inphinity.trade/api/activity', { method: 'POST', body: JSON.stringify(body), headers: { 'x-real-ip': ip } })
  let db: ReturnType<typeof fakeSql>
  let deps: Deps
  beforeEach(() => {
    resetActivityForTests()
    db = fakeSql()
    deps = {
      sql: () => db.sql, suffix: () => SFX,
      facts: (hash) => Promise.resolve(hash === H ? { ...GANS_TX, block: 63_683_000n, ts: new Date('2026-11-29T01:02:00Z') } : null),
      navAt: () => Promise.resolve(10n ** 18n), isIndex: () => Promise.resolve(true),
    }
  })
  test('bad input is a 400 and stores nothing', async () => {
    expect((await handle(post({ kind: 'buy', hash: H }), deps)).status).toBe(400)
    expect((await handle(post({ kind: 'create', hash: '0x12' }), deps)).status).toBe(400)
    expect(db.stored).toHaveLength(0)
  })
  test('a verified create is stored once, with the value from the chain', async () => {
    const r = await handle(post({ kind: 'create', hash: H }), deps)
    expect(r.status).toBe(201)
    expect(await r.json()).toEqual({ ok: true, stored: true })
    expect(db.stored).toHaveLength(1)
    expect(db.stored[0][3]).toBe(RAMIT)
    expect(db.stored[0][4] as number).toBeCloseTo(106.2, 1)
    expect(await (await handle(post({ kind: 'create', hash: H }), deps)).json()).toEqual({ ok: true, stored: false })
    expect(db.stored).toHaveLength(1)
  })
  test('the wrong kind is refused (422); an unknown hash is a 404', async () => {
    expect((await handle(post({ kind: 'claim', hash: H }), deps)).status).toBe(422)
    expect((await handle(post({ kind: 'create', hash: `0x${'ab'.repeat(32)}` }), deps)).status).toBe(404)
    expect(db.stored).toHaveLength(0)
  })
  test('GET is refused', async () => {
    expect((await handle(new Request('https://www.inphinity.trade/api/activity'), deps)).status).toBe(405)
  })
})
