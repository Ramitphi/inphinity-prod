/**
 * Plans registered through the app (`rec_registrations`): the only plans Inphinity's keeper runs (DECISIONS §50, v2).
 * One row per approval plan (`plan:<id>`): its id, owner and index, all public onchain anyway.
 *
 * If someone got into this table they could add or remove rows: start or stop the keeper's service for a plan whose
 * owner set it up (the contract and Coinbase's manager still check every buy against what the owner signed), never
 * move money. Also here: the keeper run's lease, so two runs (production and staging, or a retry) never overlap.
 * Server-only.
 */
import type { Registration, RegistrationStore } from '../src/lib/recurring-server.js'
import type { Sql } from './db.js'

type Row = { key: string; account: string; index_addr: string; created_at: Date }
const toItem = (r: Row): Registration => ({ key: r.key, account: r.account, index: r.index_addr, createdAt: r.created_at.toISOString() })

/** The registrations of one RecurringBuy deployment (`contract`): staging and production share the database. */
export function pgRegistrationStore(sql: Sql, contract: string): RegistrationStore {
  const c = contract.toLowerCase()
  return {
    listFor: async (account) => (await sql<Row[]>`
      select key, account, index_addr, created_at from rec_registrations
      where contract = ${c} and account = ${account.toLowerCase()} order by created_at`).map(toItem),
    listAll: async (limit) => (await sql<Row[]>`
      select key, account, index_addr, created_at from rec_registrations
      where contract = ${c} order by created_at limit ${limit}`).map(toItem),
    insert: async (item, maxPerAccount, maxTotal) => {
      const account = item.account.toLowerCase()
      // One wallet's saves are serialised by an advisory lock, so two at once can't both slip under the per-wallet cap.
      return sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext(${c + ':' + account}))`
        const [have] = await tx<{ n: number }[]>`select count(*)::int as n from rec_registrations where contract = ${c} and key = ${item.key}`
        if (have.n > 0) return 'ok' as const
        const [mine] = await tx<{ n: number }[]>`select count(*)::int as n from rec_registrations where contract = ${c} and account = ${account}`
        if (mine.n >= maxPerAccount) return 'account-full' as const
        const [all] = await tx<{ n: number }[]>`select count(*)::int as n from rec_registrations where contract = ${c}`
        if (all.n >= maxTotal) return 'full' as const
        await tx`insert into rec_registrations (contract, key, kind, account, index_addr, created_at)
          values (${c}, ${item.key}, 'plan', ${account}, ${item.index.toLowerCase()}, ${new Date(item.createdAt)})
          on conflict (contract, key) do nothing`
        return 'ok' as const
      })
    },
    remove: async (keys) => {
      if (keys.length) await sql`delete from rec_registrations where contract = ${c} and key = any(${keys})`
    },
  }
}

const LEASE = (c: string) => `recurring_run_lease:${c.toLowerCase()}`

/**
 * Takes the keeper's run lease for `contract` until `until`, if no other run holds it. One atomic statement (works
 * through the transaction pooler, unlike a session advisory lock). Returns whether this run may go ahead, and the
 * expiry currently stored (to spot a lease stuck in the far future).
 */
export async function takeRunLease(sql: Sql, contract: string, now: number, until: number): Promise<{ ok: boolean; heldUntil: number }> {
  const rows = await sql<{ key: string }[]>`
    insert into idx_state (key, value) values (${LEASE(contract)}, ${String(until)})
    on conflict (key) do update set value = excluded.value
      where idx_state.value !~ '^[0-9]+$' or idx_state.value::bigint <= ${now}
    returning key`
  if (rows.length) return { ok: true, heldUntil: until }
  const [row] = await sql<{ value: string }[]>`select value from idx_state where key = ${LEASE(contract)}`
  return { ok: false, heldUntil: Number(row?.value) || 0 }
}

/** Frees the lease only if this run still holds it (`until` is what it took), never a later run's (audit, 12 Dec). */
export async function releaseRunLease(sql: Sql, contract: string, until: number) {
  await sql`update idx_state set value = '0' where key = ${LEASE(contract)} and value = ${String(until)}`
}
