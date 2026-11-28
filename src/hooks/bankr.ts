import { useEffect, useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useAccount, useBalance, useGasPrice, usePublicClient, useReadContract, useReadContracts } from 'wagmi'
import { BaseError, ContractFunctionRevertedError, erc20Abi, type Address } from 'viem'
import { appChain } from '../config'
import { BANKR, bankrApi, hookAbi, isBankrPool, lensAbi, vaultAbi, type IndexSummary } from '../lib/bankr'
import {
  KNOWN_STOCK_INDEXES, mergeIndexes, readCachedIndexes, readNavCache, resolveNav, writeCachedIndexes, writeNavCache,
  type KnownIndex,
} from '../lib/portfolio'
import { FEED_DECIMALS, MAG7, feedAbi, toWeightsBps } from '../lib/mag7'
import type { Basket } from '../lib/mandate'

const chainId = appChain.id
export const POLL = 30_000

/** Every live stock-only Bankr index on Base (every basket token is a tokenized stock), by Strength. */
export function useIndexes() {
  return useQuery({
    queryKey: ['bankr', 'indexes', 'stocks'],
    queryFn: async () => {
      const all = await bankrApi.listIndexes({ kind: 'stocks', sort: 'strength' })
      const list = all.filter((i: IndexSummary) => i.kind === 'stocks').sort((a, b) => b.strengthUsd - a.strengthUsd)
      // Remembered so the Portfolio can still find the user's indexes when Bankr's API is down.
      if (list.length) writeCachedIndexes(storage(), list)
      return list
    },
    refetchInterval: POLL,
  })
}

/**
 * Onchain check that `address` is a Bankr index vault (`hook.poolsOf` returns its Bankr USDC pool; it reverts for
 * anything else). `data` is true, false, or undefined while loading.
 */
export function useIsBankrVault(address: Address | undefined) {
  const r = useReadContract({
    chainId, address: BANKR.hook, abi: hookAbi, functionName: 'poolsOf', args: address ? [address] : undefined,
    query: { enabled: !!address, staleTime: Infinity, retry: 1 },
  })
  const reverted = r.error instanceof BaseError && !!r.error.walk((e) => e instanceof ContractFunctionRevertedError)
  const data = r.data ? isBankrPool(address!, r.data[0]) : reverted ? false : undefined
  return { data, isLoading: r.isLoading, error: reverted ? null : (r.error as Error | null) }
}

const storage = () => { try { return window.localStorage } catch { return undefined } }

/**
 * The indexes to read balances of: Bankr's live list, or when it fails, the last list this browser saw plus the
 * known ones in code (`fallback` is true then). Never empty because of an API failure.
 */
export function useIndexList() {
  const q = useIndexes()
  const fallback = !q.data && !!q.error
  const list: KnownIndex[] = useMemo(
    () => (q.data ? q.data : fallback ? mergeIndexes(readCachedIndexes(storage()), KNOWN_STOCK_INDEXES) : []),
    [q.data, fallback],
  )
  return { list, fallback, isLoading: q.isLoading, error: q.error }
}

/**
 * Live market-cap weights for the Magnificent 7: Chainlink feed price × shares outstanding (src/lib/mag7.ts),
 * as integer basis points summing to 10000.
 */
export function useMag7Weights() {
  const feeds = useReadContracts({
    contracts: MAG7.map((s) => ({ chainId, address: s.feed, abi: feedAbi, functionName: 'latestRoundData' }) as const),
    query: { refetchInterval: 60_000 },
  })
  const rounds = feeds.data?.map((r) => r.result)
  if (!rounds || rounds.some((r) => r === undefined)) return { rows: undefined, isLoading: feeds.isLoading, error: feeds.error }
  const rows = MAG7.map((s, i) => {
    const r = rounds[i]!
    const price = Number(r[1]) / 10 ** FEED_DECIMALS
    return { ...s, price, updatedAt: Number(r[3]), cap: price * s.shares }
  })
  const bps = toWeightsBps(rows.map((r) => r.cap))
  return { rows: rows.map((r, i) => ({ ...r, bps: bps[i] })), isLoading: false, error: null }
}

/**
 * Target baskets of every live stock-only index (one detail call each), for matching news to existing indexes.
 * `baskets` is undefined until all have loaded.
 */
export function useIndexBaskets() {
  const list = useIndexes()
  const details = useQueries({
    queries: (list.data ?? []).map((i) => ({
      queryKey: ['bankr', 'index', i.address.toLowerCase()],
      queryFn: () => bankrApi.getIndex(i.address),
      staleTime: 5 * 60_000,
    })),
  })
  const error = list.error ?? details.find((d) => d.error)?.error ?? null
  const ready = !!list.data && details.every((d) => d.data)
  const baskets: Basket[] | undefined = ready
    ? details.map((d) => {
      const x = d.data!
      return { address: x.address, symbol: x.symbol, name: x.name, weights: Object.fromEntries(x.components.map((c) => [c.symbol, c.targetBps])) }
    })
    : undefined
  return { baskets, error }
}

/** How many index cards load their basket weights; each costs one detail call against a per-IP rate limit. */
export const WEIGHTS_FOR = 12

/**
 * Target weights of each listed index, for drawing its basket (one detail call each, for the first `WEIGHTS_FOR`).
 * Unlike `useIndexBaskets` this fills in index by index: an entry appears once its own detail has loaded, so a
 * slow or failed call leaves only that card without weights. Shares the index page's cache.
 */
export function useIndexWeights(list: Pick<IndexSummary, 'address'>[] | undefined) {
  const first = (list ?? []).slice(0, WEIGHTS_FOR)
  const details = useQueries({
    queries: first.map((i) => ({
      queryKey: ['bankr', 'index', i.address.toLowerCase()],
      queryFn: () => bankrApi.getIndex(i.address),
      staleTime: 5 * 60_000,
    })),
  })
  const weights = new Map<string, { symbol: string; bps: number }[]>()
  first.forEach((i, n) => {
    const d = details[n]?.data
    if (d) weights.set(i.address.toLowerCase(), d.components.filter((c) => c.targetBps > 0).map((c) => ({ symbol: c.symbol, bps: c.targetBps })))
  })
  return weights
}

export type NavRange = 'hours' | 'days' | 'weeks'
export type NavPoint = { t: number; nav: number }
/** Base produces a block every 2 seconds, so a time in the past maps to a block without a lookup. */
const BLOCK_SECONDS = 2
const NAV_RANGES: Record<NavRange, { stepSeconds: number; points: number }> = {
  hours: { stepSeconds: 3600, points: 48 },
  days: { stepSeconds: 86_400, points: 60 },
  weeks: { stepSeconds: 604_800, points: 52 },
}

/**
 * NAV per token over time, read from the chain: Bankr's IndexLens `navUsdE18` asked at past blocks (Bankr's API has
 * no history). One point an hour for the last 48 hours, one a day for up to 60 days, or one a week for up to 52
 * weeks, never before the index was created. The calls go out as one JSON-RPC batch. A point is dropped when the lens could not price the whole basket
 * at that block (`complete` false) or the call fails, so the line never shows a made-up value.
 */
export function useNavHistory(address: Address, createdAt: string, range: NavRange) {
  const client = usePublicClient({ chainId })
  return useQuery({
    queryKey: ['nav-history', address.toLowerCase(), range],
    enabled: !!client,
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: async (): Promise<NavPoint[]> => {
      const { stepSeconds, points } = NAV_RANGES[range]
      const head = await client!.getBlockNumber()
      const now = Date.now()
      const ageSeconds = Math.max(0, (now - (Date.parse(createdAt) || now)) / 1000)
      const n = Math.min(points, Math.floor(ageSeconds / stepSeconds))
      const read = await Promise.all(Array.from({ length: n + 1 }, (_, i) => n - i).map(async (back): Promise<NavPoint | null> => {
        try {
          const r = await client!.readContract({
            address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [address],
            blockNumber: head - BigInt(Math.round((back * stepSeconds) / BLOCK_SECONDS)),
          })
          return r[3] && r[2] > 0n ? { t: now - back * stepSeconds * 1000, nav: Number(r[2]) / 1e18 } : null
        } catch { return null }
      }))
      return read.filter((x): x is NavPoint => x !== null)
    },
  })
}

/**
 * The 24-hour change in NAV per token for each index, worked out here from the chain: the lens's NAV now and at the
 * block 24 hours ago. (Bankr's `change24hPct` follows the index token's own USD pool, which can move differently
 * from the basket.) An index with no complete NAV at either block, such as one younger than a day, has no entry.
 */
export function useNavChange24h(addresses: Address[]) {
  const client = usePublicClient({ chainId })
  const key = addresses.map((a) => a.toLowerCase()).sort().join(',')
  return useQuery({
    queryKey: ['nav-24h', key],
    enabled: !!client && addresses.length > 0,
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: async (): Promise<Record<string, number>> => {
      const head = await client!.getBlockNumber()
      const past = head - BigInt(86_400 / BLOCK_SECONDS)
      const nav = async (vault: Address, blockNumber: bigint) => {
        try {
          const r = await client!.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [vault], blockNumber })
          return r[3] && r[2] > 0n ? Number(r[2]) / 1e18 : null
        } catch { return null }
      }
      const out: Record<string, number> = {}
      await Promise.all(addresses.map(async (a) => {
        const [now, then] = await Promise.all([nav(a, head), nav(a, past)])
        if (now !== null && then !== null) out[a.toLowerCase()] = ((now - then) / then) * 100
      }))
      return out
    },
  })
}

export function useIndex(address: string | undefined) {
  return useQuery({
    queryKey: ['bankr', 'index', address?.toLowerCase()],
    queryFn: () => bankrApi.getIndex(address!),
    enabled: !!address,
    refetchInterval: POLL,
  })
}

/** Tokens a new index can hold. Inphinity builds stock indexes, so it asks for `kind=stocks`. */
export function useStockComponents() {
  return useQuery({ queryKey: ['bankr', 'components', 'stocks'], queryFn: () => bankrApi.components('stocks'), staleTime: 5 * 60_000 })
}

export function useCreateConfig() {
  return useQuery({ queryKey: ['bankr', 'create-config'], queryFn: bankrApi.createConfig, staleTime: 5 * 60_000 })
}

export function useUsdcBalance() {
  const { address } = useAccount()
  return useReadContract({
    chainId, address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: POLL },
  })
}

/** The connected wallet's ETH on Base (network fees are paid in ETH). */
export function useEthBalance() {
  const { address } = useAccount()
  return useBalance({ chainId, address, query: { enabled: !!address, refetchInterval: POLL, select: (b) => b.value } })
}

/** Current Base gas price, for the "enough ETH for fees" check before the wallet opens. */
export const useBaseGasPrice = () => useGasPrice({ chainId, query: { refetchInterval: 60_000 } })

export function useShareBalance(index: Address | undefined) {
  const { address } = useAccount()
  return useReadContract({
    chainId, address: index, abi: vaultAbi, functionName: 'balanceOf', args: address ? [address] : undefined,
    query: { enabled: !!address && !!index, refetchInterval: POLL },
  })
}

/** The stable (USDC) pool key of an index, for quotes and swaps. */
export function useStablePool(index: Address | undefined) {
  return useReadContract({
    chainId, address: BANKR.hook, abi: hookAbi, functionName: 'poolsOf', args: index ? [index] : undefined,
    query: { enabled: !!index, staleTime: Infinity, select: (r) => r[0] },
  })
}

/** Whether buys of this index need a Bankr-signed pass (Inphinity can't provide one, so buys are disabled). */
export function usePassRequired(index: Address | undefined) {
  return useReadContract({
    chainId, address: BANKR.hook, abi: hookAbi, functionName: 'passRequired', args: index ? [index] : undefined,
    query: { enabled: !!index, staleTime: 5 * 60_000 },
  })
}

/** Balances under 0.000001 index token (dust a sell can leave behind) are not shown as positions. */
const DUST_SHARES = 10n ** 12n

/**
 * The connected wallet's balance of every index in `list`, valued at NAV per share (src/lib/portfolio.ts
 * `resolveNav`): the onchain lens when its NAV is complete, otherwise the last known NAV (Bankr's API, then this
 * browser's last good value), otherwise "updating". A non-zero holding is never valued at $0.
 */
export function usePositions(list: KnownIndex[]) {
  const { address } = useAccount()
  const bals = useReadContracts({
    contracts: address ? list.map((i) => ({ chainId, address: i.address, abi: vaultAbi, functionName: 'balanceOf', args: [address] }) as const) : [],
    query: { enabled: !!address && list.length > 0, refetchInterval: POLL },
  })
  const held = list.map((i, k) => ({ index: i, shares: bals.data?.[k]?.result ?? 0n })).filter((p) => p.shares >= DUST_SHARES)
  const navs = useReadContracts({
    contracts: held.map((p) => ({ chainId, address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [p.index.address] }) as const),
    query: { enabled: held.length > 0, refetchInterval: POLL },
  })
  // Bankr's API NAV, only for holdings whose onchain NAV is incomplete (stale prices). Shares the index page's cache.
  const details = useQueries({
    queries: held.map((p, k) => {
      const lens = navs.data?.[k]?.result
      return {
        queryKey: ['bankr', 'index', p.index.address.toLowerCase()],
        queryFn: () => bankrApi.getIndex(p.index.address),
        enabled: !!navs.data && !(lens && lens[3] && lens[2] > 0n),
        staleTime: 60_000,
        retry: 1,
      }
    }),
  })
  const cache = readNavCache(storage())
  const positions = held.map((p, k) => {
    const nav = resolveNav({ lens: navs.data?.[k]?.result, api: details[k]?.data, cached: cache[p.index.address.toLowerCase()] })
    return { ...p, nav, navPerShare: nav.navPerShare, valueUsd: nav.navPerShare === undefined ? undefined : (Number(p.shares) / 1e18) * nav.navPerShare }
  })
  // Remember live NAVs, so a later stale period can show a last-known value even without the API.
  const live = positions.filter((p) => p.nav.status === 'live').map((p) => `${p.index.address}:${p.navPerShare}`).join(',')
  useEffect(() => {
    if (!live) return
    const next = { ...readNavCache(storage()) }
    for (const pair of live.split(',')) {
      const [a, v] = pair.split(':')
      next[a.toLowerCase()] = { usd: Number(v), at: Date.now() }
    }
    writeNavCache(storage(), next)
  }, [live])
  const navsPending = navs.isLoading || details.some((d) => d.isLoading)
  return { positions, isLoading: bals.isLoading, navsPending, balancesError: bals.error, connected: !!address }
}
