/**
 * Which approval plans the scheduler reads each run (`rec_plans`), so it never walks every plan ever created: the
 * active ones, the ids created since the last run, and a rotating slice of all older ids. The slice re-checks the
 * whole range over time, so a plan missing from the table (lost, or removed by someone who got into the database) is
 * found again from the chain. Cancelled and ended plans are dropped: they can never buy again. Server-only.
 */
import type { Sql } from './db.js'

// Per RecurringBuy deployment (staging and production share the database).
const CURSOR = (c: string) => `recurring_plan_cursor:${c.toLowerCase()}` // highest plan id read so far
const SWEEP = (c: string) => `recurring_plan_sweep:${c.toLowerCase()}` // where the rotating re-check of older ids continues
export const NEW_PER_RUN = 2_000
export const SWEEP_PER_RUN = 1_000

async function state(sql: Sql, key: string): Promise<number> {
  const [row] = await sql<{ value: string }[]>`select value from idx_state where key = ${key}`
  return row ? Number(row.value) || 0 : 0
}
const setState = (sql: Sql, key: string, value: number) =>
  sql`insert into idx_state (key, value) values (${key}, ${String(value)}) on conflict (key) do update set value = excluded.value`

export type Candidates = { ids: bigint[]; fresh: bigint[]; sweep: bigint[] }

/** This run's plan ids, given `planCount`: active ones first (rotated by run), then new ids, then the sweep slice. */
export async function planCandidates(sql: Sql, contract: string, count: number, now: number): Promise<Candidates> {
  const cursor = Math.min(await state(sql, CURSOR(contract)), count)
  const active = (await sql<{ id: string }[]>`select id::text from rec_plans where contract = ${contract.toLowerCase()} and active order by id`).map((r) => BigInt(r.id))
  const fresh = Array.from({ length: Math.min(NEW_PER_RUN, count - cursor) }, (_, i) => BigInt(cursor + 1 + i))
  const from = await state(sql, SWEEP(contract))
  const sweep = cursor === 0 ? [] : Array.from({ length: Math.min(SWEEP_PER_RUN, cursor) }, (_, i) => BigInt(((from + i) % cursor) + 1))
  const offset = active.length ? (Math.floor(now / 900) * 1_000) % active.length : 0
  const seen = new Set<bigint>()
  const ids = [...active.slice(offset), ...active.slice(0, offset), ...fresh, ...sweep].filter((id) => !seen.has(id) && !!seen.add(id))
  return { ids, fresh, sweep }
}

/** Stores what the run found, and moves the cursors over the ids it actually read. */
export async function savePlanScan(sql: Sql, contract: string, c: Candidates, states: { id: bigint; active: boolean }[]) {
  const read = new Set(states.map((s) => s.id))
  const k = contract.toLowerCase()
  for (const s of states) {
    await sql`insert into rec_plans (contract, id, active) values (${k}, ${s.id.toString()}, ${s.active})
      on conflict (contract, id) do update set active = excluded.active`
  }
  // New ids: advance over the leading run of ids that were read (an id with no plan yet can't occur below planCount).
  let cursor = Number(c.fresh[0] ?? 1n) - 1
  for (const id of c.fresh) { if (!read.has(id)) break; cursor = Number(id) }
  if (c.fresh.length) await setState(sql, CURSOR(contract), cursor)
  if (c.sweep.length && c.sweep.every((id) => read.has(id))) await setState(sql, SWEEP(contract), Number(c.sweep[c.sweep.length - 1]))
}
