import type { ReactNode } from 'react'
import { Link } from '../lib/router'

function List({ children }: { children: ReactNode }) {
  return <ul style={{ margin: 0, paddingLeft: 20, listStyle: 'square', display: 'grid', gap: 8 }}>{children}</ul>
}

function Section({ title, children }: { title: string, children: ReactNode }) {
  return <div className="box"><h3><span>{title}</span></h3><div className="in" style={{ lineHeight: 1.45 }}>{children}</div></div>
}

/** Who can use Inphinity, what the tokens are and are not, the risks, and who Inphinity is not affiliated with. */
export function Disclosures() {
  return (
    <div className="narrow">
      <h2 className="title">Disclosures</h2>
      <div className="sub">Read this before you trade or create an index. Last updated 16 November 2026.</div>

      <Section title="Who can use it">
        <p style={{ marginTop: 0 }}>
          Inphinity is <b>not available to US persons</b> or to anyone in the United States or its territories, the United
          Kingdom, or a sanctioned country or region. You must be 18 or older and allowed to use these tokens where you
          live. Buying and creating indexes are turned off for visitors whose network location is in one of these places,
          and everyone else confirms their eligibility before buying or creating. Selling and redeeming index tokens you
          already hold stay available from every location, so you can always exit. These checks do not make you
          eligible: you are responsible for following the law where you are.
        </p>
      </Section>

      <Section title="What Inphinity is">
        <p style={{ marginTop: 0 }}>
          Inphinity is a website that prepares transactions for <b>your own wallet</b> to sign. It holds no keys or funds,
          deploys no contracts and does not issue, sell, hold or redeem any token. Transactions go directly from your wallet
          to public smart contracts on Base and cannot be reversed.
        </p>
        <p style={{ marginBottom: 0 }}>
          Every index listed here was deployed by its creator (anyone can create one) through Bankr's index-token
          contracts. A listing is not a recommendation, and Inphinity does not review or vouch for any index or its creator.
        </p>
      </Section>

      <Section title="What the tokens are, and are not">
        <List>
          <li>
            The stocks in each basket are <b>tokenized stocks issued by Coinbase</b> (B20 tokens on Base). Each is a token
            issued by a third party, described by its issuer as a certificate over shares rather than a direct investment in
            the company.
          </li>
          <li>
            An index token is a claim on its share of the basket held by its Bankr index contract. It gives <b>no
            ownership, voting, dividend or other shareholder rights</b> in any company in the basket, and no claim against
            Inphinity.
          </li>
          <li>
            The issuer can block addresses and pause prices during corporate actions; Bankr can pause buys or sells of an
            index. Redeeming an index for its basket stays available.
          </li>
        </List>
      </Section>

      <Section title="Risks">
        <List>
          <li>You can lose some or all of the money you put in. Past prices and 24h changes say nothing about the future.</li>
          <li>Prices come from Chainlink feeds or Bankr-signed prices and can be late, paused or wrong.</li>
          <li>Pools can be thin: large trades cost more, and every buy and sell pays the index's fee (0.25–1%) plus pool costs.</li>
          <li>Smart contracts (Bankr, Uniswap, the token issuer's) can have bugs, and their operators can change or pause them.</li>
          <li>Some stocks trade only in US market hours; outside them, buys and sells of an index holding them may fail.</li>
          <li>The rules for tokenized stocks are changing and may restrict them where you live in the future.</li>
        </List>
      </Section>

      <Section title="Not an offer or advice">
        <p style={{ margin: 0 }}>
          Nothing on Inphinity is an offer or solicitation to buy or sell any security or token, or investment, legal,
          tax or financial advice. No returns are promised. Get your own advice before you trade.
        </p>
      </Section>

      <Section title="No affiliation or endorsement">
        <p style={{ marginTop: 0 }}>
          Inphinity is independent. It is <b>not affiliated with, sponsored by or endorsed by</b> Coinbase, Base, Bankr,
          Chainlink, Uniswap or any company whose stock is referenced. Their names and stock tickers are used only to
          identify the assets and the infrastructure Inphinity reads from.
        </p>
        <p style={{ marginBottom: 0 }}>
          Inphinity is an entrant in Base's Stocks Maxxing Season builder program; taking part is not an endorsement by
          Base or Coinbase.
        </p>
      </Section>

      <Section title="Data">
        <p style={{ margin: 0 }}>
          No account and no personal data. Your browser stores your eligibility confirmation, and a short-lived cookie holds
          your approximate country (from your IP address) so trading can be turned off where it is not allowed.
          Transactions carry a public onchain code (a Base Builder Code) that attributes them to Inphinity; it contains no
          personal data. We count page visits and actions in the app (for example a buy started, finished or cancelled,
          and which wallet app was used) with Vercel Web Analytics and PostHog, without wallet addresses, transaction
          hashes or exact amounts. Nothing is stored in your browser for this unless you choose Allow in the analytics
          bar: then PostHog remembers this browser, links a connected wallet only as a one-way code, and records
          sessions with every input, amount and address hidden. Choose No thanks to keep it anonymous and storage-free.
        </p>
      </Section>

      <div className="note"><Link to="/">← Back to indexes</Link></div>
    </div>
  )
}
