import { useEffect, useRef } from 'react'
import { BANKR } from '../lib/bankr'
import { short } from '../lib/format'

/**
 * Shown when the creator clicks Create, before the wallet opens (DECISIONS §43). MetaMask (Blockaid) labels the USDC
 * approval to Bankr's IndexFactory a "High-risk approval"; every Bankr index is created through that factory, so this
 * says what the approval is for and what Inphinity checked. Continue opens the wallet; Cancel, the scrim and Escape
 * close it without starting anything. Centred on desktop, at the bottom of the screen on phones.
 */
export function ApprovalNotice({ firstBuy, onContinue, onCancel }: { firstBuy: string; onContinue: () => void; onCancel: () => void }) {
  const go = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const t = window.setTimeout(() => go.current?.focus(), 0)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', onKey) }
  }, [onCancel])
  return (
    <div className="anotice" onClick={(e) => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="mnotice-card" role="dialog" aria-modal="true" aria-labelledby="anotice-t" aria-describedby="anotice-d" data-testid="approval-notice">
        <div className="mnotice-t" id="anotice-t">Your wallet may show a warning<i aria-hidden="true" /></div>
        <div id="anotice-d">
          <p>
            The first step approves <b>Bankr's IndexFactory</b> (<span className="mono" title={BANKR.factory}>{short(BANKR.factory)}</span>),
            the contract that creates every Inphinity index, to take your first buy. MetaMask may label it a <b>high-risk approval</b>.
          </p>
          <p>
            It can take only <b>${firstBuy}</b> plus about $1.20 that Bankr locks in every new index. Inphinity checks the spender
            and the amount before your wallet opens, and stops if either is different.
          </p>
        </div>
        <button ref={go} type="button" className="btn signal" data-testid="approval-notice-continue" onClick={onContinue}>Continue to wallet</button>
        <button type="button" className="btn" data-testid="approval-notice-cancel" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
