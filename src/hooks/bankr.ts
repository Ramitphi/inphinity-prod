import { useEffect, useMemo } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { readNavChange24h, readNavHistory, type NavChange, type NavHistory, type NavPoint, type NavRange, type NavReads } from '../lib/nav'
import { useAccount, useBalance, useGasPrice, usePublicClient, useReadContract, useReadContracts } from 'wagmi'
import { BaseError, ContractFunctionRevertedError, erc20Abi, isAddress, type Address } from 'viem'
import { appChain } from '../config'
import { BANKR, BankrApiError, bankrApi, hookAbi, isBankrPool, lensAbi, vaultAbi, type IndexDetail, type IndexSummary } from '../lib/bankr'
import {
  KNOWN_STOCK_INDEXES, mergeIndexes, readCachedIndexes, readNavCache, resolveNav, writeCachedIndexes, writeNavCache,
  type KnownIndex,
} from '../lib/portfolio'
import { FEED_DECIMALS, MAG7, feedAbi, toWeightsBps } from '../lib/mag7'
import type { Basket } from '../lib/mandate'

const chainId = appChain.id
export const POLL = 30_000

/**
 * Bankr's answer through our CDN-cached route (api/indexes.ts, api/index-detail.ts; DECISIONS §42), so a visitor gets
 * it from Vercel's nearest edge, or straight from Bankr when the route can't answer (local dev serves index.html,
 * an outage). A 404 from the route is Bankr's own 404 and is thrown as one, so "not listed" still shows.
 */
async function viaEdge<T>(path: string, ok: (b: unknown) => b is T, direct: () => Promise<T>): Promise<T> {
  let res: Response
  try { res = await fetch(path, { headers: { accept: 'application/json' } }) } catch { return direct() }
  if (res.status === 404) {
    const j = (await res.json().catch(() => null)) as { error?: string } | null
    throw new BankrApiError(`Bankr API 404: ${j?.error ?? 'Not found'}`, 404, j)
  }
  const body: unknown = res.ok ? await res.json().catch(() => undefined) : undefined
  return ok(body) ? body : direct()
}

/** One index's detail from Bankr, through the cached route. Every `['bankr', 'index', address]` query uses this. */
const indexDetail = (address: string) =>
  viaEdge(`/api/index-detail?address=${address.toLowerCase()}`, isIndexDetail, () => bankrApi.getIndex(address))

/** Retry a failed Bankr read up to 3 times, except a 404: the index isn't listed, and asking again won't change that. */
const retryUnless404 = (n: number, e: Error) => !(e instanceof BankrApiError && e.status === 404) && n < 3

const isIndexList = (b: unknown): b is { items: IndexSummary[] } => !!b && Array.isArray((b as { items?: unknown }).items)
const isIndexDetail = (b: unknown): b is IndexDetail =>
  !!b && typeof (b as IndexDetail).address === 'string' && typeof (b as IndexDetail).symbol === 'string' && Array.isArray((b as IndexDetail).components)

/** Every live stock-only Bankr index on Base (every basket token is a tokenized stock), by Strength. */
export function useIndexes() {
  return useQuery({
    queryKey: ['bankr', 'indexes', 'stocks'],
    queryFn: async () => {
      const all = (await viaEdge('/api/indexes', isIndexList, async () => ({ items: await bankrApi.listIndexes({ kind: 'stocks', sort: 'strength' }) }))).items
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
      queryFn: () => indexDetail(i.address),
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
      queryFn: () => indexDetail(i.address),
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

export type { NavRange, NavPoint } from '../lib/nav'

/** GET a same-origin JSON route; throws on a non-200 or a body that is not the expected shape (a dev server's HTML). */
async function getJson<T>(path: string, ok: (body: unknown) => body is T): Promise<T> {
  const res = await fetch(path, { headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(`${path}: ${res.status}`)
  const body: unknown = await res.json()
  if (!ok(body)) throw new Error(`${path}: unexpected answer`)
  return body
}

const NAV_STALE = 10 * 60_000
const NAV_GC = 30 * 60_000
const navHistoryKey = (address: string, range: NavRange) => ['nav-history', address.toLowerCase(), range] as const
const navChangeKey = (list: string[]) => ['nav-24h', list.join(',')] as const
const isNavHistory = (b: unknown): b is NavHistory => !!b && Array.isArray((b as NavHistory).points)
const isNavChange = (b: unknown): b is NavChange => !!b && typeof (b as NavChange).change === 'object' && (b as NavChange).change !== null

/**
 * Starts the index page's chart (hourly) and 24h change as soon as the page opens, alongside Bankr's index details,
 * instead of after them (DECISIONS §42). Only the cached routes are asked: an address that isn't an index costs no
 * chain reads here. The chart's and the 24h change's own queries share these keys, so they find the answers waiting
 * (or still on their way); if a route failed, their own query runs as before, with the browser's chain fallback.
 */
export function usePrefetchIndexPage(address: string) {
  const qc = useQueryClient()
  useEffect(() => {
    if (!isAddress(address)) return
    const a = address.toLowerCase()
    void qc.prefetchQuery({
      queryKey: navHistoryKey(a, 'hours'), staleTime: NAV_STALE, gcTime: NAV_GC,
      queryFn: async () => (await getJson(`/api/nav-history?${new URLSearchParams({ address: a, range: 'hours' })}`, isNavHistory)).points,
    })
    void qc.prefetchQuery({
      queryKey: navChangeKey([a]), staleTime: NAV_STALE, gcTime: NAV_GC,
      queryFn: async () => (await getJson(`/api/nav-change?addresses=${a}`, isNavChange)).change,
    })
  }, [qc, address])
}

/** Chain reads through the browser's own client, for when the cached routes can't answer. */
function useNavReads(): NavReads | null {
  const client = usePublicClient({ chainId })
  return useMemo(() => client ? {
    head: () => client.getBlockNumber(),
    navUsdE18: (vault: Address, blockNumber: bigint) => client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [vault], blockNumber }),
  } : null, [client])
}

/**
 * The points of an index's price chart (NAV per token; src/lib/nav.ts). Asked from /api/nav-history, which the CDN
 * keeps for everyone, so opening the page does not read the chain per visitor. If that route can't answer (local
 * dev, an outage), the browser reads the chain itself. Kept in memory for 30 minutes, so switching resolution and
 * coming back, or returning to the page, shows the chart at once.
 */
export function useNavHistory(address: Address, createdAt: string, range: NavRange) {
  const reads = useNavReads()
  return useQuery({
    queryKey: navHistoryKey(address, range),
    staleTime: NAV_STALE,
    gcTime: NAV_GC,
    retry: 1,
    queryFn: async (): Promise<NavPoint[]> => {
      const createdMs = Date.parse(createdAt) || undefined
      try {
        const q = new URLSearchParams({ address: address.toLowerCase(), range })
        const body = await getJson(`/api/nav-history?${q}`, isNavHistory)
        return body.points
      } catch (e) {
        if (!reads) throw e
        return readNavHistory(reads, address, range, createdMs)
      }
    },
  })
}

/**
 * The 24-hour change in NAV per token for each index, keyed by lowercase address. (Bankr's `change24hPct` follows
 * the index token's own USD pool, which can move differently from the basket.) Asked from /api/nav-change, cached
 * for everyone; the browser reads the chain itself only if that route can't answer. An index with under a day of
 * complete NAV has no entry.
 */
export function useNavChange24h(addresses: Address[]) {
  const reads = useNavReads()
  const list = [...new Set(addresses.map((a) => a.toLowerCase() as Address))].sort()
  return useQuery({
    queryKey: navChangeKey(list),
    enabled: list.length > 0,
    staleTime: NAV_STALE,
    gcTime: NAV_GC,
    retry: 1,
    queryFn: async (): Promise<Record<string, number>> => {
      try {
        const body = await getJson(`/api/nav-change?addresses=${list.join(',')}`, isNavChange)
        return body.change
      } catch (e) {
        if (!reads) throw e
        return readNavChange24h(reads, list)
      }
    },
  })
}

export function useIndex(address: string | undefined) {
  return useQuery({
    queryKey: ['bankr', 'index', address?.toLowerCase()],
    queryFn: () => indexDetail(address!),
    enabled: !!address,
    retry: retryUnless404,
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
        queryFn: () => indexDetail(p.index.address),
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
