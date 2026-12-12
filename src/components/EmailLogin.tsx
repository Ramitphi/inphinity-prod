/**
 * Logging in (DECISIONS §57, §58). One "Log in" button everywhere a wallet is needed. With email login on, it opens a
 * small chooser: **Email** (Privy's flow: a wallet made for you, gas paid by Inphinity) or **Wallet** (ConnectKit's
 * picker: MetaMask, Coinbase Wallet, Rabby, WalletConnect, unchanged). With email login off (no `VITE_PRIVY_APP_ID`) or
 * after Privy failed to load, the button says "Connect wallet" and opens ConnectKit straight away, as before.
 *
 * `<EmailLoginHost />` (mounted once in main.tsx) loads Privy's half lazily and holds the chooser.
 */
import { Component, lazy, Suspense, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { useConnect } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { EMAIL_CONNECTOR, PRIVY_APP_ID, emailBridge, onEmailBridge, updateEmailBridge } from '../lib/email-wallet'
import { failureReason, track } from '../lib/analytics'

const Privy = PRIVY_APP_ID ? lazy(() => import('../lib/email-wallet-privy')) : null

// ── A tiny store: is the chooser open, is an email login running ────────────────────────────────────────────────────
const ui = { open: false, busy: false }
const subs = new Set<() => void>()
const setUi = (p: Partial<typeof ui>) => { Object.assign(ui, p); subs.forEach((f) => f()) }
const onUi = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
const useUi = <T,>(pick: (u: typeof ui) => T) => useSyncExternalStore(onUi, () => pick(ui))

/** Email login is on for this visit: an app id is set and Privy hasn't failed. */
function useEmailOn() {
  const failed = useSyncExternalStore(onEmailBridge, () => emailBridge().failed === true)
  return !!PRIVY_APP_ID && !failed
}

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

/** Mount once (main.tsx), inside wagmi's and ConnectKit's providers. */
export function EmailLoginHost() {
  if (!Privy) return null
  return (
    <>
      <Contain><Suspense fallback={null}><Privy /></Suspense></Contain>
      <LoginChooser />
    </>
  )
}

/**
 * The one login button. `className` styles it like the button it replaces (`wallet solid` in the header, `btn …` in
 * the boxes). Shown only while no wallet is connected; the header shows the account once one is.
 */
export function LoginButton({ className, testId }: { className: string; testId?: string }) {
  const { setOpen } = useModal()
  const emailOn = useEmailOn()
  const busy = useUi((u) => u.busy)
  const click = () => {
    if (!emailOn) return setOpen(true)
    // Where the chooser was opened: the header's button, or a box's ("trade-connect" → trade).
    track('login_chooser_opened', { where: testId === 'login' ? 'header' : testId?.replace(/-(connect|login)$/, '') ?? 'other' })
    setUi({ open: true })
  }
  return (
    <button type="button" className={className} data-testid={testId} disabled={busy} onClick={click}>
      {busy ? 'Logging in…' : emailOn ? 'Log in' : 'Connect wallet'}
    </button>
  )
}

/** Email or wallet, side by side (stacked on phones). Escape, the scrim and Cancel close it without doing anything. */
function LoginChooser() {
  const open = useUi((u) => u.open)
  const { setOpen } = useModal()
  const { connectAsync } = useConnect()
  const first = useRef<HTMLButtonElement>(null)
  const close = (how: 'escape' | 'scrim' | 'cancel') => { track('login_chooser_dismissed', { how }); setUi({ open: false }) }
  useEffect(() => {
    if (!open) return
    const t = window.setTimeout(() => first.current?.focus(), 0)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { track('login_chooser_dismissed', { how: 'escape' }); setUi({ open: false }) } }
    window.addEventListener('keydown', onKey)
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', onKey) }
  }, [open])
  if (!open) return null

  const email = async () => {
    track('login_option_chosen', { option: 'email' })
    track('email_login_started')
    setUi({ open: false, busy: true })
    try {
      await connectAsync({ connector: EMAIL_CONNECTOR })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const closed = /closed/i.test(msg)
      track('email_login_failed', { reason: closed ? 'closed' : failureReason(e) })
      if (!closed) toast.error(msg, { duration: 8000 })
    } finally {
      setUi({ busy: false })
    }
  }
  const wallet = () => {
    track('login_option_chosen', { option: 'wallet' })
    setUi({ open: false })
    setOpen(true)
  }

  return (
    <div className="anotice" onClick={(e) => { if (e.target === e.currentTarget) close('scrim') }}>
      <div className="mnotice-card login-card" role="dialog" aria-modal="true" aria-labelledby="login-t" data-testid="login-chooser">
        <div className="mnotice-t" id="login-t">Log in<i aria-hidden="true" /></div>
        <div className="login-opts">
          <button ref={first} type="button" className="login-opt" data-testid="login-email" onClick={() => void email()}>
            <b>Email</b>
            <span>No wallet app needed. We create your wallet and pay the network fee.</span>
          </button>
          <button type="button" className="login-opt" data-testid="login-wallet" onClick={wallet}>
            <b>Wallet</b>
            <span>MetaMask, Coinbase Wallet, Rabby or any other wallet you already use.</span>
          </button>
        </div>
        <button type="button" className="btn" data-testid="login-cancel" onClick={() => close('cancel')}>Cancel</button>
      </div>
    </div>
  )
}
