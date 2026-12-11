/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import postgres from 'postgres'
import type { Address } from 'viem'
import { newPermission, permissionKey, permissionToJson } from '../src/lib/recurring'
import type { Registration } from '../src/lib/recurring-server'
import { migrate } from './db'
import { pgRegistrationStore, releaseRunLease, takeRunLease } from './recurring-registrations'

const url = process.env.TEST_DATABASE_URL
const RB = '0x00000000000000000000000000000000000c0de1' as Address
const OTHER = '0x00000000000000000000000000000000000c0de2' as Address
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const item = (account: Address, salt: bigint): Registration => {
  const p = newPermission({ account, spender: RB, index: MAG7, amount: 25_000_000n, frequency: 'weekly', maxCostBps: 300, now: 1_800_000_000, salt })
  return { key: permissionKey(p), kind: 'permission', account, index: MAG7, permission: permissionToJson(p), createdAt: new Date(1_800_000_000_000 + Number(salt)).toISOString() }
}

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
    expect(await store.insert(item(B, 1n), 5, 5)).toBe('full')
    // an approval plan row has no permission
    expect(await store.insert({ key: 'plan:7', kind: 'plan', account: B, index: MAG7, permission: null, createdAt: new Date().toISOString() }, 5, 100)).toBe('ok')
    const plan = (await store.listFor(B))[0]
    expect(plan).toMatchObject({ key: 'plan:7', kind: 'plan', permission: null })
    // no signature column at all
    const cols = await sql<{ column_name: string }[]>`select column_name from information_schema.columns where table_name = 'rec_registrations'`
    expect(cols.map((c) => c.column_name)).not.toContain('signature')
    // another deployment sees none of these
    expect(await pgRegistrationStore(sql, OTHER).listAll(100)).toHaveLength(0)
    const first = (await store.listFor(A))[0]
    await store.remove([first.key])
    expect(await store.listFor(A)).toHaveLength(4)
    expect(await store.listAll(100)).toHaveLength(5)
    await sql.end()
  })

  test('the run lease: one run at a time per contract, freed on release or when it runs out', async () => {
    const sql = postgres(url!, { prepare: false, max: 4, onnotice: () => {} })
    await migrate(sql)
    await sql`delete from idx_state where key like 'recurring_run_lease:%'`
    const T = 1_800_000_000
    const both = await Promise.all([takeRunLease(sql, RB, T, 150), takeRunLease(sql, RB, T, 150)])
    expect(both.filter(Boolean)).toHaveLength(1) // two runs at once: only one goes ahead
    expect(await takeRunLease(sql, OTHER, T, 150)).toBe(true) // another deployment has its own lease
    expect(await takeRunLease(sql, RB, T + 100, 150)).toBe(false)
    expect(await takeRunLease(sql, RB, T + 151, 150)).toBe(true) // a crashed run's lease runs out
    await releaseRunLease(sql, RB)
    expect(await takeRunLease(sql, RB, T + 152, 150)).toBe(true)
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
