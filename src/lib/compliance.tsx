import { useState } from 'react'
import { Link } from './router'
import { browserGeo, restriction } from './geo'

/**
 * Eligibility, checked before any transaction, in two layers:
 * 1. Location: on Vercel, `middleware.ts` tags the visitor's country from IP geolocation; in the US, the UK or a
 *    sanctioned region, trading and creating are off (pages stay readable).
 * 2. Self-attestation: everyone else confirms they are not a US person and not in a restricted place. Stored per
 *    browser. IP location can be wrong or masked, so this stays even where the location is allowed.
 * Why: Coinbase tokenized stocks are only offered outside the US, and the Stocks Maxxing rules exclude projects that
 * enable trading for US users.
 */
const KEY = 'inphinity.eligibility.v2'

function read(): boolean {
  try { return localStorage.getItem(KEY) !== null } catch { return false }
}

export function useEligibility() {
  const [attested, setAttested] = useState(read)
  const [blocked] = useState(() => { const g = browserGeo(); return restriction(g.country, g.region) })
  const confirm = () => {
    try { localStorage.setItem(KEY, new Date().toISOString()) } catch { /* private mode: keep it for this visit */ }
    setAttested(true)
  }
  return { ok: !blocked && attested, blocked, confirm }
}

export function EligibilityBox({ blocked, onConfirm }: { blocked: string | null, onConfirm: () => void }) {
  const [checked, setChecked] = useState(false)
  if (blocked) return (
    <div className="alert" data-testid="geo-blocked">
      <b>Not available where you are</b>
      <p style={{ margin: '6px 0 0' }}>
        You appear to be in {blocked}. Trading and creating indexes are not available there; you can still browse.{' '}
        <Link to="/disclosures">Why</Link>
      </p>
    </div>
  )
  return (
    <div className="info" data-testid="eligibility">
      <b>Before you trade</b>
      <p style={{ margin: '6px 0' }}>
        Tokenized stocks are not available to US persons or to anyone in the US, the UK or a sanctioned country or region.
        They are tokens issued by a third party, not shares: index tokens give no ownership, voting or other rights in the
        companies in the basket. You can lose money. <Link to="/disclosures">Disclosures</Link>
      </p>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '8px 0' }}>
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        <span>
          I am 18 or older, I am not a US person, I am not in the US, the UK or a sanctioned country or region, and I have
          read the disclosures.
        </span>
      </label>
      <button className="btn solid" disabled={!checked} onClick={onConfirm}>Confirm</button>
    </div>
  )
}
