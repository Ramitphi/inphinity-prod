/**
 * wagmi configuration. Inphinity runs on Base mainnet: Bankr index tokens live there (and on Robinhood Chain), not on
 * Base Sepolia. VITE_RPC_URL overrides the public Base RPC (recommended for production: the public one rate-limits).
 *
 * Wallets (ConnectKit lists every connector here):
 * - injected(): browser extensions and in-app wallet browsers.
 * - coinbaseWallet(): Coinbase Smart Wallet (passkeys, works in any phone browser) and the Coinbase Wallet extension/app.
 * - walletConnect(): QR code / deep link for other phone wallets, only when VITE_WALLETCONNECT_PROJECT_ID is set
 *   (a public id from cloud.reown.com, not a secret). ConnectKit draws its own QR code, so wagmi's modal is off.
 */
import { http, createConfig, type CreateConnectorFn } from 'wagmi'
import { base } from 'viem/chains'
import { coinbaseWallet, injected, walletConnect } from 'wagmi/connectors'

export const appChain = base

const APP_NAME = 'Inphinity'
const wcProjectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID?.trim()
const origin = typeof window === 'undefined' ? 'https://base.inphinity.trade' : window.location.origin

const connectors: CreateConnectorFn[] = [
  injected(),
  // telemetry: false stops the SDK's analytics, which injects an inline script the enforced CSP (script-src 'self')
  // blocks, and its calls to cca-lite.coinbase.com.
  coinbaseWallet({ appName: APP_NAME, preference: { options: 'all', telemetry: false } }),
]
if (wcProjectId) {
  connectors.push(walletConnect({
    projectId: wcProjectId,
    showQrModal: false,
    metadata: { name: APP_NAME, description: 'Index tokens of tokenized stocks on Base', url: origin, icons: [`${origin}/favicon.svg`] },
  }))
}

export const config = createConfig({
  chains: [base],
  connectors,
  transports: { [base.id]: http(import.meta.env.VITE_RPC_URL || undefined, { batch: true }) },
})
