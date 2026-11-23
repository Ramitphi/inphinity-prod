/**
 * wagmi configuration. Inphinity runs on Base mainnet: Bankr index tokens live there (and on Robinhood Chain), not on
 * Base Sepolia. Reads go to /api/rpc, which forwards them to the private RPC in the server-side `RPC_URL` Secret
 * (DECISIONS §14); if that fails (or under `bun run dev`, which has no API) they go to the public Base RPC. There is
 * deliberately no VITE_ RPC setting: Vite would put the URL, and any key in it, in the browser bundle.
 */
import { fallback, http, createConfig } from 'wagmi'
import { base } from 'viem/chains'
import { injected } from 'wagmi/connectors'
import { RPC_MAX_BATCH, RPC_READ_METHODS } from './lib/rpc-methods'

export const appChain = base

export const config = createConfig({
  chains: [base],
  connectors: [injected()],
  transports: {
    [base.id]: fallback([
      http('/api/rpc', { batch: { batchSize: RPC_MAX_BATCH }, methods: { include: [...RPC_READ_METHODS] } }),
      http(undefined, { batch: true }),
    ]),
  },
})
