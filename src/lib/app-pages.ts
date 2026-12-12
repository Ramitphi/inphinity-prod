/**
 * The app's own pages for search engines (DECISIONS §55). The app is one shell (app.html) drawn in the browser, so
 * without this every app route had the landing page's title, no description of its own and no canonical: six copies
 * of one page to Google. At build time each route below gets its own copy of the shell (`<route>/index.html`, routed
 * by vercel.json) with its title, description, canonical and share tags; the app sets the same title on navigation
 * (`pageTitle` in og.ts), so the rendered page agrees with the HTML.
 *
 * No imports: vite.config.ts, the app and the tests all read it.
 */

export type AppPage = {
  title: string
  description: string
  /** Where search engines should send this page's ranking: itself, or a readable page with the same content. */
  canonical: string
  /** False: shown to people, kept out of search (wallet-specific or internal pages). */
  index: boolean
}

const ORIGIN = 'https://www.inphinity.trade'

export const APP_PAGES: Record<string, AppPage> = {
  '/indexes': {
    title: 'Inphinity app: buy, sell and redeem stock index tokens',
    description: 'Browse live indexes of tokenized stocks on Base, compare baskets, prices and fees, and buy, sell or redeem them from your own wallet. Not for US persons.',
    canonical: `${ORIGIN}/indexes`, index: true,
  },
  '/create': {
    title: 'Create a stock index token on Base | Inphinity',
    description: 'Pick 2 to 20 tokenized stocks, set their weights, rebalancing and fee, and launch your own index token on Base in one transaction from your wallet.',
    canonical: `${ORIGIN}/create`, index: true,
  },
  '/feed': {
    title: 'Stock news for index ideas | Inphinity',
    description: 'Company news from official sources, tagged by the tokenized stock it concerns, to follow the companies behind your index. Not advice.',
    canonical: `${ORIGIN}/feed`, index: true,
  },
  '/disclosures': {
    title: 'Disclosures: eligibility, risks and terms | Inphinity',
    description: 'Who can use Inphinity, what index tokens and tokenized stocks are and are not, the risks, fees and the regions where buying is not available.',
    canonical: `${ORIGIN}/disclosures`, index: true,
  },
  // The app's live list of stocks; the readable list at /tokenized-stocks (DECISIONS §53) ranks for it.
  '/stocks': {
    title: 'Tokenized stocks: live prices and pool depth | Inphinity',
    description: 'The tokenized stocks an Inphinity index can hold on Base, with their price source and how large a trade each pool takes, live in the app.',
    canonical: `${ORIGIN}/tokenized-stocks`, index: true,
  },
  '/portfolio': {
    title: 'Portfolio | Inphinity',
    description: 'Your index tokens on Base at their current value, with cost basis and profit or loss from your own trades. Connect a wallet to see it.',
    canonical: `${ORIGIN}/portfolio`, index: false,
  },
  '/profile': {
    title: 'Profile | Inphinity',
    description: 'Your wallet on Inphinity: its address, how to add USDC on Base, and how to send funds out.',
    canonical: `${ORIGIN}/profile`, index: false,
  },
  '/analytics': {
    title: 'Analytics | Inphinity',
    description: 'Trades, volume and wallets through Inphinity and across Bankr stock indexes on Base, from onchain data.',
    canonical: `${ORIGIN}/analytics`, index: false,
  },
}

/** The paths that belong in the sitemap: indexable and their own canonical. */
export const SITEMAP_APP_PATHS = Object.entries(APP_PAGES).filter(([p, m]) => m.index && m.canonical === `${ORIGIN}${p}`).map(([p]) => p)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** app.html with one route's head: title, description, canonical, robots and share tags. Throws if a tag is missing. */
export function appShell(html: string, path: string): string {
  const m = APP_PAGES[path]
  if (!m) throw new Error(`no app page ${path}`)
  const t = esc(m.title)
  const d = esc(m.description)
  const share = `https://inphinity.trade${path}`
  const swaps: [RegExp, string][] = [
    [/<title>[^<]*<\/title>/, `<title>${t}</title>`],
    [/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${d}" />\n    <link rel="canonical" href="${esc(m.canonical)}" />\n    <meta name="robots" content="${m.index ? 'index, follow' : 'noindex, follow'}" />`],
    [/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${share}" />`],
    [/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${t}" />`],
    [/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${d}" />`],
    [/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${t}" />`],
    [/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${d}" />`],
  ]
  let out = html
  for (const [re, to] of swaps) {
    if (!re.test(out)) throw new Error(`app.html has no ${re.source}`)
    out = out.replace(re, to)
  }
  return out
}

/** Where a route's shell is written in dist/: `/create` → create/index.html. */
export const appShellFile = (path: string) => `${path.slice(1)}/index.html`
