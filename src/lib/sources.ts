/**
 * Free, primary news sources for the Feed (DECISIONS §10):
 * - SEC EDGAR filings (8-K first, plus 10-Q/10-K cover events) for each company in the Bankr stock universe.
 * - Official company newsroom RSS/Atom feeds where they exist.
 *
 * Only metadata, links and a short text excerpt (for the summariser) are read; the excerpt is never stored.
 * Server-only (api/cron/ingest.ts, scripts). No browser-only code here.
 *
 * SEC fair access (https://www.sec.gov/os/accessing-edgar-data): a User-Agent naming the requester and a contact,
 * at most 10 requests per second. The contact comes from the `SEC_CONTACT` env var; it is never hardcoded.
 */
import { UNIVERSE } from './mandate.js'

export const BANKR_COMPONENTS_URL = 'https://api.bankr.bot/indexes/components?chain=base&kind=stocks'
export const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json'

/** One company Inphinity can put in an index, with its SEC identity when known. */
export type Company = { symbol: string; ticker: string; name: string; cik?: number }

/** A raw item from a source, before dedupe, tagging and summarising. */
export type RawItem = {
  /** Stable id: `sec:<accession>` or `rss:<url>`. */
  id: string
  kind: 'sec' | 'newsroom'
  /** Bankr symbol of the company the source belongs to (the filer, or the newsroom's owner). */
  symbol: string
  sourceName: string
  url: string
  title: string
  publishedAt: string
  /** SEC only. */
  form?: string
  accession?: string
  items?: string[]
  primaryDocument?: string
  /** A short excerpt the summariser reads. Never stored. */
  excerpt?: string
}

/**
 * CIKs checked against SEC's company_tickers.json on 17 Nov 2026. Used when that file can't be fetched, and to
 * spot a ticker SEC maps differently (the live file wins).
 */
export const KNOWN_CIKS: Record<string, number> = {
  AAPL: 320193, AMZN: 1018724, GOOGL: 1652044, META: 1326801, MSFT: 789019, MSTR: 1050446,
  MU: 723125, NVDA: 1045810, PLTR: 1321655, SNDK: 2023554, SPCX: 1181412, TSLA: 1318605,
}

/**
 * Official newsroom feeds, by SEC ticker. Each was fetched on 17 Nov 2026 and returned current items. Companies
 * without a working public feed (Amazon, Micron, Palantir, Tesla, Strategy, Sandisk, SpaceX) rely on their 8-Ks.
 */
export const NEWSROOM_FEEDS: Record<string, { name: string; url: string }[]> = {
  NVDA: [{ name: 'NVIDIA Newsroom', url: 'https://nvidianews.nvidia.com/releases.xml' }],
  MSFT: [{ name: 'Microsoft Source', url: 'https://news.microsoft.com/source/feed/' }],
  AAPL: [{ name: 'Apple Newsroom', url: 'https://www.apple.com/newsroom/rss-feed.rss' }],
  META: [{ name: 'Meta Newsroom', url: 'https://about.fb.com/feed/' }],
  GOOGL: [{ name: 'Google: The Keyword', url: 'https://blog.google/rss/' }],
}

/** 8-K items that are paperwork on their own: a filing with only these is skipped. */
const ROUTINE_ITEMS = new Set(['9.01'])
/** Plain names for 8-K items, for headlines and the summariser. */
export const ITEM_NAMES: Record<string, string> = {
  '1.01': 'Material agreement', '1.02': 'End of a material agreement', '1.05': 'Cybersecurity incident',
  '2.01': 'Acquisition or disposal completed', '2.02': 'Results of operations', '2.03': 'New debt obligation',
  '2.05': 'Exit or restructuring costs', '2.06': 'Impairment', '3.02': 'Unregistered share sale',
  '5.02': 'Director or officer change', '5.03': 'Bylaws or charter change', '5.07': 'Shareholder vote results',
  '7.01': 'Regulation FD disclosure', '8.01': 'Other events', '9.01': 'Exhibits',
}

export type Fetcher = typeof fetch

/** Returns a wait() that resolves when the next request may start, so no more than `perSecond` start per second. */
export function pacer(perSecond: number): () => Promise<void> {
  const gap = Math.ceil(1000 / perSecond)
  let next = 0
  return async () => {
    const now = Date.now()
    const at = Math.max(now, next)
    next = at + gap
    if (at > now) await new Promise((r) => setTimeout(r, at - now))
  }
}

/** A fetch that waits its turn on a pacer first. */
export function rateLimited(fetcher: Fetcher, perSecond: number): Fetcher {
  const wait = pacer(perSecond)
  return (async (input: Parameters<Fetcher>[0], init?: Parameters<Fetcher>[1]) => {
    await wait()
    return fetcher(input, init)
  }) as Fetcher
}

/** The User-Agent SEC asks for, from the SEC_CONTACT env var. Throws when it is missing. */
export function secUserAgent(contact: string | undefined): string {
  const c = contact?.trim()
  if (!c) throw new Error('SEC_CONTACT is not set')
  return `Inphinity feed (${c})`
}

// ── Universe ─────────────────────────────────────────────────────────────────────────────────────────────────────

type BankrComponent = { symbol: string; name: string; isStock: boolean; eligible: boolean }

/** The stocks a Bankr index on Base can hold now, falling back to UNIVERSE when the API fails. */
export async function loadUniverse(fetcher: Fetcher): Promise<{ companies: Company[]; live: boolean }> {
  try {
    const res = await fetcher(BANKR_COMPONENTS_URL, { signal: AbortSignal.timeout(8_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const { components } = (await res.json()) as { components: BankrComponent[] }
    const out = components.filter((c) => c.isStock && c.eligible).map((c) => ({ symbol: c.symbol, ticker: toTicker(c.symbol), name: cleanName(c.name) }))
    if (out.length) return { companies: out, live: true }
  } catch { /* fall back below */ }
  return { companies: UNIVERSE.map((u) => ({ ...u, ticker: toTicker(u.symbol) })), live: false }
}

/** Bankr symbols are the ticker plus a `c` (Coinbase): NVDAc → NVDA. */
export const toTicker = (symbol: string) => symbol.replace(/c$/, '').toUpperCase()
/** "Apple Inc." → "Apple", for questions and headlines. */
export const cleanName = (n: string) => n.replace(/,?\s+(Inc\.?|Corp(oration)?\.?|Corp|Holdings|Platforms,? Inc\.?|Company|Co\.)$/i, '').trim() || n

/** Maps tickers to CIKs with SEC's company_tickers.json; KNOWN_CIKS when SEC can't be reached. */
export async function resolveCiks(companies: Company[], sec: Fetcher, ua: string): Promise<Company[]> {
  let map: Record<string, number> = { ...KNOWN_CIKS }
  try {
    const res = await sec(SEC_TICKERS_URL, { headers: { 'user-agent': ua }, signal: AbortSignal.timeout(10_000) })
    if (res.ok) {
      const rows = Object.values((await res.json()) as Record<string, { cik_str: number; ticker: string }>)
      map = { ...map, ...Object.fromEntries(rows.map((r) => [r.ticker.toUpperCase(), r.cik_str])) }
    }
  } catch { /* KNOWN_CIKS */ }
  return companies.map((c) => ({ ...c, cik: map[c.ticker] }))
}

// ── SEC EDGAR ────────────────────────────────────────────────────────────────────────────────────────────────────

type Submissions = {
  filings: { recent: { accessionNumber: string[]; acceptanceDateTime: string[]; form: string[]; items: string[]; primaryDocument: string[]; reportDate: string[] } }
}

export const FORMS = new Set(['8-K', '10-Q', '10-K'])
const pad = (cik: number) => String(cik).padStart(10, '0')
export const archiveUrl = (cik: number, accession: string, file: string) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}/${file}`
export const filingIndexUrl = (cik: number, accession: string) => archiveUrl(cik, accession, `${accession}-index.htm`)

/** Recent 8-K, 10-Q and 10-K filings by one company accepted after `since`. Metadata only (one request). */
export async function secFilings(c: Company, since: Date, sec: Fetcher, ua: string): Promise<RawItem[]> {
  if (!c.cik) return []
  const res = await sec(`https://data.sec.gov/submissions/CIK${pad(c.cik)}.json`, { headers: { 'user-agent': ua }, signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`SEC submissions ${c.ticker} HTTP ${res.status}`)
  return parseSubmissions((await res.json()) as Submissions, c, since)
}

export function parseSubmissions(s: Submissions, c: Company, since: Date): RawItem[] {
  const r = s.filings.recent
  const out: RawItem[] = []
  for (let i = 0; i < r.accessionNumber.length; i++) {
    const form = r.form[i]
    if (!FORMS.has(form)) continue
    const at = new Date(r.acceptanceDateTime[i])
    if (!(at > since)) continue
    const items = (r.items[i] ?? '').split(',').map((x) => x.trim()).filter(Boolean)
    if (form === '8-K' && items.length && items.every((x) => ROUTINE_ITEMS.has(x))) continue
    const acc = r.accessionNumber[i]
    const what = form === '8-K'
      ? items.filter((x) => !ROUTINE_ITEMS.has(x)).map((x) => ITEM_NAMES[x] ?? `Item ${x}`).join(', ') || 'current report'
      : form === '10-Q' ? `quarterly report for the period to ${r.reportDate[i]}` : `annual report for the year to ${r.reportDate[i]}`
    out.push({
      id: `sec:${acc}`, kind: 'sec', symbol: c.symbol, sourceName: `SEC EDGAR · ${form}`, form, accession: acc, items,
      url: filingIndexUrl(c.cik!, acc), title: `${c.name} files ${form}: ${what}`, publishedAt: at.toISOString(),
      primaryDocument: r.primaryDocument[i],
    })
  }
  return out
}

/** HTML → plain text: drops scripts, styles and the inline-XBRL header, collapses whitespace. */
export function htmlText(html: string): string {
  return decodeEntities(
    html.replace(/<(script|style|ix:header)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' '),
  ).replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' }
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** The part of an 8-K worth reading: from the first "Item x.xx" heading, without the signature block. */
export function filingBody(text: string): string {
  const start = text.search(/\bItem\s+\d\.\d{2}\b/i)
  const body = start >= 0 ? text.slice(start) : text
  const end = body.search(/\bSIGNATURES?\b|Pursuant to the requirements of the Securities Exchange Act/)
  return (end > 0 ? body.slice(0, end) : body).trim()
}

/** The press release (EX-99.1) of an 8-K, if it has one, from the filing index page. */
export function exhibit99(indexHtml: string): string | undefined {
  const rows = indexHtml.split(/<tr\b/i)
  for (const row of rows) {
    if (!/>\s*EX-99(\.1)?\s*</i.test(row)) continue
    const href = row.match(/href="(\/Archives\/edgar\/data\/[^"]+\.htm)"/i)?.[1]
    if (href) return `https://www.sec.gov${href}`
  }
  return undefined
}

const EXCERPT_CHARS = 6_000

/**
 * Reads up to EXCERPT_CHARS of an 8-K (the items, then the press release) for the summariser. 10-Q and 10-K
 * filings are not read: their stories are summarised from metadata only (cheap; their numbers are in the 8-K).
 * At most three SEC requests per filing.
 */
export async function secExcerpt(item: RawItem, cik: number, sec: Fetcher, ua: string): Promise<string> {
  const doc = item.primaryDocument
  if (item.form !== '8-K' || !doc || !item.accession) return ''
  const get = async (url: string) => {
    const res = await sec(url, { headers: { 'user-agent': ua }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`SEC ${res.status} ${url}`)
    return res.text()
  }
  let text = filingBody(htmlText(await get(archiveUrl(cik, item.accession, doc))))
  if (text.length < EXCERPT_CHARS) {
    try {
      const ex = exhibit99(await get(item.url))
      if (ex) text += `\n\nPress release (Exhibit 99.1):\n${htmlText(await get(ex))}`
    } catch { /* the 8-K text alone is enough */ }
  }
  return text.slice(0, EXCERPT_CHARS)
}

// ── Newsroom RSS / Atom ──────────────────────────────────────────────────────────────────────────────────────────

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'))
  return m ? decodeEntities(m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')).trim() : undefined
}

/** Parses RSS 2.0 `<item>` or Atom `<entry>` elements into title, link, date and a text snippet. */
export function parseFeed(xml: string): { title: string; url: string; publishedAt: string; snippet: string }[] {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? []
  const out: { title: string; url: string; publishedAt: string; snippet: string }[] = []
  for (const b of blocks) {
    const title = htmlText(tag(b, 'title') ?? '')
    // RSS <link>url</link>; Atom <link href="url"/> (the first one that is not an enclosure).
    const url = (tag(b, 'link') || b.match(/<link\b(?![^>]*rel="enclosure")[^>]*href="([^"]+)"/i)?.[1] || '').trim()
    const date = tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated') ?? tag(b, 'dc:date')
    const at = date ? new Date(date) : null
    const snippet = htmlText(tag(b, 'description') ?? tag(b, 'summary') ?? tag(b, 'content') ?? tag(b, 'content:encoded') ?? '').slice(0, 1_500)
    if (!title || !/^https?:\/\//.test(url) || !at || Number.isNaN(at.getTime())) continue
    out.push({ title, url: canonicalUrl(url), publishedAt: at.toISOString(), snippet })
  }
  return out
}

/** Drops tracking parameters and fragments so the same story has one id. */
export function canonicalUrl(u: string): string {
  try {
    const url = new URL(u)
    url.hash = ''
    for (const k of [...url.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_)/i.test(k)) url.searchParams.delete(k)
    return url.toString()
  } catch { return u }
}

/** Items from one company's newsroom feeds published after `since`. */
export async function newsroomItems(c: Company, since: Date, fetcher: Fetcher): Promise<RawItem[]> {
  const out: RawItem[] = []
  for (const f of NEWSROOM_FEEDS[c.ticker] ?? []) {
    const res = await fetcher(f.url, { headers: { 'user-agent': 'Inphinity feed (+https://base.inphinity.trade)', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`${f.name} HTTP ${res.status}`)
    for (const e of parseFeed(await res.text())) {
      if (!(new Date(e.publishedAt) > since)) continue
      out.push({ id: `rss:${e.url}`, kind: 'newsroom', symbol: c.symbol, sourceName: f.name, url: e.url, title: e.title, publishedAt: e.publishedAt, excerpt: e.snippet })
    }
  }
  return out
}
