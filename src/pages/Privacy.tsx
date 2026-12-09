import type { ReactNode } from 'react'
import { Link } from '../lib/router'

/** Where people reach Inphinity about privacy and support. One place, so the page, the iOS app and the App Store
 * listing agree. Ramit: this mailbox must exist before the App Store / TestFlight submission (DECISIONS §51). */
export const CONTACT_EMAIL = 'support@inphinity.trade'

function Section({ title, children }: { title: string, children: ReactNode }) {
  return <div className="box"><h3><span>{title}</span></h3><div className="in" style={{ lineHeight: 1.45 }}>{children}</div></div>
}

function List({ children }: { children: ReactNode }) {
  return <ul style={{ margin: 0, paddingLeft: 20, listStyle: 'square', display: 'grid', gap: 8 }}>{children}</ul>
}

/**
 * `/privacy` and `/support`: what Inphinity (the website and the iOS app) collects, why, who else sees it, and how to
 * reach us. Linked from the App Store listing and TestFlight, which require a privacy policy URL and a support URL.
 */
export function Privacy() {
  return (
    <div className="narrow">
      <h2 className="title">Privacy and support</h2>
      <div className="sub">For the website inphinity.trade and the Inphinity iPhone app. Last updated 9 December 2026.</div>

      <Section title="In short">
        <p style={{ margin: 0 }}>
          There's no account, and we don't ask for your name, email or phone number. Inphinity holds no keys and no
          funds: every transaction is signed in your own wallet. We don't sell data, we don't run ads, and we don't track
          you across other apps or websites.
        </p>
      </Section>

      <Section title="What we handle, and why">
        <List>
          <li>
            <b>Your approximate location.</b> We read your country (and for some countries, region) from your IP
            address when you load the site or open the app, only to turn buying and creating off where they are not
            allowed (the US, the UK and sanctioned places). The website keeps it in a short-lived cookie; the app keeps
            only the answer. We don't store your IP address ourselves; our host (Vercel) keeps standard request logs.
          </li>
          <li>
            <b>Wallet addresses.</b> When you connect a wallet, or add one to watch in the app, its public address is sent
            to our servers to read its positions and profit and loss from public onchain data. We don't link it to you
            as a person. Watched addresses stay on your device; we don't keep a list of them.
          </li>
          <li>
            <b>Transactions you make through Inphinity.</b> They are public on the Base blockchain, like every
            transaction there, and carry a public code (a Base Builder Code) that attributes them to Inphinity. When you
            create, redeem or claim through Inphinity, we record that transaction (its hash, the index and the amount,
            all public onchain) to count activity on our public analytics page.
          </li>
          <li>
            <b>Usage counts on the website.</b> We count page visits and actions (for example a buy started, finished
            or cancelled, and which wallet app was used) with Vercel Web Analytics, PostHog and OneDollarStats, without cookies or
            anything stored in your browser, and without wallet addresses, transaction hashes or exact amounts. The iOS
            app sends no analytics.
          </li>
          <li>
            <b>Settings on your device.</b> Your theme, your Feed rules, your eligibility confirmation and a watched
            wallet are stored on your phone or in your browser, not on our servers.
          </li>
        </List>
      </Section>

      <Section title="Who else sees data">
        <List>
          <li><b>Your wallet app and WalletConnect</b> (by Reown), which carry requests between the app and your wallet.
            They see the transaction you are asked to sign and your wallet address.</li>
          <li><b>Base and its RPC providers</b>, which receive the transactions and the read requests needed to show
            prices and balances.</li>
          <li><b>Bankr</b>, whose public API and contracts run the index tokens; your trades go to their contracts.</li>
          <li><b>Vercel</b> (hosting and analytics), <b>PostHog</b> and <b>OneDollarStats</b> (website analytics), as described above.</li>
        </List>
      </Section>

      <Section title="Your choices">
        <p style={{ margin: 0 }}>
          You can use the site and the app without connecting a wallet. Disconnect a wallet or remove a watched one at
          any time; deleting the app or clearing your browser removes everything stored on your device. Onchain
          transactions are public and permanent and can't be deleted by anyone. To ask what we hold about an address,
          or anything else about privacy, email us.
        </p>
      </Section>

      <Section title="Support">
        <p style={{ margin: 0 }}>
          Email <b>{CONTACT_EMAIL}</b> for help with the website or the app. We never ask for your seed phrase or
          private key: anyone who does is not us. Read the <Link to="/disclosures">disclosures</Link> for who can use
          Inphinity, what the tokens are and the risks.
        </p>
      </Section>

      <div className="note"><Link to="/">← Back to indexes</Link></div>
    </div>
  )
}
