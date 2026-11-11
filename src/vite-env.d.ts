/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "base" for Base mainnet; anything else (default) is Base Sepolia. */
  readonly VITE_CHAIN?: string
  readonly VITE_RPC_URL?: string
  readonly VITE_EXCHANGE?: string
  readonly VITE_FACTORY?: string
}
