import { useQuery } from '@tanstack/react-query'
import type { Address } from 'viem'

/** One position from /api/pnl (server/queries.ts). Cost basis and realised P&L by average cost, from onchain moves. */
export type PnlPosition = {
  vault: string; symbol: string; name: string
  sharesRaw: string; costUsd: number; realisedUsd: number; paidUsd: number; receivedUsd: number
  moves: number; estimated: boolean; incomplete: boolean; firstAt: string; lastAt: string
}
export type PnlResponse = { wallet: string; positions: PnlPosition[]; syncedBlock: number | null; syncedAt: string | null; caughtUp?: boolean }

/**
 * The wallet's cost basis and realised P&L from the indexer. Undefined data (not an error state in the UI) when the
 * API isn't there, e.g. in `bun run dev`, where /api isn't served, or no database is connected.
 */
export function usePnl(wallet: Address | undefined) {
  return useQuery({
    queryKey: ['pnl', wallet?.toLowerCase()],
    enabled: !!wallet,
    // Every 10 s while the indexer is catching up (a fresh database), else every minute.
    refetchInterval: (q) => (q.state.data && q.state.data.caughtUp === false ? 10_000 : 60_000),
    retry: 1,
    queryFn: async (): Promise<PnlResponse | null> => {
      const res = await fetch(`/api/pnl?wallet=${wallet}`)
      if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return null
      return res.json() as Promise<PnlResponse>
    },
  })
}
