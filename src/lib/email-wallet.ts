/**
 * Email login (DECISIONS §57): a Privy embedded wallet whose transactions Privy sends with gas sponsored by us, next to
 * the unchanged ConnectKit wallets. This file is the small, always-loaded half: the wagmi connector and a bridge that
 * `email-wallet-privy.tsx` (Privy's SDK, loaded lazily and only when `VITE_PRIVY_APP_ID` is set) fills in.
 *
 * - The connector is NOT in wagmi's `connectors` list, so ConnectKit doesn't show it and MetaMask users never load
 *   Privy's code for it. `connectEmail()` connects it on demand; after a reload the bridge reconnects it when Privy
 *   still has a session and no other wallet came back.
 * - Reads (balances, allowances, NAV) keep going through wagmi's public transport, whatever the wallet.
 * - Writes go through `sendEmailTx` (`src/lib/tx.tsx`), never through the provider, so every one is sponsored and
 *   gets the Builder Code from Privy's `dataSuffix` plugin.
 */
import { createConnector } from 'wagmi'
import { getAddress, numberToHex, type Address, type EIP1193Provider, type Hex } from 'viem'
import { appChain } from '../config'

/** Public Privy app id (a client id, not a secret); without it email login is off and nothing of Privy loads. */
export const PRIVY_APP_ID: string | undefined = import.meta.env.VITE_PRIVY_APP_ID?.trim() || undefined
export const EMAIL_CONNECTOR_ID = 'privy-email'

export type EmailTx = { to: Address; data: Hex; value?: bigint }

/** What the Privy half provides once it has loaded. */
export type EmailBridge = {
  /** Privy has restored (or ruled out) a session. */
  ready: boolean
  /** Privy failed to load or start; email login is off for this visit. */
  failed?: boolean
  /** The user's embedded wallet, once logged in and created. */
  address?: Address
  /** Opens Privy's email login; resolves with the wallet address, rejects if the user closes it. */
  login?: () => Promise<Address>
  logout?: () => Promise<void>
  /** Sends one transaction from the embedded wallet, gas sponsored, without Privy's confirmation screen. */
  send?: (tx: EmailTx) => Promise<Hex>
  /** The email the user logged in with (shown on Profile only; never sent to analytics). */
  email?: string
  /** Opens Privy's export window, where the user can copy the wallet's private key (DECISIONS §59). */
  exportWallet?: () => Promise<void>
  /** The embedded wallet's own provider, for anything that isn't a send (e.g. signing). */
  provider?: () => Promise<EIP1193Provider>
}

const bridge: EmailBridge = { ready: false }
const listeners = new Set<() => void>()

/** Called by the Privy half whenever its state changes. */
export function updateEmailBridge(patch: Partial<EmailBridge>) {
  Object.assign(bridge, patch)
  listeners.forEach((f) => f())
}

export function emailBridge(): Readonly<EmailBridge> { return bridge }

export function onEmailBridge(f: () => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}

/** Waits until `pick` returns a value (re-checked on every bridge update), or rejects after `ms`. */
function waitFor<T>(pick: () => T | undefined, ms: number, what: string): Promise<T> {
  const now = pick()
  if (now !== undefined) return Promise.resolve(now)
  return new Promise((resolve, reject) => {
    const off = onEmailBridge(() => {
      const v = pick()
      if (v === undefined) return
      off(); clearTimeout(t); resolve(v)
    })
    const t = setTimeout(() => { off(); reject(new Error(what)) }, ms)
  })
}

/** Sends a transaction from the email wallet (sponsored). Throws when email login isn't loaded or logged in. */
export async function sendEmailTx(tx: EmailTx): Promise<Hex> {
  const send = await waitFor(() => (bridge.address ? bridge.send : undefined), 10_000, 'Log in with email again.')
  return send(tx)
}

/**
 * The wagmi connector for the email wallet. Its provider answers account and chain questions itself and passes
 * anything else to the embedded wallet; the app never sends through it (see `sendEmailTx`).
 */
export function emailConnector() {
  return createConnector<EIP1193Provider>((config) => {
    let off: (() => void) | undefined
    let last: Address | undefined
    const provider = {
      async request({ method, params }: { method: string; params?: unknown }) {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return bridge.address ? [bridge.address] : []
        if (method === 'eth_chainId') return numberToHex(appChain.id)
        if (method === 'wallet_switchEthereumChain') return null
        if (!bridge.provider) throw new Error('Log in with email first.')
        return (await bridge.provider()).request({ method, params } as never)
      },
      on() {}, removeListener() {},
    } as unknown as EIP1193Provider
    return {
      id: EMAIL_CONNECTOR_ID,
      name: 'Email',
      type: 'privyEmail',
      async connect(params?: { isReconnecting?: boolean }) {
        let address = bridge.address
        if (!address) {
          if (params?.isReconnecting) throw new Error('No email session.')
          if (bridge.failed) throw new Error('Email login is unavailable right now. Connect a wallet instead.')
          const login = await waitFor(() => bridge.login, 20_000, 'Email login did not load. Check your connection and try again.')
          address = await login()
        }
        last = address
        // Log out elsewhere (another tab, an expired session) or a new wallet: tell wagmi.
        off?.()
        off = onEmailBridge(() => {
          if (!bridge.ready || bridge.address === last) return
          last = bridge.address
          if (bridge.address) config.emitter.emit('change', { accounts: [getAddress(bridge.address)] })
          else config.emitter.emit('disconnect')
        })
        return { accounts: [getAddress(address)], chainId: appChain.id } as never
      },
      async disconnect() {
        off?.(); off = undefined; last = undefined
        await bridge.logout?.()
      },
      getAccounts: () => Promise.resolve(bridge.address ? [getAddress(bridge.address)] : []),
      getChainId: () => Promise.resolve(appChain.id),
      getProvider: () => Promise.resolve(provider),
      isAuthorized: () => Promise.resolve(!!bridge.address),
      switchChain: ({ chainId }: { chainId: number }) => (chainId === appChain.id
        ? Promise.resolve(appChain)
        : Promise.reject(new Error('The email wallet works on Base only.'))),
      onAccountsChanged(accounts: string[]) {
        if (accounts.length === 0) config.emitter.emit('disconnect')
        else config.emitter.emit('change', { accounts: accounts.map((a) => getAddress(a)) })
      },
      onChainChanged() {},
      onDisconnect() { config.emitter.emit('disconnect') },
    }
  })
}

/** One connector instance for the whole app (wagmi sets it up on first connect). */
export const EMAIL_CONNECTOR = emailConnector()

/** True when the given wagmi connector is the email wallet. */
export const isEmailConnector = (c: { id: string } | undefined) => c?.id === EMAIL_CONNECTOR_ID

/** Privy refused a request for going too fast (HTTP 429, "Too many requests"). Nothing was sent. */
export function isRateLimited(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  const o = e as { status?: unknown; code?: unknown; message?: unknown }
  return o.status === 429 || o.code === 'too_many_requests' || (typeof o.message === 'string' && /too many requests|rate limit/i.test(o.message))
}

/**
 * Runs a sponsored send, retrying after Privy's rate limit (12 Dec: a first buy sends approve, allow router and swap
 * back to back, and Privy answered 429). A 429 is refused before anything is signed or sent, so a retry can't send
 * twice. Any other error is thrown at once.
 */
export async function withRateLimitRetry<T>(go: () => Promise<T>, delaysMs = [1500, 3000, 6000], sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await go()
    } catch (e) {
      if (!isRateLimited(e) || i >= delaysMs.length) throw e
      await sleep(delaysMs[i])
    }
  }
}

