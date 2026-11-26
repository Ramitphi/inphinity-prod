/// <reference types="bun" />
/**
 * The catch-up policy of the P&L indexer (server/sync.ts). Reproduces the staging bug of 26 Nov: a fresh database
 * needed four sync rounds (2, 22, 25 and 6 of 55 transactions), each request ran one, and a partial round stamped
 * `synced_at`, so the next waited a minute. The newest trades (Ramit's MAG7 and 3M buys) came last, so the page showed
 * "history incomplete" until enough page views had passed.
 *
 * With TEST_DATABASE_URL set (a throwaway Postgres), it also runs `maybeSync` end to end with a fake round.
 */
import { describe, expect, test } from 'bun:test'
import postgres from 'postgres'
import { catchUp, maybeSync, needsSync, type SyncResult } from './sync.js'
import { syncedTo } from './queries.js'

/** A fake feed of `total` transactions, read `perRound` at a time, as `sync` would. */
function fakeRounds(total: number, perRound: number, failAt?: number) {
  let done = 0, calls = 0
  const round = (): Promise<SyncResult> => {
    calls++
    if (failAt !== undefined && calls === failAt) return Promise.resolve({ fromBlock: 0, toBlock: 1, cursor: 0, newTxs: 0, pending: total - done, vaults: 5, error: 'rpc down' })
    const n = Math.min(perRound, total - done)
    done += n
    return Promise.resolve({ fromBlock: 0, toBlock: 1, cursor: 0, newTxs: n, pending: total - done, vaults: 5 })
  }
  return { round, get calls() { return calls }, get done() { return done } }
}

describe('needsSync', () => {
  const now = Date.parse('2026-11-26T12:00:00Z')
  const ago = (s: number) => new Date(now - s * 1000).toISOString()
  test('a database never synced syncs', () => expect(needsSync({}, now, 60_000)).toBe(true))
  test('behind after a partial round: syncs again at once, not a minute later', () => {
    expect(needsSync({ syncedAt: ago(1), pending: '31', error: '' }, now, 60_000)).toBe(true)
  })
  test('a database from before `pending` existed counts as behind', () => {
    expect(needsSync({ syncedAt: ago(1) }, now, 60_000)).toBe(true)
  })
  test('caught up: waits maxAgeMs', () => {
    expect(needsSync({ syncedAt: ago(30), pending: '0', error: '' }, now, 60_000)).toBe(false)
    expect(needsSync({ syncedAt: ago(61), pending: '0', error: '' }, now, 60_000)).toBe(true)
  })
  test('the last round failed: waits maxAgeMs, so requests do not each wait on a broken RPC', () => {
    expect(needsSync({ syncedAt: ago(30), pending: '12', error: 'rpc down' }, now, 60_000)).toBe(false)
  })
})

describe('catchUp', () => {
  test('one request fills a fresh database: 55 transactions in rounds of 22', async () => {
    const f = fakeRounds(55, 22)
    const r = await catchUp(f.round, Date.now() + 10_000)
    expect(r.pending).toBe(0)
    expect(f.done).toBe(55)
    expect(f.calls).toBe(3)
  })
  test('stops at the deadline with work left (the rest goes to the background or the next request)', async () => {
    const f = fakeRounds(55, 22)
    const r = await catchUp(f.round, Date.now() - 1)
    expect(f.calls).toBe(1)
    expect(r.pending).toBe(33)
  })
  test('stops on a failed round instead of spinning', async () => {
    const f = fakeRounds(55, 22, 2)
    const r = await catchUp(f.round, Date.now() + 10_000)
    expect(r.error).toBe('rpc down')
    expect(f.calls).toBe(2)
  })
})

const url = process.env.TEST_DATABASE_URL
describe.skipIf(!url)('maybeSync against Postgres (TEST_DATABASE_URL)', () => {
  test('fills a fresh database from one request, inline then in the background, and reports caughtUp', async () => {
    const sql = postgres(url!, { prepare: false, max: 1, onnotice: () => {} })
    await sql.unsafe('drop table if exists idx_moves, idx_txs, idx_pairs, idx_vaults, idx_state cascade')
    // migrate() memoises per process; create the state table this test needs directly.
    await sql`create table idx_state (key text primary key, value text not null)`
    await sql`create table if not exists idx_vaults (address text primary key, symbol text not null, name text not null, created_at timestamptz, synced_block bigint)`
    let left = 55
    const round = async (s: typeof sql): Promise<SyncResult> => {
      left -= Math.min(22, left)
      for (const [k, v] of [['synced_at', new Date().toISOString()], ['pending', String(left)], ['sync_error', '']])
        await s`insert into idx_state (key, value) values (${k}, ${v}) on conflict (key) do update set value = excluded.value`
      return { fromBlock: 0, toBlock: 1, cursor: 0, newTxs: 22, pending: left, vaults: 5 }
    }
    const background: Promise<unknown>[] = []
    // Inline budget used up by the first round: the rest must continue through waitUntil.
    const r = await maybeSync(sql as never, { inlineMs: 0, round: round as never, waitUntil: (p) => background.push(p) })
    expect(r?.pending).toBe(33)
    expect((await syncedTo(sql as never)).caughtUp).toBe(false)
    expect(background).toHaveLength(1)
    // A concurrent request while the background run holds the lease does not sync.
    expect(await maybeSync(sql as never, { round: round as never })).toBeNull()
    await background[0]
    expect(left).toBe(0)
    expect((await syncedTo(sql as never)).caughtUp).toBe(true)
    // Caught up and fresh: the next request does not sync.
    expect(await maybeSync(sql as never, { round: round as never })).toBeNull()
    await sql.end()
  })
})
