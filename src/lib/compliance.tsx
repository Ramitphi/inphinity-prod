import { useState } from 'react'

/**
 * Eligibility gate shown before any transaction. Coinbase tokenized stocks are only offered outside the US, and the
 * Stocks Maxxing rules exclude projects that enable trading for US users, so Inphinity asks every wallet to confirm
 * eligibility first. Stored per browser; a self-attestation, not a verification.
 */
const KEY = 'inphinity.eligibility.v1'

function read(): boolean {
  try { return localStorage.getItem(KEY) !== null } catch { return false }
}

export function useEligibility() {
  const [ok, setOk] = useState(read)
  const confirm = () => {
    try { localStorage.setItem(KEY, new Date().toISOString()) } catch { /* private mode: keep it for this visit */ }
    setOk(true)
  }
  return { ok, confirm }
}

export function EligibilityBox({ onConfirm }: { onConfirm: () => void }) {
  const [checked, setChecked] = useState(false)
  return (
    <div className="info" data-testid="eligibility">
      <b>Before you trade</b>
      <p style={{ margin: '6px 0' }}>
        Tokenized stocks are not available to US persons or to anyone in the US, the UK or a sanctioned country or region.
        Index tokens give no ownership, voting or other rights in the companies in the basket.
      </p>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '8px 0' }}>
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        <span>I am not a US person, I am not in the US, the UK or a sanctioned region, and I understand the above.</span>
      </label>
      <button className="btn solid" disabled={!checked} onClick={onConfirm}>Confirm</button>
    </div>
  )
}
