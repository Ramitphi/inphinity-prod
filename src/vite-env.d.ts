/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional RPC URL for Base mainnet (the public RPC is used otherwise). */
  readonly VITE_RPC_URL?: string
  /** Base Builder Code (bc_…) from dashboard.base.org; appended to every transaction as an ERC-8021 suffix. */
  readonly VITE_BUILDER_CODE?: string
  /** WalletConnect (Reown) project id from cloud.reown.com. Public, not a secret. Enables the WalletConnect option. */
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string
  /** Coinbase Developer Platform Onramp app id. Optional: without it the funding panel links to Coinbase's guide. */
  readonly VITE_ONRAMP_APP_ID?: string
}
