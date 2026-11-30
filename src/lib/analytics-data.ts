/**
 * The public analytics answer (api/analytics.ts → src/pages/Analytics.tsx, DECISIONS §44): counts and sums only,
 * never a wallet address. Shared by the server and the page; pure, so `bun test src/lib` covers it.
 */
export type Scope = { trades: number; wallets: number; volumeUsd: number }
export type Day = { day: string; inphinityTrades: number; inphinityVolumeUsd: number; allTrades: number; allVolumeUsd: number }
export type IndexRow = { symbol: string; vault: string; trades: number; wallets: number; volumeUsd: number; inphinityVolumeUsd: number }
export type ActivityTotals = { count: number; usd: number }
export type CreatedIndex = { vault: string; symbol: string | null; name: string | null; at: string }

export type Analytics = {
  /** Buys and sells that carry Inphinity's Builder Code; `wallets` also counts wallets that only created, redeemed or claimed. */
  inphinity: Scope
  /** Every buy and sell on every Bankr stock index, through any app. */
  all: Scope
  creates: ActivityTotals
  redeems: ActivityTotals
  claims: ActivityTotals
  created: CreatedIndex[]
  /** The last 30 UTC days, oldest first, every day present (zeros on quiet days). */
  daily: Day[]
  perIndex: IndexRow[]
  syncedAt: string | null
  generatedAt: string
}

/** `rows` keyed by UTC date (YYYY-MM-DD) → the last `days` days ending `today`, oldest first, zero-filled. */
export function fillDays(rows: Day[], days: number, today: Date): Day[] {
  const by = new Map(rows.map((r) => [r.day, r]))
  const out: Day[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i)).toISOString().slice(0, 10)
    out.push(by.get(d) ?? { day: d, inphinityTrades: 0, inphinityVolumeUsd: 0, allTrades: 0, allVolumeUsd: 0 })
  }
  return out
}

/** Inphinity's share of all stock-index volume, in percent; null when there is no volume at all. */
export const sharePct = (inphinity: number, all: number) => (all > 0 ? (inphinity / all) * 100 : null)
