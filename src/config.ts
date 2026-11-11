/**
 * wagmi configuration. Inphinity runs on Base mainnet: Bankr index tokens live there (and on Robinhood Chain), not on
 * Base Sepolia. VITE_RPC_URL overrides the public Base RPC (recommended for production: the public one rate-limits).
 */
import { http, createConfig } from 'wagmi'
import { base } from 'viem/chains'
import { injected } from 'wagmi/connectors'

export const appChain = base

export const config = createConfig({
  chains: [base],
  connectors: [injected()],
  transports: { [base.id]: http(import.meta.env.VITE_RPC_URL || undefined, { batch: true }) },
})
