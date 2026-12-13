/**
 * The Privy half of email login (DECISIONS §57), loaded lazily by `<EmailLogin />` only when `VITE_PRIVY_APP_ID` is
 * set. It mounts Privy's provider beside the app (not around it: the app talks to Privy only through the bridge in
 * `email-wallet.ts`), keeps that bridge up to date, and reconnects the email wallet in wagmi after a reload.
 *
 * Privy settings that matter here, set in code so the dashboard can't silently change them:
 * - email login only (MetaMask and the rest stay on ConnectKit);
 * - an Ethereum embedded wallet for every user, on Base only;
 * - `showWalletUIs: false`: Privy shows no confirmation screen; the app's own Buy/Sell button is the confirmation,
 *   with the steps shown in the app;
 * - `dataSuffix(BUILDER_SUFFIX)`: Privy adds the Builder Code to every transaction it sends, sponsored ones included
 *   (it passes it to its server as `experimental_data_suffix`). `tx.tsx` checks it landed (`email_suffix_missing`);
 * - captcha off: Cloudflare Turnstile would need a script host our enforced CSP (script-src 'self') doesn't allow.
 */
import { useEffect, useRef } from 'react'
import { PrivyProvider, dataSuffix, useExportWallet, useLogin, useLogout, usePrivy, useSendTransaction, useWallets } from '@privy-io/react-auth'
import { useAccount, useConfig } from 'wagmi'
import { reconnect } from 'wagmi/actions'
import { getAddress, type Address } from 'viem'
import { appChain } from '../config'
import { BUILDER_SUFFIX } from './tx'
import { EMAIL_CONNECTOR, PRIVY_APP_ID, emailBridge, updateEmailBridge, withRateLimitRetry } from './email-wallet'

function Bridge() {
  const { ready, authenticated, user } = usePrivy()
  const { exportWallet } = useExportWallet()
  const { wallets, ready: walletsReady } = useWallets()
  const { sendTransaction } = useSendTransaction()
  const { logout } = useLogout()
  const pending = useRef<{ resolve: (a: Address) => void; reject: (e: Error) => void } | null>(null)
  const { login } = useLogin({
    onError: (code) => {
      pending.current?.reject(new Error(String(code) === 'exited_auth_flow' ? 'Email login closed.' : `Email login failed (${code}).`))
      pending.current = null
    },
  })
  const embedded = wallets.find((w) => w.walletClientType === 'privy')
  const address = authenticated && embedded ? getAddress(embedded.address) : undefined

  useEffect(() => {
    updateEmailBridge({
      ready: ready && walletsReady,
      address,
      login: () => new Promise<Address>((resolve, reject) => {
        const have = emailBridge().address
        if (have) { resolve(have); return }
        pending.current?.reject(new Error('Email login restarted.'))
        pending.current = { resolve, reject }
        login({ loginMethods: ['email'] })
      }),
      logout: () => logout(),
      send: async (tx) => {
        const { hash } = await withRateLimitRetry(() => sendTransaction(
          { to: tx.to, data: tx.data, value: tx.value, chainId: appChain.id },
          { sponsor: true, uiOptions: { showWalletUIs: false } },
        ))
        return hash
      },
      provider: embedded ? () => embedded.getEthereumProvider() as never : undefined,
      email: authenticated ? user?.email?.address : undefined,
      exportWallet: address ? () => exportWallet({ address }) : undefined,
    })
    // The wallet appears after login (Privy creates it then): hand it to the waiting connect.
    if (address && pending.current) { pending.current.resolve(address); pending.current = null }
  }, [ready, walletsReady, authenticated, address, embedded, login, logout, sendTransaction, user, exportWallet])

  // After a reload: wagmi reconnects its own wallets first; if none came back and Privy still has a session, reconnect
  // the email wallet. A connected MetaMask (or any other wallet) is left alone.
  const config = useConfig()
  const { status } = useAccount()
  const tried = useRef(false)
  useEffect(() => {
    if (tried.current || !address || status !== 'disconnected') return
    tried.current = true
    void reconnect(config, { connectors: [EMAIL_CONNECTOR] }).catch(() => {})
  }, [address, status, config])

  return null
}

export default function EmailWalletPrivy() {
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID!}
      config={{
        loginMethods: ['email'],
        appearance: { theme: 'light', accentColor: '#0a0a0a', logo: '/icon-192.png', landingHeader: 'Log in with email', showWalletLoginFirst: false },
        embeddedWallets: { ethereum: { createOnLogin: 'all-users' }, showWalletUIs: false },
        defaultChain: appChain,
        supportedChains: [appChain],
        captchaEnabled: false,
        plugins: BUILDER_SUFFIX ? [dataSuffix(BUILDER_SUFFIX)] : [],
      }}
    >
      <Bridge />
    </PrivyProvider>
  )
}
