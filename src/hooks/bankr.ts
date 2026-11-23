import { useQueries, useQuery } from '@tanstack/react-query'
import { useAccount, useBalance, useGasPrice, useReadContract, useReadContracts } from 'wagmi'
import { erc20Abi, type Address } from 'viem'
import { appChain } from '../config'
import { BANKR, bankrApi, hookAbi, lensAbi, vaultAbi, type IndexSummary } from '../lib/bankr'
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
      return all.filter((i: IndexSummary) => i.kind === 'stocks').sort((a, b) => b.strengthUsd - a.strengthUsd)
    },
    refetchInterval: POLL,
  })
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

/** The connected wallet's balance of every index, plus onchain NAV per share for the ones it holds. */
export function usePositions(indexes: IndexSummary[] | undefined) {
  const { address } = useAccount()
  const list = indexes ?? []
  const bals = useReadContracts({
    contracts: address ? list.map((i) => ({ chainId, address: i.address, abi: vaultAbi, functionName: 'balanceOf', args: [address] }) as const) : [],
    query: { enabled: !!address && list.length > 0, refetchInterval: POLL },
  })
  const held = list.map((i, k) => ({ index: i, shares: bals.data?.[k]?.result ?? 0n })).filter((p) => p.shares >= DUST_SHARES)
  const navs = useReadContracts({
    contracts: held.map((p) => ({ chainId, address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [p.index.address] }) as const),
    query: { enabled: held.length > 0, refetchInterval: POLL },
  })
  const positions = held.map((p, k) => {
    const nav = navs.data?.[k]?.result
    const navPerShare = nav ? Number(nav[2]) / 1e18 : undefined
    return { ...p, navPerShare, valueUsd: navPerShare === undefined ? undefined : (Number(p.shares) / 1e18) * navPerShare }
  })
  return { positions, isLoading: bals.isLoading || navs.isLoading, connected: !!address }
}
