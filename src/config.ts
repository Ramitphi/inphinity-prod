/**
 * wagmi configuration. Inphinity runs on Base mainnet: Bankr index tokens live there (and on Robinhood Chain), not on
 * Base Sepolia. Reads go to /api/rpc, which forwards them to the private RPC in the server-side `RPC_URL` Secret
 * (DECISIONS §18); if that fails (or under `bun run dev`, which has no API) they go to the public Base RPC. There is
 * deliberately no VITE_ RPC setting: Vite would put the URL, and any key in it, in the browser bundle.
 *
 * Wallets (ConnectKit lists every connector here):
 * - injected(): browser extensions and in-app wallet browsers.
 * - coinbaseWallet(): Coinbase Smart Wallet (passkeys, works in any phone browser) and the Coinbase Wallet extension/app.
 * - walletConnect(): QR code / deep link for other phone wallets, only when VITE_WALLETCONNECT_PROJECT_ID is set
 *   (a public id from cloud.reown.com, not a secret). ConnectKit draws its own QR code, so wagmi's modal is off.
 */
import { fallback, http, createConfig, type CreateConnectorFn } from 'wagmi'
import { base } from 'viem/chains'
import { coinbaseWallet, injected, walletConnect } from 'wagmi/connectors'
import { RPC_MAX_BATCH, RPC_READ_METHODS } from './lib/rpc-methods'

export const appChain = base

const APP_NAME = 'Inphinity'
const wcProjectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID?.trim()
const origin = typeof window === 'undefined' ? 'https://inphinity.trade' : window.location.origin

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
    metadata: { name: APP_NAME, description: 'Index tokens of tokenized stocks on Base', url: origin, icons: [`${origin}/icon-192.png`] },
  }))
}

export const config = createConfig({
  chains: [base],
  connectors,
  transports: {
    [base.id]: fallback([
      // Absolute on purpose: wagmi's walletConnect connector hands this transport's URL to WalletConnect as its RPC
      // (extractRpcUrls → rpcMap), and WalletConnect's HttpConnection throws on a relative URL ("Provided URL is not
      // compatible with HTTP connection: /api/rpc") right after the wallet approves, so no WalletConnect wallet could
      // ever connect (DECISIONS §29).
      http(`${origin}/api/rpc`, { batch: { batchSize: RPC_MAX_BATCH }, methods: { include: [...RPC_READ_METHODS] } }),
      http(undefined, { batch: true }),
    ]),
  },
})
