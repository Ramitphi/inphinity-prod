import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { Address, Hex } from 'viem'
import { EXPLORER } from '../lib/format'
import { Link } from '../lib/router'
import type { Step } from '../lib/tx'
import {
  BASE_BRIDGE_URL, ethText, onrampUrl, shareIntent, shareLink, shareText, type FundingNeeds, type ShareChannel, type TradeKind,
} from '../lib/funding'

const ONRAMP_APP_ID = import.meta.env.VITE_ONRAMP_APP_ID

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const

/**
 * "Before your first trade": what the wallet is missing on Base (USDC to pay, ETH for network fees) and three ways to
 * get it. Third-party services are named as options only; Inphinity has no relationship with them.
 */
export function FundingPanel({ needs, address, purpose, eth }: { needs: FundingNeeds; address: Address; purpose: 'buy' | 'create'; eth?: bigint }) {
  if (!needs.usdc && !needs.eth) return null
  const asset = needs.usdc ? 'USDC' : 'ETH'
  const what = [needs.usdc && 'USDC', needs.eth && 'a little ETH'].filter(Boolean).join(' and ')
  return (
    <div className="fund" data-testid="funding-panel">
      <b>Before your first trade</b>
      {needs.usdc && (
        <div className="need" data-testid="need-usdc">
          You need USDC on Base to {purpose === 'buy' ? 'buy' : 'make the first buy'}. Trades are paid in USDC, a dollar
          stablecoin issued by Circle.
        </div>
      )}
      {needs.eth && (
        <div className="need" data-testid="need-eth">
          You need a little ETH on Base for network fees (usually under $0.05 per transaction).
          {eth !== undefined && <> You have {ethText(eth)} ETH.</>}
        </div>
      )}
      <ol>
        <li>
          <b>Buy it with a card or bank account</b>:{' '}
          <a {...ext} href={onrampUrl(address, ONRAMP_APP_ID, asset)} data-testid="fund-onramp">
            {ONRAMP_APP_ID ? `Coinbase Onramp (${asset} on Base)` : `how to buy ${asset} on Coinbase`} ↗
          </a>
          . Pick the Base network.
        </li>
        <li>
          <b>Bridge from another network</b>:{' '}
          <a {...ext} href={BASE_BRIDGE_URL} data-testid="fund-bridge">Base's list of bridges to Base ↗</a>
        </li>
        <li>
          <b>Send from an exchange</b>: withdraw {what} to your address below and choose the <b>Base</b> network.
          <CopyAddress address={address} />
        </li>
      </ol>
      <div className="note" style={{ fontSize: 13, marginTop: 8 }}>
        Third-party services, listed for convenience; Inphinity isn't affiliated with them. Balances refresh every 30 seconds.
      </div>
    </div>
  )
}

export function CopyAddress({ address }: { address: Address }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="addr">
      <code title={address}>{address}</code>
      <button className="btn sm" data-testid="copy-address" onClick={() => {
        navigator.clipboard?.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) },
          () => toast.error('Could not copy. Select the address and copy it by hand.'))
      }}>{copied ? 'Copied ✓' : 'Copy address'}</button>
    </div>
  )
}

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
      <ol className="stepper" data-testid="stepper" aria-live="polite">
        {steps.map((s, i) => (
          <li key={s.id} className={s.status} data-testid={`step-${s.id}`} data-status={s.status}>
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
            </div>
          </li>
        ))}
      </ol>
      {failed && (
        <div className="row-actions" style={{ marginTop: 0 }}>
          <button className="btn solid" data-testid="step-retry" disabled={busy} onClick={onRetry}>Retry: {failed.title}</button>
          <button className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      )}
    </>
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
  const share = (c: ShareChannel) => shareIntent(c, shareText(info.kind, info.symbol, info.stocks), shareLink(window.location.origin, info.index, c, shareId()))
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
        <a className="btn" {...ext} href={share('x')} data-testid="share-x">Share on X</a>
        <a className="btn" {...ext} href={share('farcaster')} data-testid="share-farcaster">Share on Farcaster</a>
        <button className="btn" onClick={onClose} data-testid="success-close">{info.kind === 'create' ? 'Done' : 'New trade'}</button>
      </div>
      <div className="note" style={{ fontSize: 13 }}>The post links to the {info.symbol} page. It never includes your wallet address or amounts; edit it before posting if you like.</div>
    </div>
  )
}
