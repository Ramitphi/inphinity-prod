/**
 * Email login (DECISIONS §57). `<EmailLoginHost />` loads Privy's half lazily, once, when `VITE_PRIVY_APP_ID` is set;
 * `<EmailLoginButton />` sits next to "Connect wallet" and connects the email wallet in wagmi. Without the app id both
 * render nothing, and the app is exactly as before.
 */
import { Component, lazy, Suspense, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { useAccount, useConnect } from 'wagmi'
import { toast } from 'sonner'
import { EMAIL_CONNECTOR, PRIVY_APP_ID, emailBridge, onEmailBridge, updateEmailBridge } from '../lib/email-wallet'
import { track } from '../lib/analytics'

const Privy = PRIVY_APP_ID ? lazy(() => import('../lib/email-wallet-privy')) : null

/**
 * Privy failing (a wrong app id, its servers unreachable, a chunk that didn't load) must never take the app down: the
 * error stops here, email login turns off for this visit, and the rest of the app (and every other wallet) carries on.
 */
class Contain extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) {
    console.error('Email login is unavailable', e)
    updateEmailBridge({ ready: true, failed: true, address: undefined, login: undefined, send: undefined })
  }
  render() { return this.state.failed ? null : this.props.children }
}

/** Mount once (main.tsx), inside wagmi's provider. */
export function EmailLoginHost() {
  if (!Privy) return null
  return <Contain><Suspense fallback={null}><Privy /></Suspense></Contain>
}

/** "Log in with email": no wallet app needed, and we pay the gas. Hidden when email login is off or a wallet is connected. */
export function EmailLoginButton({ className = 'wallet', testId, style }: { className?: string; testId?: string; style?: CSSProperties }) {
  const { isConnected } = useAccount()
  const { connectAsync } = useConnect()
  const [busy, setBusy] = useState(false)
  const failed = useSyncExternalStore(onEmailBridge, () => emailBridge().failed === true)
  if (!PRIVY_APP_ID || isConnected || failed) return null
  const go = async () => {
    setBusy(true)
    track('email_login_started')
    try {
      await connectAsync({ connector: EMAIL_CONNECTOR })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!/closed/i.test(msg)) toast.error(msg, { duration: 8000 })
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" className={className} data-testid={testId} style={style} disabled={busy} onClick={() => void go()} title="No wallet app needed. We pay the network fee.">
      {busy ? 'Logging in…' : <><span className="hide-sm">Log in with email</span><span className="show-sm">Email</span></>}
    </button>
  )
}
