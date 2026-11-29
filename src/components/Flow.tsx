import { useEffect, useState, type ReactNode } from 'react'
import { useAccount } from 'wagmi'
import type { Address, Hex } from 'viem'
import { EXPLORER } from '../lib/format'
import { Link } from '../lib/router'
import type { Step } from '../lib/tx'
import { track } from '../lib/analytics'
import { peerName, WALLET_WAIT_HINT_MS } from '../lib/relay-wake'
import { SHARE_ORIGIN, shareIntent, shareLink, shareText, type ShareChannel, type TradeKind } from '../lib/funding'

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const

const STATUS: Record<Step['status'], string> = {
  todo: 'Next',
  wallet: 'Confirm in your wallet…',
  confirming: 'Confirming onchain…',
  done: 'Done ✓',
  failed: 'Failed',
}

/** The trade's wallet steps with live status; a failed step shows its error and a retry button. */
export function Stepper({ steps, onRetry, onCancel, busy }: { steps: Step[]; onRetry: () => void; onCancel: () => void; busy: boolean }) {
  if (steps.length === 0) return null
  const failed = steps.find((s) => s.status === 'failed')
  return (
    <>
      {/* Status classes carry a step- prefix: a bare `wallet` class picked up the header button's styles (uppercase, nowrap). */}
      <ol className="stepper" data-testid="stepper" aria-live="polite">
        {steps.map((s, i) => (
          <li key={s.id} className={`step-${s.status}`} data-testid={`step-${s.id}`} data-status={s.status}>
            <span className="n">{s.status === 'done' ? '✓' : s.status === 'failed' ? '!' : i + 1}</span>
            <div>
              <div className="t">
                <span>{s.title}</span>
                <span className="s">
                  {STATUS[s.status]}
                  {s.hash && s.status !== 'failed' && <> · <a {...ext} href={`${EXPLORER}/tx/${s.hash}`}>Basescan ↗</a></>}
                </span>
              </div>
              <div className="why">{s.why}</div>
              {s.error && <div className="err" data-testid={`step-error-${s.id}`}>{s.error}</div>}
              {s.status === 'wallet' && <WalletWaitHint stepId={s.id} />}
            </div>
          </li>
        ))}
      </ol>
      {failed && (
        <div className="row-actions" style={{ marginTop: 0 }}>
          <button className="btn solid wrap" data-testid="step-retry" disabled={busy} onClick={onRetry}>Retry: {failed.title}</button>
          <button className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      )}
    </>
  )
}

/**
 * Shown under a step that has waited `WALLET_WAIT_HINT_MS` for a WalletConnect wallet (DECISIONS §41). Some wallet
 * apps (Rainbow among them) come back from the background with a dead relay connection and never get the next
 * request; their notification tap doesn't fetch it either. Closing the app fully and opening it again connects
 * afresh, and the relay hands the waiting request over. No "send again" button: the first request could still turn
 * up, and confirming both would trade twice.
 */
function WalletWaitHint({ stepId }: { stepId: string }) {
  const { connector } = useAccount()
  const [name, setName] = useState<string>()
  const [late, setLate] = useState(false)
  const wc = connector?.type === 'walletConnect'
  useEffect(() => {
    if (!wc || !connector) return
    let live = true
    void connector.getProvider().then((p) => { if (live) setName(peerName(p)) }).catch(() => {})
    const t = setTimeout(() => setLate(true), WALLET_WAIT_HINT_MS)
    return () => { live = false; clearTimeout(t) }
  }, [wc, connector, stepId])
  useEffect(() => { if (late) track('wallet_wait_hint_shown', { wallet: name ?? 'unknown' }) }, [late, name])
  if (!wc || !late) return null
  const app = name ?? 'your wallet app'
  return (
    <div className="note" data-testid="wallet-wait-hint" role="status" style={{ marginTop: 6 }}>
      <b>Not seeing it in {app}?</b> Close {app} fully (swipe it away) and open it again: the request waits there for up
      to 15 minutes. Open the app itself, not the notification.
    </div>
  )
}

/** A random tag per browser for `?ref=`, so shares can be counted without tying a post to a wallet. */
function shareId(): string {
  const KEY = 'inphinity.share.v1'
  try {
    const have = localStorage.getItem(KEY)
    if (have) return have
    const id = Math.random().toString(36).slice(2, 8)
    localStorage.setItem(KEY, id)
    return id
  } catch { return 'web' }
}

export type SuccessInfo = {
  kind: TradeKind
  title: string
  rows: { k: string; v: ReactNode }[]
  hash: Hex
  index: Address
  symbol: string
  stocks: number
  note?: ReactNode
}

/** After a buy, sell, redeem or create: what happened, the Basescan link, where to look next, and share buttons. */
export function SuccessScreen({ info, onClose }: { info: SuccessInfo; onClose: () => void }) {
  const share = (c: ShareChannel) => shareIntent(c, shareText(info.kind, info.symbol, info.stocks), shareLink(SHARE_ORIGIN, info.index, c, shareId()))
  return (
    <div className="success" data-testid="success" role="status">
      <h4>{info.title}</h4>
      {info.rows.map((r) => <div className="kv" key={r.k}><span>{r.k}</span><b>{r.v}</b></div>)}
      {info.note && <div className="note" style={{ marginTop: 8 }}>{info.note}</div>}
      <div className="row-actions">
        <a className="btn" {...ext} href={`${EXPLORER}/tx/${info.hash}`} data-testid="success-basescan">Basescan ↗</a>
        <Link className="btn" to="/portfolio" data-testid="success-portfolio">View in Portfolio</Link>
        {info.kind === 'create' && <Link className="btn" to={`/index/${info.index}`} onClick={onClose}>Open {info.symbol}</Link>}
      </div>
      <div className="row-actions">
        <a className="btn" {...ext} href={share('x')} data-testid="share-x" onClick={() => track('share_clicked', { channel: 'x', kind: info.kind })}>Share on X</a>
        <a className="btn" {...ext} href={share('farcaster')} data-testid="share-farcaster" onClick={() => track('share_clicked', { channel: 'farcaster', kind: info.kind })}>Share on Farcaster</a>
        <button className="btn" onClick={onClose} data-testid="success-close">{info.kind === 'create' ? 'Done' : 'New trade'}</button>
      </div>
      <div className="note" style={{ fontSize: 13 }}>The post links to the {info.symbol} page. It never includes your wallet address or amounts; edit it before posting if you like.</div>
    </div>
  )
}
