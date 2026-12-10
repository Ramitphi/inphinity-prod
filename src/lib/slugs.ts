/**
 * Readable URL names for the stock and index pages (DECISIONS §53): `/tokenized-stocks/nvda`, `/stock-indexes/csuite`.
 * Shared by the pages (src/site/market.ts) and the crawler preview of the app's `/index/0x…` (src/lib/og.ts), which
 * points search engines at the readable page. No imports: middleware loads this on the Edge runtime.
 */

/** Bankr's stock symbols end in a lower-case `c` (NVDAc); people know the ticker (NVDA). */
export const tickerOf = (symbol: string) => symbol.replace(/c$/, '')

/** `NVDAc` → `nvda`. */
export const stockSlug = (symbol: string) => slugify(tickerOf(symbol))

/** `CSUITE` → `csuite`, `Space & AI` → `space-ai`. Index tickers are unique on Bankr, so the slug is too. */
export const indexSlug = (symbol: string) => slugify(symbol)

export function slugify(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}
