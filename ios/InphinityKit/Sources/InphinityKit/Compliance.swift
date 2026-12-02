import Foundation

/// The wording that must stay visible in the app (AGENTS.md "Compliance wording"; the web's src/pages/Disclosures.tsx).
/// One place, so the footer, Settings, the widgets' gallery text and the App Store notes can't drift apart.
public enum Compliance {
    /// The one-line notice shown under every tab.
    public static let footer = "Not available to US persons · Not an offer or advice · No rights in the listed companies · Not affiliated with or endorsed by Coinbase, Base, Bankr or the companies"

    public static let lastUpdated = "2 December 2026"

    public struct Section: Sendable, Identifiable, Equatable {
        public let title: String
        public let paragraphs: [String]
        public var id: String { title }
    }

    /// The Disclosures screen, mirroring the web page's sections.
    public static let sections: [Section] = [
        Section(title: "Who can use it", paragraphs: [
            "Inphinity is not available to US persons or to anyone in the United States or its territories, the United Kingdom, or a sanctioned country or region. You must be 18 or older and allowed to use these tokens where you live.",
            "Inphinity turns buying and creating off for people in those places, in this app (Buy and the Create tab) and on inphinity.trade, and asks everyone else to confirm their eligibility first. Selling and redeeming stay open everywhere, so you can always exit. These checks do not make you eligible: you are responsible for following the law where you are.",
        ]),
        Section(title: "What Inphinity is", paragraphs: [
            "Inphinity prepares transactions for your own wallet to sign, on inphinity.trade and in this app. It holds no keys or funds, deploys no contracts and does not issue, sell, hold or redeem any token. The app connects to your wallet app over WalletConnect; your wallet app shows and signs every transaction.",
            "Every index listed was deployed by its creator (anyone can create one) through Bankr's index-token contracts. A listing is not a recommendation, and Inphinity does not review or vouch for any index or its creator.",
        ]),
        Section(title: "What the tokens are, and are not", paragraphs: [
            "The stocks in each basket are tokenized stocks issued by Coinbase (B20 tokens on Base). Each is a token issued by a third party, described by its issuer as a certificate over shares rather than a direct investment in the company.",
            "An index token is a claim on its share of the basket held by its Bankr index contract. It gives no ownership, voting, dividend or other shareholder rights in any company in the basket, and no claim against Inphinity.",
            "The issuer can block addresses and pause prices during corporate actions; Bankr can pause buys or sells of an index. Redeeming an index for its basket stays available.",
        ]),
        Section(title: "Risks", paragraphs: [
            "You can lose some or all of the money you put in. Past prices and 24h changes say nothing about the future.",
            "Prices come from Chainlink feeds or Bankr-signed prices and can be late, paused or wrong.",
            "Pools can be thin: large trades cost more, and every buy and sell pays the index's fee (0.25–1%) plus pool costs.",
            "Smart contracts (Bankr, Uniswap, the token issuer's) can have bugs, and their operators can change or pause them.",
            "Some stocks trade only in US market hours; outside them, buys and sells of an index holding them may fail.",
            "The rules for tokenized stocks are changing and may restrict them where you live in the future.",
        ]),
        Section(title: "Not an offer or advice", paragraphs: [
            "Nothing in Inphinity is an offer or solicitation to buy or sell any security or token, or investment, legal, tax or financial advice. No returns are promised. The Feed links stories to indexes by what they hold; that is not a recommendation. Get your own advice before you trade.",
        ]),
        Section(title: "No affiliation or endorsement", paragraphs: [
            "Inphinity is independent. It is not affiliated with, sponsored by or endorsed by Coinbase, Base, Bankr, Chainlink, Uniswap, Apple or any company whose stock is referenced. Their names and stock tickers are used only to identify the assets and the infrastructure Inphinity reads from.",
            "Inphinity is an entrant in Base's Stocks Maxxing Season builder program; taking part is not an endorsement by Base or Coinbase.",
        ]),
        Section(title: "Data", paragraphs: [
            "No account and no personal data. A wallet address you add to Portfolio, or connect, is kept on this device and sent to inphinity.trade only to read that wallet's public positions and to check transactions on Base, and, for a create, to Bankr's public API for a free quote and the unsigned transactions (which the app checks before your wallet sees them). inphinity.trade reads your approximate location from your connection, as the website does (only whether buying and creating are allowed comes back), and your eligibility confirmation stays on this device. After a create, redeem or fee claim, the transaction hash is sent to inphinity.trade for its public activity count. The app sends no analytics.",
        ]),
    ]
}
