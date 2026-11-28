import { useState } from 'react'
import { Link } from '../lib/router'
import { deny, grant, posthogOn, readConsent } from '../lib/posthog'

/**
 * The analytics choice, once per browser (DECISIONS §35). Until the visitor answers, analytics run without storing
 * anything (cookieless); "Allow" lets PostHog remember this browser, link a connected wallet as a one-way hash and
 * record masked sessions. Hidden when PostHog is off.
 */
export function ConsentBar() {
  const [state, setState] = useState(readConsent)
  if (!posthogOn || state !== 'pending') return null
  return (
    <div className="consent" role="region" aria-label="Analytics choice" data-testid="consent">
      <p>
        We count how the app is used to improve it. Allow us to remember this browser and record anonymous sessions
        (amounts and addresses hidden)? No cookies are set unless you allow. <Link to="/disclosures">Details</Link>
      </p>
      <div className="consent-acts">
        <button className="btn" data-testid="consent-deny" onClick={() => { deny(); setState('denied') }}>No thanks</button>
        <button className="btn solid" data-testid="consent-allow" onClick={() => { grant(); setState('granted') }}>Allow</button>
      </div>
    </div>
  )
}
