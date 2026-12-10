/**
 * The words on the stock and index pages (DECISIONS §53), per language. The pages are built from live data, so the
 * words are templates. Rules (AGENTS.md): no endorsement by any company, Coinbase, Base or Bankr; no rights in the
 * companies; no advice or recommendation of any index; not for US persons. Plain text unless a name ends in `Html`
 * (those may hold the `<a>` links they are given; everything passed in is already escaped).
 *
 * Titles and descriptions are lists of candidates, longest first: the page uses the first title of at most 60
 * characters and the first description of 70–160, so long company or index names still fit.
 */

export type GuideLinks = { buy: string; create: string; redeem: string; tokenized: string; whatIs: string }

export type MarketText = {
  // ── A tokenized stock ──
  stockTitle: (s: { short: string; ticker: string }) => string[]
  stockDesc: (s: { short: string; ticker: string; n: number }) => string[]
  stockH1: (s: { short: string; ticker: string }) => string
  stockEyebrow: string
  stockLead: (s: { name: string; symbol: string }) => string
  stockFacts: { token: string; network: string; priceSource: string; price: string; depth: string; trading: string; contract: string }
  sourceChainlink: string
  sourceSigned: string
  sourceOther: string
  depthValue: (usd: string) => string
  tradingValue: string
  heldByH: (short: string) => string
  heldByNone: (ticker: string) => string
  stockHowH: (short: string) => string
  stockHowHtml: (s: { ticker: string; symbol: string }, l: GuideLinks) => string
  otherStocksH: string
  stockNotice: (s: { name: string; symbol: string }) => string
  buildWith: (ticker: string) => string

  // ── A stock index ──
  indexTitle: (i: { name: string; symbol: string }) => string[]
  indexDesc: (i: { symbol: string; n: number; tickers: string }) => string[]
  indexH1: (i: { name: string; n: number }) => string
  indexEyebrow: string
  indexLead: (i: { symbol: string; tickers: string }) => string
  openInApp: (symbol: string) => string
  buildOwn: string
  basketH: string
  barLabel: (symbol: string) => string
  factsH: string
  indexFacts: { price: string; change: string; strength: string; volume: string; fee: string; rebalancing: string; created: string; creator: string; contract: string; trading: string }
  feeValue: (f: { fee: string; bankr: string; creator: string; holders: string }) => string
  rebalanceOff: string
  rebalanceManual: string
  rebalanceMonthly: string
  rebalanceDrift: (drift: string) => string
  tradingOpen: string
  tradingPaused: string
  notAvailable: string
  indexHowH: (symbol: string) => string
  indexHowHtml: (i: { symbol: string }, l: GuideLinks) => string
  otherIndexesH: string
  indexNotice: string

  // ── Tables ──
  th: { stock: string; ticker: string; source: string; heldBy: string; index: string; stocks: string; weight: string; target: string; current: string; price: string; change: string }
  indexCount: (n: number) => string

  // ── The two lists ──
  stocksHubTitle: string
  stocksHubDesc: string
  stocksHubH1: string
  stocksHubLeadHtml: (l: GuideLinks) => string
  indexesHubTitle: string
  indexesHubDesc: string
  indexesHubH1: string
  indexesHubLeadHtml: (l: GuideLinks) => string
  noIndexes: string

  /** Under the data on every page. */
  dataNote: (asOf: string) => string
}

export const MARKET_EN: MarketText = {
  stockTitle: ({ short, ticker }) => [
    `${short} (${ticker}) tokenized stock on Base | Inphinity`,
    `${ticker} tokenized stock on Base | Inphinity`,
    `${ticker} tokenized stock | Inphinity`,
  ],
  stockDesc: ({ short, ticker, n }) => [
    n > 0
      ? `${short} (${ticker}) as a tokenized stock on Base: its price source, pool depth and the ${n === 1 ? 'index that holds' : `${n} indexes that hold`} it. Buy it inside an index token.`
      : `${short} (${ticker}) as a tokenized stock on Base: its price source and pool depth, and how to hold it inside an index token from your own wallet.`,
    `${ticker} as a tokenized stock on Base: price source, pool depth and the index tokens that hold it, from your own wallet.`,
    `${ticker} as a tokenized stock on Base, and the index tokens that hold it.`,
  ],
  stockH1: ({ short, ticker }) => `${short} (${ticker}) tokenized stock on Base`,
  stockEyebrow: 'Tokenized stock',
  stockLead: ({ name, symbol }) => `${symbol} is a token on Base whose value follows the share price of ${name}. On Inphinity you hold it inside an index token, with other stocks, from your own wallet.`,
  stockFacts: { token: 'Token', network: 'Network', priceSource: 'Price source', price: 'Last price', depth: 'Pool depth', trading: 'Trading', contract: 'Contract' },
  sourceChainlink: 'Chainlink price feed on Base',
  sourceSigned: 'Price signed by Bankr',
  sourceOther: 'Bankr',
  depthValue: (usd) => `${usd} at 2% price impact`,
  tradingValue: 'Follows US market sessions; paused when prices are stale',
  heldByH: (short) => `Indexes that hold ${short}`,
  heldByNone: (ticker) => `No live index holds ${ticker} yet. You can build one with it in a single transaction.`,
  stockHowH: (short) => `How to get ${short} in your wallet on Inphinity`,
  stockHowHtml: ({ ticker, symbol }, l) => `<ul>
<li><b>Buy an index that holds ${ticker}.</b> One token gives you its share of every stock in the basket. See <a href="${l.buy}">how to buy an index</a>.</li>
<li><b>Build your own index with ${ticker}</b>, at the weight you choose, in one transaction. See <a href="${l.create}">how to create an index</a>.</li>
<li><b>Redeem an index</b> to receive its stocks, ${symbol} included, straight to your wallet. See <a href="${l.redeem}">how redeeming works</a>.</li>
</ul>`,
  otherStocksH: 'Other tokenized stocks on Base',
  stockNotice: ({ name, symbol }) => `${name} is not affiliated with and does not endorse Inphinity. Neither ${symbol} nor index tokens give rights in ${name}. Not available to US persons. Nothing here is an offer or advice.`,
  buildWith: (ticker) => `Build an index with ${ticker}`,

  indexTitle: ({ name, symbol }) => [
    ...(name !== symbol ? [`${name} (${symbol}) stock index on Base | Inphinity`] : []),
    `${symbol} stock index token on Base | Inphinity`,
    `${symbol} index token | Inphinity`,
  ],
  indexDesc: ({ symbol, n, tickers }) => [
    `${symbol} is an index token on Base holding ${n} tokenized stocks: ${tickers}. See its weights, fee, rebalancing and price, and buy or redeem it.`,
    `${symbol} is an index token on Base holding ${n} tokenized stocks. See its weights, fee, rebalancing and price, and buy or redeem it.`,
    `An index token on Base holding ${n} tokenized stocks: weights, fee, rebalancing and price.`,
  ],
  indexH1: ({ name, n }) => `${name}: an index of ${n} tokenized stocks`,
  indexEyebrow: 'Stock index token',
  indexLead: ({ symbol, tickers }) => `${symbol} is an index token on Base whose vault holds ${tickers}. One token holds the whole basket; buy, sell or redeem it from your own wallet.`,
  openInApp: (symbol) => `Open ${symbol} in the app`,
  buildOwn: 'Build your own',
  basketH: 'The basket',
  barLabel: (symbol) => `${symbol} target weights`,
  factsH: 'Key facts',
  indexFacts: { price: 'Price per token', change: '24h change', strength: 'Trade size at 2% impact', volume: '24h volume', fee: 'Fee', rebalancing: 'Rebalancing', created: 'Created', creator: 'Creator', contract: 'Contract', trading: 'Trading' },
  feeValue: ({ fee, bankr, creator, holders }) => `${fee} per buy or sell (Bankr ${bankr}, creator ${creator}, holders ${holders})`,
  rebalanceOff: 'Off: weights drift with prices',
  rebalanceManual: 'Manual: when the creator proposes new weights',
  rebalanceMonthly: 'Automatic, every month',
  rebalanceDrift: (drift) => `Automatic, when a weight drifts by ${drift}`,
  tradingOpen: 'Open',
  tradingPaused: 'Paused until stock prices are fresh; redeeming still works',
  notAvailable: 'Not available',
  indexHowH: (symbol) => `How to buy, sell or redeem ${symbol}`,
  indexHowHtml: ({ symbol }, l) => `<p>Open ${symbol} in the app, connect a wallet on Base and pay with USDC: the app quotes the fee and price impact before your wallet signs. Sell back to USDC while trading is open, or redeem for the stocks at any time. Step by step: <a href="${l.buy}">how to buy an index</a> and <a href="${l.redeem}">how redeeming works</a>. New to this? Start with <a href="${l.whatIs}">what an index token is</a>.</p>`,
  otherIndexesH: 'Other stock indexes on Base',
  indexNotice: 'This index was created by an independent creator; Inphinity does not review or recommend indexes. The listed companies are not affiliated with and do not endorse it, and index tokens give no rights in them. Not available to US persons. Nothing here is an offer or advice.',

  th: { stock: 'Stock', ticker: 'Ticker', source: 'Price source', heldBy: 'Held by', index: 'Index', stocks: 'Stocks', weight: 'Weight', target: 'Target', current: 'Current', price: 'Price', change: '24h' },
  indexCount: (n) => (n === 1 ? '1 index' : `${n} indexes`),

  stocksHubTitle: 'Tokenized stocks on Base: the full list | Inphinity',
  stocksHubDesc: 'Every tokenized stock an Inphinity index can hold on Base, with its price source, pool depth and the index tokens that hold it.',
  stocksHubH1: 'Tokenized stocks on Base',
  stocksHubLeadHtml: (l) => `Every tokenized stock an index on Inphinity can hold, with where its price comes from and which indexes hold it. New here? Read <a href="${l.tokenized}">how tokenized stocks on Base work</a>.`,
  indexesHubTitle: 'Stock index tokens on Base: live list | Inphinity',
  indexesHubDesc: 'Every live stock index token on Base you can buy on Inphinity: its basket, price per token and 24-hour change, with links to the details.',
  indexesHubH1: 'Stock index tokens on Base',
  indexesHubLeadHtml: (l) => `Every live index of tokenized stocks on Base, built by its creator and held in your own wallet. Compare baskets and fees, or <a href="${l.create}">build your own</a>.`,
  noIndexes: 'No live stock index right now.',

  dataNote: (asOf) => `Data from Bankr's API and onchain price feeds, as of ${asOf} UTC. Prices can be delayed.`,
}
