/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import postgres from 'postgres'
import type { Address } from 'viem'
import { newPermission, permissionToJson } from '../src/lib/recurring'
import type { StoredPermission } from '../src/lib/recurring-server'
import { migrate } from './db'
import { pgPermissionStore } from './recurring-permissions'
import { planCandidates, savePlanScan } from './recurring-plans'

const url = process.env.TEST_DATABASE_URL
const RB = '0x00000000000000000000000000000000000c0de1' as Address
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const item = (account: Address, salt: bigint): StoredPermission => ({
  permission: permissionToJson(newPermission({ account, spender: RB, index: MAG7, amount: 25_000_000n, frequency: 'weekly', maxCostBps: 300, now: 1_800_000_000, salt })),
  signature: '0x1234', createdAt: new Date(1_800_000_000_000 + Number(salt)).toISOString(),
})

describe.skipIf(!url)('permissions and plan list against Postgres (TEST_DATABASE_URL)', () => {
  test('permissions: limits per wallet and in total, no lost saves under concurrency, deletes only what is pruned', async () => {
    const sql = postgres(url!, { prepare: false, max: 4, onnotice: () => {} })
    await migrate(sql)
    await sql.unsafe('truncate rec_permissions')
    const store = pgPermissionStore(sql, RB)
    const A = '0x00000000000000000000000000000000000000a1' as Address, B = '0x00000000000000000000000000000000000000b2' as Address
    // 8 saves from one wallet at once: exactly 5 land (the per-wallet cap holds under concurrency), none twice
    const r = await Promise.all(Array.from({ length: 8 }, (_, i) => store.insert(item(A, BigInt(i)), 5, 100)))
    expect(r.filter((x) => x === 'ok')).toHaveLength(5)
    expect(await store.listFor(A)).toHaveLength(5)
    expect(await store.insert(item(A, 0n), 5, 100)).toBe('ok') // the same permission again: still one row
    // another wallet saving at the same moment as a prune is not affected by it
    await Promise.all([store.insert(item(B, 1n), 5, 100), store.remove([`${A.toLowerCase()}:0:1800000000`])])
    expect(await store.listFor(B)).toHaveLength(1)
    expect(await store.listFor(A)).toHaveLength(4)
    expect(await store.insert(item(B, 2n), 5, 5)).toBe('full') // 5 rows in total already
    const [first] = await store.listAll(1)
    expect(first.permission.salt).toBe('1') // oldest first
    // staging and production share the database: another deployment's store sees none of these and can't remove them
    const other = pgPermissionStore(sql, '0x00000000000000000000000000000000000c0de2')
    expect(await other.listAll(100)).toEqual([])
    await other.remove([`${B.toLowerCase()}:1:1800000000`])
    expect(await store.listFor(B)).toHaveLength(1)
    await sql.end()
  })
  test('plan list: new ids, active ones, and a sweep that finds a plan missing from the table again', async () => {
    const sql = postgres(url!, { prepare: false, max: 1, onnotice: () => {} })
    await migrate(sql)
    await sql.unsafe("truncate rec_plans; delete from idx_state where key like 'recurring_plan_%'")
    const NOW = 1_800_000_000
    let c = await planCandidates(sql, RB, 5, NOW)
    expect(c.ids).toEqual([1n, 2n, 3n, 4n, 5n])
    // plans 2 and 4 are cancelled or ended
    await savePlanScan(sql, RB, c, c.ids.map((id) => ({ id, active: id !== 2n && id !== 4n })))
    c = await planCandidates(sql, RB, 7, NOW)
    expect(c.fresh).toEqual([6n, 7n])
    expect([...c.ids.slice(0, 3)].sort()).toEqual([1n, 3n, 5n]) // active first (rotated by run); 2 and 4 only come back through the sweep
    await savePlanScan(sql, RB, c, c.ids.map((id) => ({ id, active: id !== 2n && id !== 4n })))
    // someone deletes active plan 5 from the table: the sweep reads it from the chain again and restores it
    await sql`delete from rec_plans where id = 5`
    c = await planCandidates(sql, RB, 7, NOW)
    expect(c.ids).toContain(5n)
    await savePlanScan(sql, RB, c, c.ids.map((id) => ({ id, active: id !== 2n && id !== 4n })))
    const [row] = await sql<{ active: boolean }[]>`select active from rec_plans where contract = ${RB.toLowerCase()} and id = 5`
    expect(row.active).toBe(true)
    // another deployment's plan list starts from scratch
    expect((await planCandidates(sql, '0x00000000000000000000000000000000000c0de2', 2, NOW)).ids).toEqual([1n, 2n])
    await sql.end()
  })
})
