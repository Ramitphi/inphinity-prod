/**
 * Community coins (DECISIONS §13): each index room can have one coin, launched by the index's creator from their own
 * wallet on Inphinity's launchpad (Bankr's Launch SDK, `@bankr/launch-sdk`), and priced in the index token, so every
 * buy of the coin is paid in the index. Shared by the browser and the server (`src/lib/community-server.ts`,
 * `api/community/authorize.ts`, `api/coin-metadata.ts`, the `coin` action of `api/rooms.ts`): no browser-only code
 * and no Vite env here.
 */
import { encodeAbiParameters, getAddress, isAddress, keccak256, type Address, type Hex } from 'viem'
import type { VolumeSplit } from '@bankr/launch-sdk'
import type { IndexDetail, PoolKey } from './bankr.js'

/** Production host for links people open (AGENTS.md: inphinity.trade redirects to www). */
export const SITE = 'https://inphinity.trade'
/**
 * Where new metadata links point. This is the host that serves the app directly, because a coin's link is fixed for
 * good and some indexers don't follow redirects. Production even from previews, so a link never dies with one.
 */
export const METADATA_ORIGIN = 'https://www.inphinity.trade'
/** Our hosts: production (apex and www) and staging. A metadata link on any of them is ours. */
export const OUR_ORIGINS = ['https://inphinity.trade', 'https://www.inphinity.trade', 'https://base.inphinity.trade'] as const

// ── Launchpad config ─────────────────────────────────────────────────────────────────────────────────────────────
/**
 * A launchpad id from an env var (`COMMUNITY_LAUNCHPAD_ID`, `VITE_COMMUNITY_LAUNCHPAD_ID`), or null when it is unset
 * or not a positive whole number. Pad 0 is Bankr's own and never ours. Null keeps community coins switched off.
 */
export function parseLaunchpadId(v: string | undefined | null): bigint | null {
  const s = v?.trim()
  if (!s || !/^\d{1,19}$/.test(s)) return null
  const id = BigInt(s)
  return id > 0n && id < 2n ** 64n ? id : null
}

/** What the launchpad setup script sets (scripts/community-launchpad.ts). The UI uses these only for copy. */
export const COIN_FEE_PIPS = 10_000 // 1% per trade
export const SNIPE_START_PIPS = 500_000 // opens at 50%
export const SNIPE_DECAY_SECS = 20 // falls to 1% over 20 seconds
export const PAYEE_SHARE_BPS = 2_000 // Inphinity's payee: 20% of what is left after Bankr's cut
export const COIN_SUPPLY = 1_000_000_000 // whole tokens

// ── Opening value ────────────────────────────────────────────────────────────────────────────────────────────────
/** The coin's whole-supply value at launch, in USD, unless the creator changes it. */
export const DEFAULT_OPENING_USD = 10_000
export const MIN_OPENING_USD = 1_000
export const MAX_OPENING_USD = 1_000_000

/**
 * `startFdv` for the SDK: the whole supply's opening value in the index's base units (18 decimals), from a USD value
 * and the index's NAV per share (`IndexLens.navUsdE18(index)[2]`, USD with 18 decimals). Rounds to the cent first.
 * Throws when the NAV is missing (an incomplete NAV reads as 0) or the value is not a positive number.
 */
export function startFdvFor(usd: number, navPerShareE18: bigint): bigint {
  if (!Number.isFinite(usd) || usd <= 0) throw new Error('The opening value must be a positive number of dollars.')
  if (navPerShareE18 <= 0n) throw new Error("The index's NAV is not available right now, so the opening price can't be set. Try again shortly.")
  const cents = BigInt(Math.round(usd * 100))
  // cents × 1e16 = USD with 18 decimals; ÷ (USD per share, 18 decimals) × 1e18 = shares with 18 decimals
  return (cents * 10n ** 34n) / navPerShareE18
}

// ── Name, symbol, description ────────────────────────────────────────────────────────────────────────────────────
export const MAX_NAME = 100
export const MAX_SYMBOL = 20
export const MAX_DESCRIPTION = 280

/** `<SYMBOL>C`: the index symbol in capitals, letters and digits only, with a C, at most 20 characters. */
export const defaultCoinSymbol = (indexSymbol: string) => `${indexSymbol.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_SYMBOL - 1)}C`
export const defaultCoinName = (d: Pick<IndexDetail, 'name' | 'symbol'>) => `${(d.name || d.symbol).trim()} Community`.slice(0, MAX_NAME)

export const cleanText = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
const chars = (s: string) => [...s].length

export type CoinForm = { name: string; symbol: string; description: string }

/** Why the form can't launch, or null. Expects `cleanText`ed values. */
export function coinFormProblem(f: CoinForm): string | null {
  if (!f.name) return 'Give the coin a name.'
  if (chars(f.name) > MAX_NAME) return `The name is at most ${MAX_NAME} characters.`
  if (!/^[A-Za-z0-9]{1,20}$/.test(f.symbol)) return 'The symbol is 1 to 20 letters or digits.'
  if (chars(f.description) > MAX_DESCRIPTION) return `The description is at most ${MAX_DESCRIPTION} characters.`
  return null
}

// ── Metadata ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** The SDK's limit on `metadataUri`. */
export const MAX_METADATA_URI_BYTES = 2048

/**
 * The coin's `metadataUri`: Inphinity's metadata route with the index and the form in the query. The link is fixed at
 * launch (no metadata admin), so what it says can never change, and the server checks it names this index and the
 * launch's own name and symbol before approving.
 */
export function metadataUri(index: Address, f: CoinForm): string {
  const q = new URLSearchParams({ index: getAddress(index), name: f.name, symbol: f.symbol })
  if (f.description) q.set('description', f.description)
  return `${METADATA_ORIGIN}/api/coin-metadata?${q}`
}

/** The query of a metadata link, or null when it isn't one of ours. */
export function parseMetadataUri(uri: string): { index: Address; name: string; symbol: string; description: string } | null {
  let u: URL
  try { u = new URL(uri) } catch { return null }
  if (!(OUR_ORIGINS as readonly string[]).includes(u.origin) || u.pathname !== '/api/coin-metadata') return null
  return parseMetadataQuery(u.searchParams)
}

export function parseMetadataQuery(q: URLSearchParams): { index: Address; name: string; symbol: string; description: string } | null {
  const index = q.get('index') ?? ''
  if (!isAddress(index, { strict: false })) return null
  const f = { name: cleanText(q.get('name') ?? ''), symbol: cleanText(q.get('symbol') ?? ''), description: cleanText(q.get('description') ?? '') }
  if (coinFormProblem(f)) return null
  return { index: getAddress(index), ...f }
}

export type CoinMetadata = { name: string; symbol: string; description: string; image: string; external_url: string }

/** The metadata JSON Bankr's fields name (configuration.md "Metadata"). The creator's words come first, labelled. */
export function coinMetadata(d: Pick<IndexDetail, 'address' | 'symbol' | 'name'>, f: { name: string; symbol: string; description: string }): CoinMetadata {
  const index = getAddress(d.address)
  const page = `${SITE}/index/${index}`
  const lines = [
    ...(f.description ? [`From the coin's creator: ${f.description}`] : []),
    `The community coin of the ${d.symbol} room on Inphinity, priced in ${d.symbol} (${index}), the Bankr index token "${d.name}".`,
    `Launched by the index's creator from their own wallet, not by Inphinity. It gives no rights in the index, its basket or any company.`,
    `Room: ${page}`,
    'Not available to US persons. Not advice.',
  ]
  return { name: f.name, symbol: f.symbol, description: lines.join('\n\n'), image: `${SITE}/favicon.svg`, external_url: page }
}

// ── Index-pairing safety (Bankr's rules for index-paired launches, docs: index-paired-launches) ─────────────────────
export const MIN_STRENGTH_USD = 100
export const MIN_INDEX_AGE_MS = 60 * 60_000
/** NAV older than this counts as stale even when Bankr doesn't flag it. */
export const MAX_NAV_AGE_MS = 15 * 60_000

const BAD_STATE = /paus|unpriced|stale|halt|frozen|delist/i

/**
 * Why an index can't be a coin's quote right now, in plain words; empty when it can. Copies the checks Bankr's own app
 * makes before an index-paired launch that Inphinity can make from the API and one read: Strength at least $100, no
 * paused or unpriced token, buys and sells open, not pass-gated, a fresh NAV, the current index version, created at
 * least an hour ago. (Bankr also runs a test buy and a 3%-steadiness check; Inphinity doesn't.)
 */
export function pairingProblems(d: IndexDetail, now: number, opts: { passRequired?: boolean } = {}): string[] {
  const out: string[] = []
  if (!(d.strengthUsd >= MIN_STRENGTH_USD)) out.push(`its Strength is $${Math.floor(d.strengthUsd || 0)}, under the $${MIN_STRENGTH_USD} floor`)
  for (const c of d.components.filter((x) => x.lifecycle === 'active')) {
    if (BAD_STATE.test(c.state)) out.push(`${c.symbol} is ${c.state.replace(/_/g, ' ')}`)
    else if (!(c.priceUsd > 0)) out.push(`${c.symbol} has no price`)
  }
  if (d.status.buysBlocked) out.push(`buys are paused (${d.status.buysBlocked})`)
  if (d.status.sellsBlocked) out.push(`sells are paused (${d.status.sellsBlocked})`)
  if (opts.passRequired) out.push('buying it needs a Bankr pass')
  const navAge = now - Date.parse(d.navAsOf)
  if (d.status.navStale || !(navAge <= MAX_NAV_AGE_MS)) out.push('its NAV is not fresh')
  if ((d as { previousVersion?: unknown }).previousVersion === true) out.push('it runs on an older index version')
  const age = now - Date.parse(d.createdAt)
  if (!(age >= MIN_INDEX_AGE_MS)) {
    const mins = Math.max(1, Math.ceil((MIN_INDEX_AGE_MS - (Number.isFinite(age) ? age : 0)) / 60_000))
    out.push(`it was created less than an hour ago (try again in about ${mins} min)`)
  }
  return out
}

// ── The coin's pool ──────────────────────────────────────────────────────────────────────────────────────────────
/** Every Bankr launch pool: the hook takes the whole fee (dynamic-fee flag) on a 200-tick grid (the SDK's economics). */
export const LAUNCH_POOL_FEE = 0x800000
export const LAUNCH_TICK_SPACING = 200

/** The coin's Uniswap v4 pool key, from what `launchInfo` reports. */
export function coinPoolKey(c: { address: Address; quote: Address; hook: Address; tokenIsCurrency0: boolean }): PoolKey {
  const [currency0, currency1] = c.tokenIsCurrency0 ? [c.address, c.quote] : [c.quote, c.address]
  return { currency0: getAddress(currency0), currency1: getAddress(currency1), fee: LAUNCH_POOL_FEE, tickSpacing: LAUNCH_TICK_SPACING, hooks: getAddress(c.hook) }
}

/** Uniswap v4's PoolId: keccak256(abi.encode(key)). The browser checks it against the stored pool id before quoting. */
export const poolIdOf = (k: PoolKey): Hex => keccak256(encodeAbiParameters(
  [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
  [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
))

// ── The fee split in words ───────────────────────────────────────────────────────────────────────────────────────
const pipsPct = (pips: number) => {
  const p = pips / 10_000
  return `${p.toLocaleString('en-US', { maximumFractionDigits: p < 0.1 ? 3 : 2 })}%`
}

/** One line per party, from `client.plan(…).volumeSplit` (pips of each trade). Parties with nothing are left out. */
export function splitLines(s: VolumeSplit, quoteSymbol: string): { who: string; pct: string }[] {
  const payees = s.payees.reduce((a, p) => a + p.pips, 0)
  const holders = s.holdersBnkrPips + s.creatorHoldersPips
  return [
    { who: 'You, the coin creator (fee recipient)', pips: s.creatorPips },
    { who: "The coin's holders", pips: holders },
    { who: "Inphinity (the launchpad's payee)", pips: payees },
    { who: 'Bankr', pips: s.bankrPips },
    { who: 'Referrers', pips: s.referrerPips },
    { who: 'Locked liquidity (auto-LP)', pips: s.autoLpPips },
    { who: 'Buyback and burn', pips: s.buybackPips },
  ].filter((r) => r.pips > 0).map((r) => ({ who: r.who, pct: `${pipsPct(r.pips)} of each trade, in ${quoteSymbol}` }))
}

export const feeText = (pips: number) => pipsPct(pips)
