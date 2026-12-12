/**
 * llms.txt and llms-full.txt (DECISIONS §52): a plain-text map of the site for AI assistants and AI search
 * (https://llmstxt.org). Generated from the same page data as the HTML, so it never says something the site doesn't.
 * llms.txt lists the pages; llms-full.txt is the English pages' full text as Markdown.
 */
import type { SitePage } from './content.js'
import { LANGS, LOCALE, pathOf } from './i18n.js'
import { BY_LANG } from './pages.js'
import { CANONICAL, canonicalOf, esc, faqHtml, stripTags, X_URL } from './render.js'

const abs = (href: string) => (href.startsWith('/') ? `${CANONICAL}${href}` : href)

/** The site's HTML to Markdown: headings, paragraphs, lists, links, bold, tables. Enough for these pages, not general. */
export function toMarkdown(html: string): string {
  let s = html
    .replace(/<div class="s-bar" role="img" aria-label="([^"]*)">[\s\S]*?<\/div>/g, '\n\n($1)\n\n')
    .replace(/<span class="s-n">\d+<\/span>/g, '')
    .replace(/<li>\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>\s*<\/li>/g, '<li><b>$1</b>: $2</li>')
    .replace(/<\/span><b>/g, '</span>: <b>')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, (_, href: string, text: string) => `[${stripTags(text)}](${abs(href)})`)
    .replace(/<(b|strong)>([\s\S]*?)<\/\1>/g, '**$2**')
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/g, '\n\n# $1\n\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/g, '\n\n## $1\n\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/g, '\n\n### $1\n\n')
    .replace(/<summary>([\s\S]*?)<\/summary>/g, '\n\n### $1\n\n')
    .replace(/<tr>([\s\S]*?)<\/tr>/g, (_, row: string) => `\n| ${[...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => stripTags(c[1]) || ' ').join(' | ')} |`)
    .replace(/<\/thead>/g, '\n| --- | --- | --- |')
  // Numbered lists: number each item of every <ol>; plain lists get dashes.
  s = s.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/g, (_, items: string) => {
    let n = 0
    return `\n\n${items.replace(/<li>([\s\S]*?)<\/li>/g, (_m, t: string) => `${++n}. ${t.trim()}\n`)}\n`
  })
  s = s.replace(/<li>([\s\S]*?)<\/li>/g, (_, t: string) => `- ${t.trim()}\n`)
    .replace(/<\/?(p|div|section|article|ul|aside|details|main|header|table|tbody|nav)[^>]*>/g, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  return s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\|\n\s*\n(?=\|)/g, '|\n') // table rows sit on consecutive lines
    .replace(/\n{3,}/g, '\n\n').trim()
}

function pageMarkdown(p: SitePage): string {
  if (p.kind === 'landing') return toMarkdown(p.body.replace('FAQ_PLACEHOLDER', faqHtml(p.faq ?? [])))
  const faq = p.faq?.length ? `<h2>Frequently asked questions</h2>${faqHtml(p.faq)}` : ''
  return toMarkdown(`<h1>${esc(p.h1)}</h1>${p.lead ? `<p>${p.lead}</p>` : ''}${p.body}${faq}`)
}

const ABOUT = `> Inphinity is a web app on Base for building, buying, selling and redeeming index tokens of tokenized stocks from your own wallet. Each index is a Bankr index token: one ERC-20 token whose vault holds 2 to 20 tokenized stocks at set weights. Not available to US persons, or in the UK and sanctioned regions. Nothing here is an offer or advice; index tokens give no rights in the listed companies; Inphinity is not affiliated with or endorsed by Coinbase, Base, Bankr or the companies.`

const FACTS = `Key facts:

- Network: Base mainnet. Pay with USDC; gas in ETH on Base.
- An index holds 2 to 20 tokenized stocks, each weighted 1% or more.
- Index fee: 0.25% to 1.00% per buy or sell, set by the creator; Bankr keeps 40% of it. Inphinity adds no fee of its own.
- Redeeming index tokens for the underlying tokenized stocks is free and works at any time, including when trading is paused.
- Buying and selling run while stock prices are fresh (following US market sessions) and pause otherwise, such as on weekends.
- Creating an index takes one set of wallet confirmations and a first buy of at least $100, locked for 24 hours, plus a setup amount of about $1.20.
- Rebalancing: monthly, on drift past a threshold, manual, or off.
- Non-custodial: the app prepares and simulates each transaction; the user's wallet signs it.`

/** /llms.txt */
export function llmsTxt(): string {
  const en = BY_LANG.en
  const link = (p: SitePage) => `- [${p.h1}](${canonicalOf(p.path)}): ${p.description}`
  return `# Inphinity

${ABOUT}

${FACTS}

## Guides

${[en.LEARN_HUB, ...en.LEARN_PAGES].map(link).join('\n')}

## App

- [Home](${CANONICAL}/): what Inphinity is, how it works, and answers to common questions
- [Indexes](${CANONICAL}/indexes): every live index, with its basket, price and 24-hour change
- [Create an index](${CANONICAL}/create): build a stock index token in one transaction
- [Stocks](${CANONICAL}/stocks): the tokenized stocks an index can hold, with price source and pool depth
- [Tokenized stocks on Base](${CANONICAL}/tokenized-stocks): a page per tokenized stock: price source, pool depth and the indexes that hold it
- [Stock index tokens on Base](${CANONICAL}/stock-indexes): a page per live index: basket, weights, fee, rebalancing and price
- [Disclosures](${CANONICAL}/disclosures): eligibility, risks and terms
- [X / @inphinitytrade](${X_URL})

## Other languages

${LANGS.filter((l) => l !== 'en').map((l) => `- [${LOCALE[l].name}](${canonicalOf(pathOf(l, 'landing'))}): home; guides at ${canonicalOf(pathOf(l, 'learn'))}`).join('\n')}

## Optional

- [Full text of every English page](${CANONICAL}/llms-full.txt)
`
}

/** /llms-full.txt: the English pages' full text. */
export function llmsFullTxt(): string {
  const en = BY_LANG.en
  return `# Inphinity: full text

${ABOUT}

${FACTS}

${[en.LANDING, ...en.LEARN_PAGES].map((p) => `---\n\nSource: ${canonicalOf(p.path)}\n\n${pageMarkdown(p)}`).join('\n\n')}
`
}
