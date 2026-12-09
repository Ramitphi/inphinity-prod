import { useEffect, useState } from 'react'
import { track } from './analytics'
import { Link } from './router'
import { browserGeo, gates, type Gate } from './geo'

/**
 * Eligibility, checked before any transaction, in two layers:
 * 1. Location: on Vercel, `middleware.ts` tags the visitor's country from IP geolocation; in the US, the UK or a
 *    sanctioned region, buying and creating are off (pages stay readable).
 * 2. Self-attestation: everyone else confirms they are not a US person and not in a restricted place before buying or
 *    creating. Stored per browser. IP location can be wrong or masked, so this stays even where the location is
 *    allowed, and when the location couldn't be detected.
 * Selling and redeeming are allowed from every location without either layer, so people can always exit a position
 * (review finding M-5, DECISIONS §20).
 * Why: Coinbase tokenized stocks are only offered outside the US, and the Stocks Maxxing rules exclude projects that
 * enable trading for US users.
 */
const KEY = 'inphinity.eligibility.v2'

function read(): boolean {
  try { return localStorage.getItem(KEY) !== null } catch { return false }
}

/** `buy` gates Buy and Create; `exit` gates Sell and Redeem (always ok). */
export function useEligibility() {
  const [attested, setAttested] = useState(read)
  const [geo] = useState(browserGeo)
  const g = gates(geo, attested)
  const confirm = () => {
    try { localStorage.setItem(KEY, new Date().toISOString()) } catch { /* private mode: keep it for this visit */ }
    setAttested(true)
    track('eligibility_confirmed')
  }
  return { buy: g.entry, exit: g.exit, blocked: g.entry.blocked, unknown: g.entry.unknown, confirm }
}

/** The gate for one trade side: Buy (and Create) need eligibility; Sell and Redeem never do. */
export const gateFor = (e: ReturnType<typeof useEligibility>, side: 'buy' | 'sell' | 'redeem' | 'create') =>
  side === 'buy' || side === 'create' ? e.buy : e.exit

/**
 * What stands between the visitor and a Buy or Create: the location notice, or the attestation (with a note when the
 * location couldn't be detected). Renders nothing when the gate is open.
 */
export function EligibilityBox({ gate, onConfirm }: { gate: Gate; onConfirm: () => void }) {
  const [checked, setChecked] = useState(false)
  // How often the location block stops a visitor (the country code only; Vercel's geo, never an address).
  useEffect(() => { if (gate.blocked) track('location_blocked', { country: browserGeo().country }) }, [gate.blocked])
  if (gate.ok) return null
  if (gate.blocked) return (
    <div className="alert" data-testid="geo-blocked">
      <b>Not available where you are</b>
      <p style={{ margin: '6px 0 0' }}>
        You appear to be in {gate.blocked}. Buying and creating indexes are not available there; you can still browse,
        and sell or redeem index tokens you already hold. <Link to="/disclosures">Why</Link>
      </p>
    </div>
  )
  return (
    <div className="info" data-testid="eligibility">
      <b>Before you trade</b>
      {gate.unknown && (
        <p style={{ margin: '6px 0' }} data-testid="geo-unknown">
          We couldn't detect your location, so please confirm where you are before buying or creating.
        </p>
      )}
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

/** On Sell and Redeem in a restricted place: exits stay open, and the notice says so. */
export function ExitNotice({ gate }: { gate: Gate }) {
  if (!gate.blocked) return null
  return (
    <div className="note" data-testid="geo-exit-allowed">
      You appear to be in {gate.blocked}. You can still sell or redeem index tokens you hold; buying and creating indexes
      are not available there.
    </div>
  )
}
