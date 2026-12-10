/**
 * The data behind the stock and index pages (DECISIONS §53), read from Bankr's public API on the server: every
 * tokenized stock an index can hold, every live stock index with its basket, and which indexes hold which stock.
 * Plain data, no HTML; src/site/market.ts turns it into pages.
 */
import type { EligibleComponent, IndexDetail, IndexSummary } from '../lib/bankr.js'
import { indexSlug, stockSlug, tickerOf } from '../lib/slugs.js'

export type MarketStock = {
  slug: string
  /** NVDA */
  ticker: string
  /** NVDAc, the token's symbol on Base */
  symbol: string
  /** NVIDIA Corporation */
  name: string
  /** NVIDIA: the name people use, without "Inc.", "Corporation" and the like */
  short: string
  address: string
  priceSource: 'chainlink' | 'signed' | 'other'
  /** The largest trade its pool takes at 2% price impact, in USD. */
  depth2PctUsd: number | null
  /** From any index that holds it; null when none does. */
  priceUsd: number | null
  /** Indexes holding it, largest weight first. */
  heldBy: { slug: string; weightBps: number }[]
}

export type MarketIndex = {
  slug: string
  address: string
  symbol: string
  name: string
  /** Price per index token (NAV per share), USD. */
  navPerShareUsd: number | null
  /** Value of everything in the vault, USD. */
  navUsd: number | null
  change24hPct: number | null
  /** The largest trade the basket takes at 2% price impact, USD (the app's "Strength"). */
  strengthUsd: number
  vol24hUsd: number
  feeBps: number
  fees: { bankrBps: number; creatorBps: number; holdersBps: number }
  rebalance: { mode: 'off' | 'manual' | 'auto'; rule: string; driftBps: number }
  createdAt: string
  creator: string
  tradingPaused: boolean
  components: { ticker: string; symbol: string; name: string; stockSlug: string | null; targetBps: number; currentBps: number }[]
  /** Too small to be worth a search result: shown, but `noindex` and left out of the sitemap. */
  thin: boolean
}

export type Market = { stocks: MarketStock[]; indexes: MarketIndex[]; asOf: string }

export type MarketSource = {
  listIndexes: () => Promise<IndexSummary[]>
  getIndex: (address: string) => Promise<IndexDetail>
  components: () => Promise<EligibleComponent[]>
}

/** Below this much in the vault an index is a test or abandoned; its page carries `noindex`. */
export const THIN_INDEX_USD = 50

const SUFFIX = /,?\s+(Inc\.?|Incorporated|Corporation|Corp\.?|Co\.?|Company|Ltd\.?|Limited|plc|PLC|N\.V\.|S\.A\.|Holdings?|Platforms|Technologies|Technology)$/
/** Names people use that the legal name doesn't give. */
const KNOWN: Record<string, string> = { SPCX: 'SpaceX', GOOGL: 'Google', GOOG: 'Google' }

/** "NVIDIA Corporation" → "NVIDIA", "Meta Platforms Inc." → "Meta", "Amazon.com Inc." → "Amazon". */
export function shortName(name: string, ticker = ''): string {
  if (KNOWN[ticker]) return KNOWN[ticker]
  let s = name.trim()
  for (let i = 0; i < 3; i++) s = s.replace(SUFFIX, '').trim()
  s = s.replace(/\.com$/i, '')
  return s || name
}

export async function loadMarket(src: MarketSource, now = new Date()): Promise<Market> {
  const [summaries, eligible] = await Promise.all([src.listIndexes(), src.components()])
  const details = (await Promise.allSettled(summaries.map((s) => src.getIndex(s.address))))
    .map((r, i) => (r.status === 'fulfilled' ? { s: summaries[i], d: r.value } : null))
    .filter((x): x is { s: IndexSummary; d: IndexDetail } => !!x)

  const stocks = new Map<string, MarketStock>()
  const addStock = (c: { symbol: string; name: string; address: string; priceSource: string; depth2PctUsd: number | null }) => {
    const slug = stockSlug(c.symbol)
    if (!slug || stocks.has(slug)) return
    stocks.set(slug, {
      slug, ticker: tickerOf(c.symbol), symbol: c.symbol, name: c.name, short: shortName(c.name, tickerOf(c.symbol)), address: c.address,
      priceSource: c.priceSource === 'chainlink' ? 'chainlink' : c.priceSource === 'signed' ? 'signed' : 'other',
      depth2PctUsd: c.depth2PctUsd, priceUsd: null, heldBy: [],
    })
  }
  for (const c of eligible.filter((x) => x.isStock)) addStock(c)
  for (const { d } of details) for (const c of d.components.filter((x) => x.isStock)) addStock(c)

  const seen = new Set<string>()
  const indexes: MarketIndex[] = []
  for (const { s, d } of details.sort((a, b) => b.s.strengthUsd - a.s.strengthUsd)) {
    const slug = indexSlug(d.symbol)
    if (!slug || seen.has(slug)) continue // an index needs a usable name for its URL; on a clash the stronger one keeps it
    seen.add(slug)
    const components = d.components.filter((c) => c.targetBps > 0).sort((a, b) => b.targetBps - a.targetBps).map((c) => {
      const st = c.isStock ? stocks.get(stockSlug(c.symbol)) : undefined
      if (st) {
        st.heldBy.push({ slug, weightBps: c.targetBps })
        if (st.priceUsd == null && c.priceUsd != null) st.priceUsd = c.priceUsd
      }
      return { ticker: tickerOf(c.symbol), symbol: c.symbol, name: c.name, stockSlug: st?.slug ?? null, targetBps: c.targetBps, currentBps: c.currentBps }
    })
    indexes.push({
      slug, address: d.address.toLowerCase(), symbol: d.symbol, name: d.name || d.symbol,
      navPerShareUsd: d.navPerShareUsd, navUsd: d.navUsd, change24hPct: d.change24hPct ?? s.change24hPct,
      strengthUsd: s.strengthUsd, vol24hUsd: s.vol24hUsd, feeBps: d.feeBps,
      fees: { bankrBps: d.fees.bankrBps, creatorBps: d.fees.creatorBps, holdersBps: d.fees.holdersBps },
      rebalance: { mode: d.rebalance.mode, rule: d.rebalance.rule, driftBps: d.rebalance.driftBps },
      createdAt: d.createdAt, creator: d.creator, tradingPaused: s.tradingPaused, components,
      thin: d.navUsd == null || d.navUsd < THIN_INDEX_USD,
    })
  }
  for (const st of stocks.values()) st.heldBy.sort((a, b) => b.weightBps - a.weightBps)
  return { stocks: [...stocks.values()].sort((a, b) => a.ticker.localeCompare(b.ticker)), indexes, asOf: now.toISOString() }
}
