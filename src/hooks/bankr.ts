import { useQuery } from '@tanstack/react-query'
import { useAccount, useReadContract, useReadContracts } from 'wagmi'
import { erc20Abi, type Address } from 'viem'
import { appChain } from '../config'
import { BANKR, bankrApi, hookAbi, lensAbi, vaultAbi, type IndexSummary } from '../lib/bankr'

const chainId = appChain.id
export const POLL = 30_000

/** Every live Bankr index on Base, stock-bearing ones first, then by Strength. */
export function useIndexes() {
  return useQuery({
    queryKey: ['bankr', 'indexes'],
    queryFn: async () => {
      const all = await bankrApi.listIndexes({ sort: 'strength' })
      const rank = (i: IndexSummary) => (i.kind === 'stocks' ? 0 : i.kind === 'mixed' ? 1 : 2)
      return all.sort((a, b) => rank(a) - rank(b) || b.strengthUsd - a.strengthUsd)
    },
    refetchInterval: POLL,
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

/** The connected wallet's balance of every index, plus onchain NAV per share for the ones it holds. */
export function usePositions(indexes: IndexSummary[] | undefined) {
  const { address } = useAccount()
  const list = indexes ?? []
  const bals = useReadContracts({
    contracts: address ? list.map((i) => ({ chainId, address: i.address, abi: vaultAbi, functionName: 'balanceOf', args: [address] }) as const) : [],
    query: { enabled: !!address && list.length > 0, refetchInterval: POLL },
  })
  const held = list.map((i, k) => ({ index: i, shares: bals.data?.[k]?.result ?? 0n })).filter((p) => p.shares > 0n)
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
