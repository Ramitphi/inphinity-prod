/**
 * WalletConnect on phones (DECISIONS §41). While the user is in the wallet app, the phone suspends the browser page,
 * and the WalletConnect relay WebSocket can die without the page being told: `readyState` stays OPEN, so
 * WalletConnect still counts it as connected, and its own stall check only works in Node (it calls the `ws`
 * package's `terminate()`, which a browser WebSocket lacks). A request sent on that socket never reaches the wallet:
 * the second step of a buy (after the approval) never shows in Rainbow, the app waits on "Confirm in your wallet…",
 * and taps do nothing until the browser notices the socket is gone a few minutes later.
 *
 * So when the page comes back after being hidden, restart the relay transport (a fresh socket that resubscribes, and
 * the relay hands over anything it holds, such as the wallet's answer to the last request), and make every wallet
 * request wait for that restart. Pure (no React, wagmi or DOM) so it can be unit-tested; `useRelayWake` in `tx.tsx`
 * wires it to the page and the connected wallet.
 */

/** The part of WalletConnect's relayer this uses (`provider.signer.client.core.relayer`). */
export type Relayer = { restartTransport: () => Promise<void> }

/** A hide shorter than this (a notification shade, a quick app switch) doesn't restart the socket. */
export const MIN_HIDDEN_MS = 2_000

export function createRelayWake(opts: {
  /** The connected wallet's relayer, or undefined when the wallet isn't WalletConnect. */
  relayer: () => Promise<Relayer | undefined>
  now?: () => number
  log?: (e: unknown) => void
}) {
  const now = opts.now ?? Date.now
  let hiddenAt: number | undefined
  /** Set when the page came back after a long hide; cleared once a restart has run for it. */
  let stale = false
  let restarting: Promise<void> | undefined

  async function restart() {
    const relayer = await opts.relayer()
    if (!relayer) return
    await relayer.restartTransport()
  }

  /** Restarts the socket if the page was away; joins a restart already running. Never throws. */
  function ready(): Promise<void> {
    if (restarting) return restarting
    if (!stale) return Promise.resolve()
    stale = false
    restarting = restart()
      .catch((e) => opts.log?.(e)) // offline, say: send anyway, and the request fails or waits as before
      .finally(() => { restarting = undefined })
    return restarting
  }

  return {
    /** The page was hidden (`visibilitychange`). */
    hidden() { hiddenAt ??= now() },
    /** The page is visible again: restart now, so a wallet answer held by the relay arrives without waiting for a tap. */
    visible() {
      if (hiddenAt === undefined) return
      const away = now() - hiddenAt
      hiddenAt = undefined
      if (away < MIN_HIDDEN_MS) return
      stale = true
      void ready()
    },
    /** Await before every wallet request. */
    ready,
  }
}

/** The relayer behind a wagmi `walletConnect` connector's provider, if it has one. */
export function relayerOf(provider: unknown): Relayer | undefined {
  const r = (provider as { signer?: { client?: { core?: { relayer?: Partial<Relayer> } } } } | undefined)?.signer?.client?.core?.relayer
  return typeof r?.restartTransport === 'function' ? (r as Relayer) : undefined
}

/** The wallet app's name from a WalletConnect provider's session ("Rainbow", "MetaMask Wallet"; leading emoji dropped), if it has one. */
export function peerName(provider: unknown): string | undefined {
  const raw = (provider as { session?: { peer?: { metadata?: { name?: unknown } } } } | undefined)?.session?.peer?.metadata?.name
  // Rainbow calls itself "🌈 Rainbow": drop leading emoji and symbols so the hint reads "Close Rainbow fully".
  const name = typeof raw === 'string' ? raw.replace(/^[^\p{L}\p{N}]+/u, '').trim().slice(0, 40) : ''
  return name || undefined
}

/** How long a wallet step waits with no answer before the app suggests reopening the wallet app (DECISIONS §41). */
export const WALLET_WAIT_HINT_MS = 20_000
