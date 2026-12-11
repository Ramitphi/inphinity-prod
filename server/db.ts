/**
 * Postgres connection and schema. Vercel Postgres (Neon) sets POSTGRES_URL (pooled); DATABASE_URL also works, e.g. a
 * local database for `bun scripts/pnl-sync.ts`.
 *
 * Every row comes from the chain, keyed so that re-running the sync never duplicates anything:
 *   idx_vaults  the stock indexes (from Bankr's API) and how far the sync has read each one
 *   idx_pairs   Bankr's DEX-feed pair id → index vault (null for pairs of non-stock indexes)
 *   idx_txs     one row per indexed transaction, with block order and whether it carries Inphinity's Builder Code
 *   idx_moves   one wallet's net change in one index in one transaction, and its USD value
 *   idx_state   when the last sync ran, and its lease
 *   app_activity  creates, redeems and fee claims sent through Inphinity, each checked onchain before it is stored
 *                 (`activity.ts`, DECISIONS §44); the swap feed above doesn't list them
 *   (every rec_* table except rec_quarantine has a `contract` column: staging and production RecurringBuy share this
 *    database, and their plan ids, permissions and cursors must never mix)
 *   rec_buys, rec_attempts  recurring buys done, and failed tries per period (`recurring-log.ts`, DECISIONS §50)
 *   rec_registrations  plans registered through the app, the only ones the keeper runs (`recurring-registrations.ts`)
 *   rec_quarantine  smart wallets the keeper paused after a real buy failed that had passed its simulation
 */
import postgres from 'postgres'

export type Sql = postgres.Sql

let client: Sql | undefined

export function db(): Sql {
  const url = process.env.POSTGRES_URL ?? process.env.DATABASE_URL
  if (!url) throw new Error('POSTGRES_URL is not set (add Vercel Postgres to the project, or set DATABASE_URL locally).')
  // prepare: false because the pooled URL goes through a transaction pooler; max 1 because each function instance
  // handles one request at a time.
  client ??= postgres(url, { prepare: false, max: 1, idle_timeout: 20, onnotice: () => {} })
  return client
}

let migrated: Promise<unknown> | undefined

/**
 * Creates the tables once per instance. A failed run is forgotten, so the next request tries again instead of every
 * request on this instance failing until it restarts (business-logic audit, 11 Dec).
 */
export function migrate(sql: Sql) {
  migrated ??= sql.unsafe(`
    create table if not exists idx_vaults (
      address text primary key,
      symbol text not null,
      name text not null,
      created_at timestamptz,
      synced_block bigint
    );
    create table if not exists idx_pairs (
      pair_id text primary key,
      vault text
    );
    create table if not exists idx_txs (
      hash text primary key,
      block bigint not null,
      tx_index int not null,
      ts timestamptz not null,
      sender text not null,
      via_inphinity boolean not null,
      indexed_at timestamptz not null default now()
    );
    create table if not exists idx_moves (
      tx_hash text not null references idx_txs(hash) on delete cascade,
      vault text not null references idx_vaults(address),
      wallet text not null,
      shares_raw numeric(78, 0) not null,
      usdc_raw numeric(78, 0) not null,
      usd double precision not null,
      nav_per_share double precision,
      kind text not null check (kind in ('buy', 'sell', 'in', 'out')),
      estimated boolean not null,
      primary key (tx_hash, vault, wallet)
    );
    create index if not exists idx_moves_wallet on idx_moves (wallet);
    create index if not exists idx_moves_vault on idx_moves (vault);
    create table if not exists idx_state (
      key text primary key,
      value text not null
    );
    create table if not exists app_activity (
      tx_hash text primary key,
      kind text not null check (kind in ('create', 'redeem', 'claim')),
      vault text,
      wallet text not null,
      usd double precision not null,
      block bigint not null,
      ts timestamptz not null,
      recorded_at timestamptz not null default now()
    );
    create index if not exists app_activity_kind on app_activity (kind, ts);
    -- The rec_* tables gained a contract column before RecurringBuy was deployed. A table from before that is moved
    -- aside (renamed <name>_legacy), never dropped, and a new one is created below.
    do $$ declare t text; begin
      foreach t in array array['rec_buys', 'rec_attempts'] loop
        if exists (select 1 from information_schema.tables where table_schema = current_schema() and table_name = t)
          and not exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = t and column_name = 'contract')
          and not exists (select 1 from information_schema.tables where table_schema = current_schema() and table_name = t || '_legacy')
        then execute format('alter table %I rename to %I', t, t || '_legacy'); end if;
      end loop;
    end $$;
    create table if not exists rec_buys (
      contract text not null,
      tx_hash text not null,
      log_index int not null,
      plan_key text not null,
      account text not null,
      index_addr text not null,
      usdc_raw numeric(78, 0) not null,
      shares_raw numeric(78, 0) not null,
      block bigint not null,
      ts timestamptz not null,
      primary key (tx_hash, log_index)
    );
    create index if not exists rec_buys_account on rec_buys (contract, account, ts);
    create table if not exists rec_attempts (
      contract text not null,
      plan_key text not null,
      period_start bigint not null,
      account text not null,
      tries int not null,
      last_reason text not null,
      last_at timestamptz not null,
      primary key (contract, plan_key, period_start)
    );
    create index if not exists rec_attempts_account on rec_attempts (contract, account, period_start);
    -- Plans registered through the app, the only ones Inphinity's keeper runs (recurring-registrations.ts). No
    -- signatures: the keeper reads those from Coinbase. (rec_permissions and rec_plans, from v1, are no longer used.)
    create table if not exists rec_registrations (
      contract text not null,
      key text not null,
      kind text not null,
      account text not null,
      index_addr text not null,
      permission jsonb,
      created_at timestamptz not null,
      primary key (contract, key)
    );
    create index if not exists rec_registrations_account on rec_registrations (contract, account);
    create table if not exists rec_quarantine (
      account text primary key,
      strikes int not null,
      last_at timestamptz not null,
      paused_until timestamptz,
      reason text not null,
      tx_hash text not null
    );
  `).catch((e: unknown) => {
    migrated = undefined
    throw e
  })
  return migrated
}
