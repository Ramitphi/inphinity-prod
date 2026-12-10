/**
 * The marketing site's words (DECISIONS §51). Facts here must match the product: fees 0.25–1.00% with Bankr keeping
 * 40% (src/pages/Create.tsx), 2–20 stocks at 1% or more each, a first buy of at least $100 locked for 24 hours,
 * four rebalancing modes, free redeem, trading only while prices are fresh. Compliance (AGENTS.md): no endorsement by
 * Coinbase, Base, Bankr or any company; no rights in the companies; not for US persons; not advice.
 */

import type { Lang, PageKey } from './i18n.js'

export type SitePage = {
  /** Which page this is; its translations share the key (i18n.ts). Stock and index pages are 'market' (market.ts). */
  key: PageKey | 'market'
  lang: Lang
  /** URL path, no trailing slash ('/' for the landing page). */
  path: string
  /** <title>: under 60 characters, the main phrase first. */
  title: string
  /** Meta description: 70–160 characters, says what the reader gets. */
  description: string
  h1: string
  /** Short name for breadcrumbs and the footer. */
  short?: string
  /** 'data': a stock or index page built from live data (DECISIONS §53). */
  kind: 'landing' | 'hub' | 'article' | 'data'
  /** Shown but kept out of search results (a thin index page). */
  noindex?: boolean
  /** Breadcrumbs after the home link, when they aren't Learn (market pages). */
  crumbs?: { name: string; path: string }[]
  eyebrow?: string
  /** One or two sentences under the h1 (HTML). */
  lead?: string
  /** The page body (HTML), starting at h2. */
  body: string
  faq?: { q: string; a: string }[]
  /** Paths of related guides, linked at the end of an article. */
  related?: string[]
  published: string
  updated: string
}

const UPDATED = '2026-12-10'

// ── Shared pieces ───────────────────────────────────────────────────────────────────────────────────────────────

/** A basket bar like the share card: each segment's width is its weight. `label` is its screen-reader name. */
export function basketBar(parts: [string, number][], label = 'Example basket'): string {
  return `<div class="s-bar" role="img" aria-label="${label}: ${parts.map(([s, w]) => `${s} ${w}%`).join(', ')}">${parts
    .map(([s, w], i) => `<span class="s-seg s-seg${i % 3}" style="flex:${w}"><b>${s}</b><em>${w}%</em></span>`).join('')}</div>`
}

/** The illustrative Mag 7 weights every language's pages draw. */
export const MAG7_PARTS: [string, number][] = [['AAPL', 20], ['NVDA', 19], ['MSFT', 18], ['GOOGL', 14], ['AMZN', 13], ['META', 9], ['TSLA', 7]]

const MAG7_BAR = basketBar(MAG7_PARTS, 'An example Mag 7 basket')

const NOTICE = `<p class="s-notice">Inphinity is not available to US persons or in the UK and sanctioned regions. Nothing here is an offer or advice. Index tokens give no rights in the listed companies, and their value can fall.</p>`

// ── Landing ────────────────────────────────────────────────────────────────────────────────────────────────────

const LANDING_FAQ: NonNullable<SitePage['faq']> = [
  {
    q: 'What is an index token?',
    a: `<p>One token that holds a basket. On Inphinity each index is an ERC-20 token on Base whose vault holds 2 to 20 tokenized stocks at set weights. Buy the token and you hold your share of the whole basket; redeem it and you get that share of every stock back. <a href="/learn/what-is-a-stock-index-token">More on index tokens</a>.</p>`,
  },
  {
    q: 'Who can use Inphinity?',
    a: `<p>Anyone 18 or older outside the United States, the United Kingdom and sanctioned countries and regions. The app checks your location before a buy or a create and asks you to confirm you are eligible. Selling and redeeming stay open everywhere.</p>`,
  },
  {
    q: 'Do I own the stocks?',
    a: `<p>You own index tokens, which are claims on the vault's basket of tokenized stocks. You can redeem them for your slice of those tokenized stocks at any time. Index tokens give you no shareholder rights in the companies, such as voting.</p>`,
  },
  {
    q: 'What does it cost?',
    a: `<p>Each index has a fee set by its creator, from 0.25% to 1.00%, paid when you buy or sell, plus the pool's price impact and Base network gas (usually cents). Redeeming for the stocks is free. Inphinity adds no fee of its own.</p>`,
  },
  {
    q: 'When can I trade?',
    a: `<p>Buying and selling run while the stocks' prices are fresh, which follows US market sessions. On weekends and outside sessions trading pauses so no one trades at a stale price. Redeeming works at any time. <a href="/learn/redeem-index-tokens">How redeeming works</a>.</p>`,
  },
  {
    q: 'Which wallets work?',
    a: `<p>Any wallet on Base: MetaMask, Rainbow, Coinbase Wallet, the Base app, and any wallet through WalletConnect. You need USDC on Base to buy and a little ETH on Base for gas.</p>`,
  },
  {
    q: 'Does Inphinity hold my funds?',
    a: `<p>No. Inphinity prepares each transaction, checks it in a simulation, and your wallet signs it. Index tokens go straight to your wallet. The app has no keys and deploys no contracts.</p>`,
  },
]

const landingBody = `<main id="main">
<section class="s-hero">
<div class="s-wrap">
<div class="s-k">Stock index tokens on Base</div>
<h1>Build your own index of tokenized stocks</h1>
<p class="s-lead">One token holds the whole basket. Pick the stocks and their weights, deploy it in one transaction, then buy, sell or redeem it for the stocks, all from your own wallet on Base.</p>
<div class="s-ctas"><a class="s-btn s-btn-signal s-btn-lg" href="/indexes" data-cta="hero-open-app">Open the app</a><a class="s-btn s-btn-lg" href="/create" data-cta="hero-create">Build an index</a></div>
<div class="s-hero-bar">${MAG7_BAR}<div class="s-bar-foot"><span>One token · seven stocks</span><span>Weights by market cap</span></div></div>
</div>
</section>

<section class="s-sec" id="how" aria-labelledby="how-h">
<div class="s-wrap">
<div class="s-k">How it works</div>
<h2 id="how-h">From a basket to one token in three steps</h2>
<ol class="s-steps">
<li><span class="s-n">01</span><h3>Pick the stocks</h3><p>Choose 2 to 20 tokenized stocks and set each weight, from 1%. Or start from Mag 7 at live market-cap weights.</p></li>
<li><span class="s-n">02</span><h3>Deploy in one transaction</h3><p>Name it, choose how it rebalances and its fee, and make the first buy. Your wallet signs; the index is live on Base.</p></li>
<li><span class="s-n">03</span><h3>Buy, sell or redeem</h3><p>Anyone eligible can buy the index with USDC, sell it, or redeem it for their slice of every stock in the basket.</p></li>
</ol>
</div>
</section>

<section class="s-sec s-sec-wash" aria-labelledby="feat-h">
<div class="s-wrap">
<div class="s-k">What you get</div>
<h2 id="feat-h">An index you hold yourself</h2>
<div class="s-grid">
<article class="s-card"><h3>One token, the whole basket</h3><p>Each index is an ERC-20 token whose vault holds the stocks. One buy gets you all of them at their weights.</p></article>
<article class="s-card"><h3>Mag 7 at market-cap weights</h3><p>A one-tap preset weights the seven largest US tech companies by live market cap: onchain price times shares outstanding.</p></article>
<article class="s-card"><h3>Redeem for the stocks, any time</h3><p>Swap index tokens back for your slice of every tokenized stock in the vault. It is free and works even when trading is paused.</p></article>
<article class="s-card"><h3>Your wallet, your keys</h3><p>Every transaction is prepared by the app, checked in a simulation first, and signed by you. Nothing is held for you.</p></article>
<article class="s-card"><h3>Earn as a creator</h3><p>Set your index's fee from 0.25% to 1%. Bankr keeps 40% of it; you split the rest with your index's holders.</p></article>
<article class="s-card"><h3>Profit and loss from the chain</h3><p>Portfolio shows each position at its current value, with cost basis and profit or loss read from your own trades on Base.</p></article>
</div>
</div>
</section>

<section class="s-sec" id="building" aria-labelledby="build-h">
<div class="s-wrap s-two">
<div>
<div class="s-k">What we are building</div>
<h2 id="build-h">Index investing that runs on open rails</h2>
<p>Indexes are how most people own the stock market, but they live behind brokers, borders and business hours. Tokenized stocks on Base make the building blocks programmable. Inphinity turns them into indexes anyone eligible can build, hold, move and redeem from their own wallet.</p>
<p>We started at ETHGlobal Mumbai and moved onto Bankr's index tokens on Base mainnet, so every index shares the same vault design, liquidity and rebalancing instead of a one-off contract.</p>
</div>
<div>
<ul class="s-list">
<li><b>Live</b> Build, buy, sell and redeem stock indexes on Base, with Mag 7 at market-cap weights and onchain profit and loss.</li>
<li><b>In testing</b> A native iPhone app with home-screen widgets and live price updates on the lock screen.</li>
<li><b>In development</b> Recurring buys, daily, weekly or monthly, that you can cancel any time.</li>
</ul>
</div>
</div>
</section>

<section class="s-sec s-sec-ink" aria-labelledby="rails-h">
<div class="s-wrap s-two">
<div>
<div class="s-k">Under the hood</div>
<h2 id="rails-h">Built on Bankr index tokens and tokenized stocks on Base</h2>
<p>Each index is a <a href="/learn/what-is-a-stock-index-token">Bankr index token</a>: a vault on Base that holds the basket, trades in a Uniswap v4 pool through Bankr's hook, prices its stocks with Chainlink feeds and rebalances through public auctions. The stocks themselves are <a href="/learn/tokenized-stocks-on-base">tokenized stocks on Base</a>.</p>
</div>
<ul class="s-facts">
<li><span>Network</span><b>Base mainnet</b></li>
<li><span>Basket</span><b>2 to 20 stocks, 1% or more each</b></li>
<li><span>Pay with</span><b>USDC</b></li>
<li><span>Index fee</span><b>0.25% to 1.00%, set by the creator</b></li>
<li><span>Redeem</span><b>Free, any time</b></li>
<li><span>Custody</span><b>None: your wallet signs everything</b></li>
</ul>
</div>
</section>

<section class="s-sec" id="faq" aria-labelledby="faq-h">
<div class="s-wrap s-narrow">
<div class="s-k">Questions</div>
<h2 id="faq-h">Frequently asked questions</h2>
FAQ_PLACEHOLDER
<p class="s-more">New to this? Start with <a href="/learn">the Learn guides</a>.</p>
</div>
</section>

<section class="s-sec s-final">
<div class="s-wrap s-narrow s-center">
<h2>Own the basket, not just the ticker</h2>
<p class="s-lead">Browse live stock indexes on Base, or build your own in one transaction.</p>
<div class="s-ctas s-ctas-center"><a class="s-btn s-btn-signal s-btn-lg" href="/indexes" data-cta="final-open-app">Open the app</a><a class="s-btn s-btn-lg" href="/create" data-cta="final-create">Build an index</a></div>
${NOTICE}
</div>
</section>
</main>`

// ── Learn articles ─────────────────────────────────────────────────────────────────────────────────────────────

const whatIsIndexToken: SitePage = {
  key: 'what-is', lang: 'en',
  path: '/learn/what-is-a-stock-index-token',
  title: 'What is a stock index token? | Inphinity',
  description: 'A stock index token is one ERC-20 token that holds a basket of tokenized stocks. How it works, what it costs, and how it differs from buying stocks one by one.',
  h1: 'What is a stock index token?',
  short: 'What is an index token',
  kind: 'article', eyebrow: 'Basics', published: '2026-12-10', updated: UPDATED,
  lead: 'A stock index token is a single token that holds a basket of tokenized stocks at set weights. Holding it means holding your share of the whole basket.',
  body: `<h2>One token, many stocks</h2>
<p>An index fund bundles many companies into one thing you can buy. A stock index token does the same onchain. On Inphinity, each index is an ERC-20 token on Base backed by a vault. The vault holds between 2 and 20 tokenized stocks, each at a target weight of at least 1%.</p>
${MAG7_BAR}
<p>When you buy the index token, your USDC is swapped into the basket at those weights and you receive index tokens. Your tokens are your share of everything in the vault.</p>

<h2>How the price is set</h2>
<p>An index token's value, its net asset value or NAV, is the value of the stocks in its vault divided by the number of index tokens. Stock prices come from Chainlink price feeds on Base, or from prices Bankr signs for stocks without a feed. Trades go through a Uniswap v4 pool with Bankr's hook, which prices each trade against that NAV and adds the index fee and the price impact of the trade.</p>

<h2>What you can do with it</h2>
<ul>
<li><b>Buy</b> with USDC from your own wallet.</li>
<li><b>Sell</b> back to USDC while trading is open.</li>
<li><b>Redeem</b> for your slice of every stock in the vault, at any time and for free. See <a href="/learn/redeem-index-tokens">how redeeming works</a>.</li>
<li><b>Move</b> it like any token: send it to another wallet of yours or use it in other apps on Base.</li>
</ul>

<h2>Weights and rebalancing</h2>
<p>Prices move, so weights drift. Each index chooses how it gets back to its targets: automatically every month, automatically when a weight drifts past a threshold, manually when the creator proposes new weights, or not at all. Rebalancing runs through public auctions on Base.</p>

<h2>What it costs</h2>
<p>Every index has a fee set by its creator, between 0.25% and 1.00%, paid on each buy and sell. Bankr keeps 40% of it and the creator splits the rest with the index's holders. On top of that you pay the pool's price impact and Base gas, usually a few cents. Redeeming is free.</p>

<h2>What it is not</h2>
<p>An index token is not a share in the companies it holds and gives no shareholder rights in them. It is not a regulated fund. It is not available to US persons. Its value can fall, and trading pauses when stock prices are not fresh. Read the <a href="/disclosures">disclosures</a> before you trade.</p>`,
  related: ['/learn/tokenized-stocks-on-base', '/learn/how-to-buy-a-stock-index-onchain', '/learn/index-tokens-vs-etfs'],
  faq: [
    { q: 'Is an index token the same as an ETF?', a: '<p>No. It works in a similar way, one product holding a basket, but it is a token on Base rather than a listed fund. <a href="/learn/index-tokens-vs-etfs">See the differences</a>.</p>' },
    { q: 'How many stocks can an index hold?', a: '<p>Between 2 and 20, each with a weight of at least 1%.</p>' },
  ],
}

const tokenizedStocks: SitePage = {
  key: 'tokenized', lang: 'en',
  path: '/learn/tokenized-stocks-on-base',
  title: 'Tokenized stocks on Base: how they work | Inphinity',
  description: 'Tokenized stocks are tokens on Base that track a company\'s share price. How they are priced, when they trade, who can hold them, and how indexes use them.',
  h1: 'Tokenized stocks on Base: how they work',
  short: 'Tokenized stocks on Base',
  kind: 'article', eyebrow: 'Basics', published: '2026-12-10', updated: UPDATED,
  lead: 'Tokenized stocks are tokens on the Base network that track the price of a listed company\'s shares. They are the building blocks of every Inphinity index.',
  body: `<h2>What a tokenized stock is</h2>
<p>A tokenized stock is a token whose value follows one company's share price. On Base, these tokens move like any other token: you can hold them in your wallet, send them, and use them in apps. Inphinity indexes hold Coinbase-issued tokenized stocks on Base.</p>

<h2>How they are priced</h2>
<p>Each tokenized stock an index can hold is priced by a Chainlink feed on Base, or by a price Bankr signs, following its market price during trading sessions. Indexes use these feeds to value their baskets and to price trades. When a feed has not updated recently, for example over a weekend, trading in indexes that hold that stock pauses until it does.</p>

<h2>When they trade</h2>
<p>The tokens live on a network that never closes, but their reference prices come from US markets. So buying and selling indexes follows US market sessions: open when prices are fresh, paused when they are not. Redeeming an index for its stocks does not need a price and works at any time.</p>

<h2>Who can hold them</h2>
<p>Tokenized stocks and the indexes built from them are not available to US persons, and Inphinity also blocks the United Kingdom and sanctioned countries and regions. Holding a tokenized stock is not the same as holding the company's shares; the issuer's terms say what it does and does not give you. Index tokens give no rights in the companies.</p>

<h2>Why put them in an index</h2>
<p>Buying ten tokenized stocks means ten trades, ten fees and weights you keep yourself. An index does it in one token: one buy, one balance, and rebalancing handled by the index. See <a href="/learn/what-is-a-stock-index-token">what an index token is</a>, or <a href="/learn/how-to-create-a-stock-index">build one yourself</a>.</p>

<h2>Which stocks are available</h2>
<p>The list grows as new tokenized stocks launch on Base. Each one needs a working price feed and enough pool depth before an index can hold it. The <a href="/stocks">Stocks page</a> shows the ones an index can use today, their price source and how much each pool can take.</p>`,
  related: ['/learn/what-is-a-stock-index-token', '/learn/magnificent-7-index-onchain', '/learn/how-to-buy-a-stock-index-onchain'],
}

const howToBuy: SitePage = {
  key: 'buy', lang: 'en',
  path: '/learn/how-to-buy-a-stock-index-onchain',
  title: 'How to buy a stock index onchain on Base | Inphinity',
  description: 'Step by step: get USDC and a little ETH on Base, connect your wallet, pick an index and buy it in one transaction. What you pay and what to check first.',
  h1: 'How to buy a stock index onchain',
  short: 'How to buy an index',
  kind: 'article', eyebrow: 'Guide', published: '2026-12-10', updated: UPDATED,
  lead: 'You need a wallet on Base, some USDC and a little ETH for gas. Then buying an index is one or two confirmations in your wallet.',
  body: `<h2>Before you start</h2>
<ul>
<li><b>A wallet on Base.</b> MetaMask, Rainbow, Coinbase Wallet, the Base app, or any wallet that connects through WalletConnect.</li>
<li><b>USDC on Base</b> for the buy itself.</li>
<li><b>A little ETH on Base</b> for gas. A buy usually costs a few cents.</li>
<li><b>Eligibility.</b> You must be 18 or older and not a US person, and not in the UK or a sanctioned region.</li>
</ul>
<p>If your wallet has no USDC or ETH on Base, the app shows how to get them: buying on an exchange and sending to Base, or bridging from another network.</p>

<h2>Step by step</h2>
<ol>
<li><b>Open the app</b> at <a href="/indexes">inphinity.trade/indexes</a> and connect your wallet.</li>
<li><b>Pick an index.</b> Each card shows the basket, the price per token and the last 24 hours. Open one to see its weights, fee and rebalancing.</li>
<li><b>Enter an amount in USDC.</b> The app quotes how many index tokens you get, the fee and the price impact before anything reaches your wallet.</li>
<li><b>Confirm the steps in your wallet.</b> The first time, you approve the exact USDC amount and allow the trading router to use it; then you confirm the buy. Later buys may need only the last step.</li>
<li><b>Done.</b> The index tokens arrive in your wallet. Portfolio shows the position at its current value, with profit or loss from your own trades.</li>
</ol>

<h2>What you pay</h2>
<p>The index fee, between 0.25% and 1.00%, the pool's price impact, and gas. The app refuses a trade whose total cost is more than the fee plus 1.5%, and sets a 1% minimum so a moving price cannot fill you badly.</p>

<h2>What to check first</h2>
<ul>
<li><b>Is trading open?</b> Buying and selling pause when stock prices are stale, such as on weekends. Redeeming still works.</li>
<li><b>The fee and the basket.</b> Every index shows its weights and fee before you buy.</li>
<li><b>Pool depth.</b> Large buys move the price more. The quote shows the impact before you confirm.</li>
</ul>

<h2>After you buy</h2>
<p>You can sell back to USDC while trading is open, or <a href="/learn/redeem-index-tokens">redeem for the stocks</a> at any time. If you would rather choose your own basket, <a href="/learn/how-to-create-a-stock-index">create an index</a>.</p>`,
  related: ['/learn/redeem-index-tokens', '/learn/how-to-create-a-stock-index', '/learn/what-is-a-stock-index-token'],
  faq: [
    { q: 'What is the smallest buy?', a: '<p>It depends on the index: every stock in the basket needs a minimum trade, so an index with more stocks needs a slightly bigger buy. The app shows the minimum before you type.</p>' },
    { q: 'Why does my wallet ask for more than one confirmation?', a: '<p>The first buy of a token approves the exact USDC amount and lets the trading router use it. Each step is a separate transaction your wallet signs.</p>' },
  ],
}

const howToCreate: SitePage = {
  key: 'create', lang: 'en',
  path: '/learn/how-to-create-a-stock-index',
  title: 'How to create your own stock index on Base | Inphinity',
  description: 'Build a stock index token in one transaction: pick 2 to 20 tokenized stocks, set weights, rebalancing and a fee, and make the first buy. What each choice means.',
  h1: 'How to create your own stock index',
  short: 'How to create an index',
  kind: 'article', eyebrow: 'Guide', published: '2026-12-10', updated: UPDATED,
  lead: 'Creating an index takes a few minutes and one set of wallet confirmations. You choose the basket and the rules; the index then lives on Base for anyone eligible to buy.',
  body: `<h2>1. Pick the basket</h2>
<p>Open <a href="/create">Create</a> and pick between 2 and 20 tokenized stocks. Each tile shows the stock's pool depth, the largest trade its pool takes at 2% price impact, so you can see which stocks trade easily.</p>
<p>Set each weight, from 1%, so they add up to 100%. Or start from a preset: <b>Mag 7, live market cap</b>, <b>Mag 7, equal</b>, or equal weights across your picks. See <a href="/learn/magnificent-7-index-onchain">how the Mag 7 weights are worked out</a>.</p>

<h2>2. Name it and set the rules</h2>
<ul>
<li><b>Name and ticker.</b> The ticker must be free; the app checks it as you type.</li>
<li><b>Rebalancing.</b> Automatically every month; automatically when a weight drifts past a threshold you set; manually, when you propose new weights; or off, so weights drift with prices.</li>
<li><b>Index fee.</b> 0.25%, 0.50%, 0.75% or 1.00% on every buy and sell. Bankr keeps 40% of it.</li>
<li><b>Holders' share.</b> How much of the remaining fee goes to the index's holders. You keep the rest as the creator.</li>
</ul>

<h2>3. Make the first buy</h2>
<p>Every new index starts with a first buy from its creator, currently at least $100 in USDC. Those index tokens are minted to you and locked for 24 hours. Bankr also takes a small setup amount, about $1.20.</p>

<h2>4. Review and sign</h2>
<p>The review step shows the basket, the rules, the fee split and Bankr's quote. Before your wallet opens, the app checks every transaction Bankr prepares against what you asked for and stops if anything differs. Your wallet then asks you to approve the exact USDC amount and to create the index.</p>
<p>Some wallets show a "high-risk approval" warning for the index factory contract, because it creates every index. The app explains this before the wallet opens.</p>

<h2>After it is live</h2>
<p>Your index has its own page with its basket, price and chart. Share the link; anyone eligible can buy, sell or redeem it. Your share of the fees builds up as people trade, and you claim it from Portfolio.</p>`,
  related: ['/learn/magnificent-7-index-onchain', '/learn/what-is-a-stock-index-token', '/learn/how-to-buy-a-stock-index-onchain'],
  faq: [
    { q: 'How much does it cost to create an index?', a: '<p>The first buy, currently at least $100, which becomes index tokens in your wallet, plus Bankr\'s setup amount of about $1.20 and gas.</p>' },
    { q: 'Can I change the weights later?', a: '<p>With manual rebalancing you propose new weights. With automatic modes the index returns to its targets on its own.</p>' },
  ],
}

const redeem: SitePage = {
  key: 'redeem', lang: 'en',
  path: '/learn/redeem-index-tokens',
  title: 'Redeem index tokens for the underlying stocks | Inphinity',
  description: 'Redeeming swaps your index tokens for your slice of every tokenized stock in the basket. It is free, works when trading is paused, and needs only your wallet.',
  h1: 'Redeeming index tokens for the stocks',
  short: 'Redeeming',
  kind: 'article', eyebrow: 'Guide', published: '2026-12-10', updated: UPDATED,
  lead: 'Redeeming burns your index tokens and sends you your share of every stock in the vault. It is your exit that does not depend on a market being open.',
  body: `<h2>What redeeming does</h2>
<p>An index vault holds real tokenized stocks. When you redeem, the vault burns your index tokens and transfers your proportional slice of each stock straight to your wallet. Hold 1% of the index tokens, get 1% of each stock in the vault.</p>

<h2>Why it matters</h2>
<ul>
<li><b>It is free.</b> No index fee and no price impact; you pay only gas.</li>
<li><b>It works when trading is paused.</b> Buying and selling stop when stock prices are stale, such as on weekends. Redeeming does not need a price, so it stays open.</li>
<li><b>It does not depend on any website.</b> Redeem calls the index contract directly. Inphinity can read and redeem an index straight from the contract even if Bankr's API is unavailable.</li>
</ul>

<h2>How to redeem on Inphinity</h2>
<ol>
<li>Open the index's page from <a href="/indexes">Indexes</a> or from Portfolio.</li>
<li>Choose <b>Redeem</b> and enter how many index tokens to redeem. The app previews exactly which stocks you will receive.</li>
<li>Confirm in your wallet. The stocks arrive in the same transaction.</li>
</ol>

<h2>After redeeming</h2>
<p>You hold the individual tokenized stocks in your wallet. You can keep them, send them, or sell them elsewhere on Base. Redeeming is available from every location, including where buying is blocked.</p>

<h2>Redeem or sell?</h2>
<p>Selling turns index tokens into USDC in one step but pays the fee and price impact, and only works while trading is open. Redeeming is free and always open but gives you the stocks rather than USDC.</p>`,
  related: ['/learn/what-is-a-stock-index-token', '/learn/tokenized-stocks-on-base', '/learn/how-to-buy-a-stock-index-onchain'],
}

const vsEtfs: SitePage = {
  key: 'vs-etfs', lang: 'en',
  path: '/learn/index-tokens-vs-etfs',
  title: 'Index tokens vs ETFs: what is different | Inphinity',
  description: 'Index tokens and ETFs both bundle many stocks into one product. How they differ on custody, hours, access, fees, rights and who can build one.',
  h1: 'Index tokens vs ETFs: what is different',
  short: 'Index tokens vs ETFs',
  kind: 'article', eyebrow: 'Compare', published: '2026-12-10', updated: UPDATED,
  lead: 'Both give you a basket in one product. They differ in where the basket lives, who holds it, when it trades and who can make one.',
  body: `<h2>At a glance</h2>
<div class="s-table-wrap"><table class="s-table">
<thead><tr><th scope="col"></th><th scope="col">Index token on Inphinity</th><th scope="col">ETF</th></tr></thead>
<tbody>
<tr><th scope="row">What you hold</th><td>A token in your own wallet, backed by a vault of tokenized stocks</td><td>Fund shares held through a broker</td></tr>
<tr><th scope="row">Who can make one</th><td>Anyone eligible, in one transaction</td><td>Fund managers, after regulatory approval</td></tr>
<tr><th scope="row">Trading hours</th><td>While stock prices are fresh, following US sessions; redeem any time</td><td>Exchange hours</td></tr>
<tr><th scope="row">Fees</th><td>0.25% to 1.00% per buy or sell, set by the creator; free to redeem</td><td>Yearly expense ratio plus broker costs</td></tr>
<tr><th scope="row">Exit</th><td>Sell to USDC, or redeem for the stocks yourself</td><td>Sell through a broker</td></tr>
<tr><th scope="row">Shareholder rights</th><td>None in the companies</td><td>The fund holds the shares; you hold fund shares</td></tr>
<tr><th scope="row">Regulation</th><td>Not a regulated fund; not for US persons</td><td>Regulated fund</td></tr>
</tbody></table></div>

<h2>Custody</h2>
<p>An ETF share sits in a brokerage account. An index token sits in your own wallet, and you can redeem it for the stocks in the vault without anyone's permission. That puts you in control, and also makes you responsible for your wallet's security.</p>

<h2>Building your own</h2>
<p>Launching an ETF takes a fund manager, legal work and approval. An index token on Inphinity takes a basket, a few settings and a first buy. See <a href="/learn/how-to-create-a-stock-index">how to create one</a>.</p>

<h2>Costs work differently</h2>
<p>ETFs charge a yearly percentage while you hold. Index tokens charge their fee when you buy or sell, and nothing while you hold or redeem. Which is cheaper depends on how often you trade.</p>

<h2>What to keep in mind</h2>
<p>Index tokens are new. They depend on smart contracts, price feeds and pool liquidity, and they give no rights in the underlying companies. They are not available to US persons. Read the <a href="/disclosures">disclosures</a> and start small.</p>`,
  related: ['/learn/what-is-a-stock-index-token', '/learn/redeem-index-tokens', '/learn/how-to-create-a-stock-index'],
}

const mag7: SitePage = {
  key: 'mag7', lang: 'en',
  path: '/learn/magnificent-7-index-onchain',
  title: 'Magnificent 7 index onchain, by market cap | Inphinity',
  description: 'How Inphinity weights a Mag 7 index of tokenized stocks by live market cap: onchain prices times shares outstanding from SEC filings, in one token on Base.',
  h1: 'A Magnificent 7 index onchain, weighted by market cap',
  short: 'Mag 7 index onchain',
  kind: 'article', eyebrow: 'Indexes', published: '2026-12-10', updated: UPDATED,
  lead: 'The "Magnificent 7" are the seven largest US technology companies by market value. Inphinity can build an index of their tokenized stocks weighted by live market cap.',
  body: `<h2>The seven</h2>
<p>Apple, Microsoft, Nvidia, Alphabet, Amazon, Meta and Tesla. Together they make up a large share of the US stock market's value, which is why many investors track them as one group.</p>
${MAG7_BAR}
<p class="s-caption">Example weights for illustration. Live weights change with prices.</p>

<h2>How the market-cap weights are worked out</h2>
<ol>
<li><b>Price:</b> each company's current price from its Chainlink feed on Base.</li>
<li><b>Shares outstanding:</b> from each company's latest SEC filing.</li>
<li><b>Market cap</b> = price × shares. Each company's weight is its share of the seven's total.</li>
<li><b>Rounding:</b> weights are rounded to whole basis points so they add up to exactly 100%.</li>
</ol>
<p>Because weights follow prices, a market-cap index uses manual rebalancing: you propose new live weights when you want to refresh them. An equal-weight version (<b>Mag 7, equal</b>) can rebalance automatically every month instead.</p>

<h2>Build it in one transaction</h2>
<p>In <a href="/create">Create</a>, tap <b>Mag 7, live market cap</b>. The weights fill in from the live data, you set the name, fee and first buy, and your wallet signs. See <a href="/learn/how-to-create-a-stock-index">the full create guide</a>.</p>

<h2>Or buy an existing one</h2>
<p>Some Mag 7 indexes are already live on Base. <a href="/indexes">Browse the indexes</a> and compare their weights and fees before you buy.</p>

<p class="s-notice">Listing a company does not mean it endorses or is affiliated with Inphinity, and index tokens give no rights in these companies.</p>`,
  related: ['/learn/how-to-create-a-stock-index', '/learn/tokenized-stocks-on-base', '/learn/index-tokens-vs-etfs'],
}

export const LEARN_PAGES: SitePage[] = [whatIsIndexToken, tokenizedStocks, howToBuy, howToCreate, redeem, vsEtfs, mag7]

/** The Learn hub's body: one card per guide. Shared by every language. */
export const learnHubBody = (guides: SitePage[], fallback: string) =>
  `<ul class="s-cards-list">${guides.map((p) => `<li><a class="s-card s-card-link" href="${p.path}"><span class="s-k">${p.eyebrow ?? fallback}</span><h2>${p.h1}</h2><p>${p.description}</p></a></li>`).join('')}</ul>`

export const LEARN_HUB: SitePage = {
  key: 'learn', lang: 'en',
  path: '/learn',
  title: 'Learn: stock index tokens on Base | Inphinity',
  description: 'Short guides to stock index tokens and tokenized stocks on Base: what they are, how to buy, create and redeem them, and how they compare with ETFs.',
  h1: 'Learn',
  kind: 'hub', eyebrow: 'Guides', published: '2026-12-10', updated: UPDATED,
  lead: 'Short, plain guides to index tokens and tokenized stocks on Base, and to doing things on Inphinity.',
  body: learnHubBody(LEARN_PAGES, 'Guide'),
}

export const LANDING: SitePage = {
  key: 'landing', lang: 'en',
  path: '/',
  title: 'Inphinity · Build your own index of tokenized stocks',
  description: 'Build, buy and redeem index tokens of tokenized stocks on Base, from your own wallet. One token holds the whole basket. Not available to US persons.',
  h1: 'Build your own index of tokenized stocks',
  kind: 'landing', published: '2026-12-10', updated: UPDATED,
  body: landingBody,
  faq: LANDING_FAQ,
}

/** The English pages. Every language's pages: pages.ts. */
export const PAGES: SitePage[] = [LANDING, LEARN_HUB, ...LEARN_PAGES]
