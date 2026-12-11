/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import postgres from 'postgres'
import type { Address } from 'viem'
import type { Registration } from '../src/lib/recurring-server'
import { migrate } from './db'
import { pgRegistrationStore, releaseRunLease, takeRunLease } from './recurring-registrations'

const url = process.env.TEST_DATABASE_URL
const RB = '0x00000000000000000000000000000000000c0de1' as Address
const OTHER = '0x00000000000000000000000000000000000c0de2' as Address
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const item = (account: Address, id: bigint): Registration =>
  ({ key: `plan:${id}`, account, index: MAG7, createdAt: new Date(1_800_000_000_000 + Number(id)).toISOString() })

describe.skipIf(!url)('registrations and the run lease against Postgres (TEST_DATABASE_URL)', () => {
  test('limits per wallet and in total, no lost saves under concurrency, per contract, deletes only what is closed', async () => {
    const sql = postgres(url!, { prepare: false, max: 4, onnotice: () => {} })
    await migrate(sql)
    await sql.unsafe('truncate rec_registrations')
    const store = pgRegistrationStore(sql, RB)
    const A = '0x00000000000000000000000000000000000000a1' as Address, B = '0x00000000000000000000000000000000000000b2' as Address
    // 8 saves from one wallet at once: exactly 5 land (the per-wallet cap holds under concurrency), none twice
    const r = await Promise.all(Array.from({ length: 8 }, (_, i) => store.insert(item(A, BigInt(i)), 5, 100)))
    expect(r.filter((x) => x === 'ok')).toHaveLength(5)
    expect(await store.listFor(A)).toHaveLength(5)
    expect(await store.insert(item(A, 0n), 5, 100)).toBe('ok') // the same permission again: still one row
    expect(await store.listFor(A)).toHaveLength(5)
    // the total cap
    expect(await store.insert(item(B, 100n), 5, 5)).toBe('full')
    expect(await store.insert(item(B, 70n), 5, 100)).toBe('ok')
    expect((await store.listFor(B))[0]).toMatchObject({ key: 'plan:70', account: B, index: MAG7 })
    // public plan ids only: no signature or permission column
    const cols = await sql<{ column_name: string }[]>`select column_name from information_schema.columns where table_name = 'rec_registrations'`
    expect(cols.map((c) => c.column_name)).not.toContain('signature')
    expect(cols.map((c) => c.column_name)).not.toContain('permission')
    // another deployment sees none of these
    expect(await pgRegistrationStore(sql, OTHER).listAll(100)).toHaveLength(0)
    const first = (await store.listFor(A))[0]
    await store.remove([first.key])
    expect(await store.listFor(A)).toHaveLength(4)
    expect(await store.listAll(100)).toHaveLength(5)
    await sql.end()
  })

  test('the run lease: one run at a time per contract, released only by its holder, never stuck on a bad value', async () => {
    const sql = postgres(url!, { prepare: false, max: 4, onnotice: () => {} })
    await migrate(sql)
    await sql`delete from idx_state where key like 'recurring_run_lease:%'`
    const T = 1_800_000_000
    const both = await Promise.all([takeRunLease(sql, RB, T, T + 150), takeRunLease(sql, RB, T, T + 150)])
    expect(both.filter((x) => x.ok)).toHaveLength(1) // two runs at once: only one goes ahead
    expect((await takeRunLease(sql, OTHER, T, T + 150)).ok).toBe(true) // another deployment has its own lease
    expect(await takeRunLease(sql, RB, T + 100, T + 250)).toEqual({ ok: false, heldUntil: T + 150 })
    // A crashed run's lease runs out; the late run A can't then free run B's lease (audit, 12 Dec).
    expect((await takeRunLease(sql, RB, T + 151, T + 301)).ok).toBe(true) // B
    await releaseRunLease(sql, RB, T + 150) // A, late
    expect((await takeRunLease(sql, RB, T + 160, T + 310)).ok).toBe(false) // B still holds it
    await releaseRunLease(sql, RB, T + 301) // B
    expect((await takeRunLease(sql, RB, T + 170, T + 320)).ok).toBe(true)
    // A value that isn't a number (a bad write) is taken over instead of stopping the keeper or failing the run.
    await sql`update idx_state set value = 'junk' where key = ${`recurring_run_lease:${RB.toLowerCase()}`}`
    expect((await takeRunLease(sql, RB, T + 180, T + 330)).ok).toBe(true)
    // A far-future value is reported so the cron can say it is stuck.
    await sql`update idx_state set value = '99999999999' where key = ${`recurring_run_lease:${RB.toLowerCase()}`}`
    expect(await takeRunLease(sql, RB, T + 200, T + 350)).toEqual({ ok: false, heldUntil: 99_999_999_999 })
    await sql.end()
  })

  test('recordAttempts writes a whole run in one statement and folds repeats of one plan and period', async () => {
    const sql = postgres(url!, { prepare: false, max: 1, onnotice: () => {} })
    await migrate(sql)
    await sql`delete from rec_attempts where contract = ${RB.toLowerCase()}`
    const { recordAttempts } = await import('./recurring-log')
    const A = '0x00000000000000000000000000000000000000a1' as Address
    const many = Array.from({ length: 5_000 }, (_, i) => ({ key: `plan:${i + 1}`, account: A, periodStart: 100, reason: 'not enough USDC in the wallet' }))
    const t0 = performance.now()
    await recordAttempts(sql, RB, [...many, { key: 'plan:1', account: A, periodStart: 100, reason: 'the buy failed onchain' }], 1_800_000_000)
    expect(performance.now() - t0).toBeLessThan(5_000)
    const rows = await sql<{ tries: number; last_reason: string }[]>`select tries, last_reason from rec_attempts where contract = ${RB.toLowerCase()} and plan_key = 'plan:1'`
    expect([...rows]).toEqual([{ tries: 2, last_reason: 'the buy failed onchain' }])
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rec_attempts where contract = ${RB.toLowerCase()}`
    expect(n).toBe(5_000)
    await recordAttempts(sql, RB, [many[1]], 1_800_000_900)
    const [r2] = await sql<{ tries: number }[]>`select tries from rec_attempts where contract = ${RB.toLowerCase()} and plan_key = 'plan:2'`
    expect(r2.tries).toBe(2)
    await sql.end()
  })

  test('migrate is retried after a failure instead of failing every later call', async () => {
    let calls = 0
    const broken = { unsafe: () => { calls++; return Promise.reject(new Error('db down')) } } as unknown as postgres.Sql
    // A fresh module instance so this test's failure doesn't touch the shared migrate above.
    const { migrate: m } = await import(`./db?fresh=${Date.now()}`) as typeof import('./db')
    const fail = () => m(broken).then(() => 'ok', (e: unknown) => String(e))
    expect(await fail()).toContain('db down')
    expect(await fail()).toContain('db down')
    expect(calls).toBe(2)
    const sql = postgres(url!, { prepare: false, max: 1, onnotice: () => {} })
    await m(sql) // and works once the database is back
    await sql.end()
  })
})
