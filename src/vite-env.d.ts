/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional RPC URL for Base mainnet (the public RPC is used otherwise). */
  readonly VITE_RPC_URL?: string
  /** Base Builder Code (bc_…) from dashboard.base.org; appended to every transaction as an ERC-8021 suffix. */
  readonly VITE_BUILDER_CODE?: string
  /** Where /api (P&L, stats) is served; empty means the same origin (the Vercel deployment). */
  readonly VITE_API_URL?: string
}
