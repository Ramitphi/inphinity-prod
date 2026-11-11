/**
 * wagmi configuration. The app runs on one chain, `appChain` (Base Sepolia by default).
 * Set VITE_CHAIN=base to point the app at Base mainnet once contracts are deployed there.
 */
import { http, createConfig } from 'wagmi'
import { base, baseSepolia } from 'viem/chains'
import { injected } from 'wagmi/connectors'

export const appChain = import.meta.env.VITE_CHAIN === 'base' ? base : baseSepolia

/** VITE_RPC_URL overrides the public RPC for appChain only. */
const rpc = (chainId: number) => http((chainId === appChain.id && import.meta.env.VITE_RPC_URL) || undefined, { batch: true })

export const config = createConfig({
  chains: [appChain],
  connectors: [injected()],
  transports: { [base.id]: rpc(base.id), [baseSepolia.id]: rpc(baseSepolia.id) },
})
