/**
 * Spend permissions in Postgres (`rec_permissions`): one row per signed permission, keyed account:salt:start
 * (src/lib/recurring-server.ts `keyOf`). Inserts and deletes are single statements, so a save can never be lost to a
 * concurrent save or to the scheduler's pruning (the Blob document this replaces rewrote everything each time).
 *
 * A row holds only what the wallet signed and is public anyway (GET /api/recurring serves it). Nothing here can move
 * money: the Spend Permission Manager checks the wallet's signature onchain, and the scheduler re-checks each row
 * before use (runRecurring). If this table were tampered with, buys could at most be skipped. Server-only.
 */
import type { PermissionStore, StoredPermission } from '../src/lib/recurring-server.js'
import { keyOf } from '../src/lib/recurring-server.js'
import type { Sql } from './db.js'

type Row = { permission: StoredPermission['permission']; signature: string; created_at: Date }
const toItem = (r: Row): StoredPermission => ({ permission: r.permission, signature: r.signature as StoredPermission['signature'], createdAt: r.created_at.toISOString() })

/** The permissions of one RecurringBuy deployment (`contract`): staging and production share the database. */
export function pgPermissionStore(sql: Sql, contract: string): PermissionStore {
  const c = contract.toLowerCase()
  return {
    listFor: async (account) => (await sql<Row[]>`
      select permission, signature, created_at from rec_permissions where contract = ${c} and account = ${account.toLowerCase()} order by created_at`).map(toItem),
    listAll: async (limit) => (await sql<Row[]>`
      select permission, signature, created_at from rec_permissions where contract = ${c} order by created_at limit ${limit}`).map(toItem),
    insert: async (item, maxPerAccount, maxTotal) => {
      const key = keyOf(item.permission)
      const account = item.permission.account.toLowerCase()
      // One wallet's saves are serialised by an advisory lock, so two at once can't both slip under the per-wallet cap.
      return sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext(${c + ':' + account}))`
        const [have] = await tx<{ n: number }[]>`select count(*)::int as n from rec_permissions where contract = ${c} and key = ${key}`
        if (have.n > 0) return 'ok' as const
        const [mine] = await tx<{ n: number }[]>`select count(*)::int as n from rec_permissions where contract = ${c} and account = ${account}`
        if (mine.n >= maxPerAccount) return 'account-full' as const
        const [all] = await tx<{ n: number }[]>`select count(*)::int as n from rec_permissions where contract = ${c}`
        if (all.n >= maxTotal) return 'full' as const
        await tx`insert into rec_permissions (contract, key, account, permission, signature, created_at)
          values (${c}, ${key}, ${account}, ${tx.json(item.permission)}, ${item.signature}, ${new Date(item.createdAt)})
          on conflict (contract, key) do nothing`
        return 'ok' as const
      })
    },
    remove: async (keys) => {
      if (keys.length) await sql`delete from rec_permissions where contract = ${c} and key = any(${keys})`
    },
  }
}
