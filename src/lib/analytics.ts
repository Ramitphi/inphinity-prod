/**
 * Product analytics on Vercel Web Analytics (DECISIONS §35): page views come from `<Analytics />` in main.tsx; this
 * file is the one catalogue of custom events and the only place that calls `track`. No browser-only code beyond the
 * optional `track` it is given, so it is unit-tested.
 *
 * Rules (kept by `clean`, tested in analytics.test.ts):
 * - **No personal data.** Never a wallet address, transaction hash, email or exact amount. Any value that looks like
 *   an address or a hash is dropped. Amounts go in as a bucket (`usdBucket`). Index tickers and addresses of public
 *   index contracts are fine as `index` (a ticker, never an address).
 * - **Flat and short.** Vercel takes strings, numbers, booleans and null, each at most 255 characters, and on the Pro
 *   plan **two properties per event** (eight with Web Analytics Plus). Each event lists its properties in order of
 *   importance; `MAX_PROPS` keeps the first ones, so raising the plan only needs `VITE_ANALYTICS_PROPS=8`.
 * - **Names are snake_case `area_action`**, past tense for outcomes: `trade_completed`, `create_failed`.
 */

export type Props = Record<string, string | number | boolean | null | undefined>

/** Every custom event and its properties, most important first. */
export const EVENTS = {
  // Wallet and eligibility
  wallet_connected: ['connector', 'kind'], // kind: smart (contract wallet) | plain
  wallet_disconnected: [],
  login_chooser_opened: ['where'], // the Log in chooser (DECISIONS §58) opened; where: header | trade | recurring | create | redeem | profile | other
  login_option_chosen: ['option'], // the Log in chooser (DECISIONS §58): option email | wallet
  login_chooser_dismissed: ['how'], // closed without choosing; how: escape | scrim | cancel
  email_login_started: [], // "Log in with email" clicked (DECISIONS §57); success is wallet_connected with connector Email
  email_login_failed: ['reason'], // the email login ended without a wallet; reason: closed (Privy's window closed) | rejected | network | other
  email_suffix_missing: [], // an email-wallet transaction landed without the Builder Code at the end (DECISIONS §57)
  wallet_wait_hint_shown: ['wallet'], // a WalletConnect step waited 20 s with no answer (DECISIONS §41)
  eligibility_confirmed: ['action'], // action: buy | create
  location_blocked: ['action', 'country'],

  // Trading on an index page (side: buy | sell | redeem)
  trade_side_selected: ['side', 'index'],
  quick_amount_used: ['amount', 'index'],
  trade_started: ['side', 'index'],
  trade_completed: ['side', 'usd'],
  trade_failed: ['side', 'reason'],
  trade_cancelled: ['side', 'step'],

  // Creating an index
  create_preset_used: ['preset'],
  create_step_reached: ['step'],
  create_started: ['stocks', 'fee'],
  create_completed: ['stocks', 'usd'],
  create_failed: ['reason', 'step'],
  create_cancelled: ['step'],

  // Redeem from the onchain fallback, creator fees
  redeem_started: ['index'],
  redeem_completed: ['index'],
  redeem_failed: ['reason'],
  // Profile (DECISIONS §59): sending funds out of the connected wallet. asset: usdc | index
  withdraw_started: ['asset'],
  withdraw_completed: ['asset', 'usd'],
  withdraw_failed: ['asset', 'reason'],
  withdraw_cancelled: ['asset', 'step'],
  withdraw_asset_selected: ['asset'], // Send out's token picker
  withdraw_max_used: ['asset'],
  wallet_exported: [], // the email wallet's Export wallet button
  profile_address_copied: ['where'], // Copy address on Profile; where: account | receive
  profile_logout_clicked: ['wallet'], // Log out / Disconnect on Profile; wallet: email | other
  fees_claim_started: ['usd'],
  fees_claim_completed: ['usd'],
  fees_claim_failed: ['reason'],

  // Recurring buys (src/components/Recurring.tsx). freq: daily | weekly | monthly; usd: bucketed amount per buy;
  // where: index (the index page's box) | portfolio
  recurring_freq_selected: ['freq', 'where'], // where: setup | edit
  recurring_started: ['freq', 'usd', 'index'],
  recurring_completed: ['freq', 'usd', 'index'],
  recurring_failed: ['reason', 'step', 'freq'],
  recurring_cancelled: ['step', 'freq'], // the user rejected a setup step in the wallet
  recurring_cancel_started: ['action', 'index'], // action: cancel | remove (an ended plan)
  recurring_plan_cancelled: ['action', 'index'],
  recurring_cancel_failed: ['reason', 'step', 'action'], // reason rejected = the user said no in the wallet
  recurring_edit_opened: ['where'],
  recurring_edit_started: ['freq', 'usd', 'index'],
  recurring_plan_edited: ['freq', 'usd', 'index'],
  recurring_edit_failed: ['reason', 'step', 'freq'], // reason rejected = the user said no in the wallet
  recurring_turn_on_clicked: ['where'], // "Turn on" for a plan whose keeper registration failed
  recurring_turn_on_failed: ['reason'],
  recurring_history_opened: ['where', 'buys'], // buys: how many buys the plan has made

  // Funding and sharing
  funding_needed: ['need', 'action'], // need: usdc | eth | both
  funding_link_clicked: ['to', 'action'], // to: onramp | bridge | guide
  share_clicked: ['channel', 'kind'],

  // Feed
  feed_tab_viewed: ['tab'],
  feed_move_clicked: ['move', 'tab'], // move: buy | create | fix
  feed_rules_changed: ['rule'],

  // Marketing site (landing + Learn, DECISIONS §51): which call to action, on which page
  site_cta_clicked: ['cta', 'page'],
} as const satisfies Record<string, readonly string[]>

export type EventName = keyof typeof EVENTS

/** Properties per event on the current plan: 2 on Pro, 8 with Web Analytics Plus (`VITE_ANALYTICS_PROPS=8`). */
export const MAX_PROPS = (() => {
  const n = Number((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_ANALYTICS_PROPS)
  return Number.isInteger(n) && n >= 1 && n <= 8 ? n : 2
})()

const ADDRESS_OR_HASH = /0x[0-9a-fA-F]{40,}/
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/

/**
 * The properties Vercel will receive: only the event's declared keys, in its order, at most `max`; values that are
 * empty, too long, or look like an address, a hash or an email are dropped.
 */
export function clean(name: EventName, props: Props = {}, max = MAX_PROPS): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  for (const key of EVENTS[name] as readonly string[]) {
    if (Object.keys(out).length >= max) break
    const v = props[key]
    if (v === undefined || v === null || v === '') continue
    if (typeof v === 'number') { if (Number.isFinite(v)) out[key] = v; continue }
    if (typeof v === 'boolean') { out[key] = v; continue }
    const s = String(v).trim()
    if (!s || s.length > 255 || ADDRESS_OR_HASH.test(s) || EMAIL.test(s)) continue
    out[key] = s
  }
  return out
}

/** A dollar amount as a coarse bucket, so no exact amounts are collected. */
export function usdBucket(usd: number | undefined | null): string | undefined {
  if (usd === undefined || usd === null || !Number.isFinite(usd) || usd < 0) return undefined
  if (usd < 10) return '<10'
  if (usd < 50) return '10-50'
  if (usd < 100) return '50-100'
  if (usd < 250) return '100-250'
  if (usd < 1000) return '250-1k'
  if (usd < 10_000) return '1k-10k'
  return '10k+'
}

/** Why a wallet step failed, as a short category (the friendly message stays in the app). */
export function failureReason(err: unknown): 'rejected' | 'reverted' | 'funds' | 'network' | 'chain' | 'other' {
  const e = err as { name?: string; code?: number; shortMessage?: string; message?: string; cause?: unknown } | null
  const text = `${e?.name ?? ''} ${e?.shortMessage ?? ''} ${e?.message ?? ''} ${(e?.cause as { name?: string } | undefined)?.name ?? ''}`.toLowerCase()
  if (e?.code === 4001 || /userrejected|user rejected|user denied|rejected the request|cancel/.test(text)) return 'rejected'
  if (/insufficient|exceeds balance|not enough/.test(text)) return 'funds'
  if (/chain mismatch|switch chain|unsupported chain|wrong network/.test(text)) return 'chain'
  if (/revert|execution reverted|contractfunctionexecution/.test(text)) return 'reverted'
  if (/fetch|network|timeout|timed out|http request failed|rpc/.test(text)) return 'network'
  return 'other'
}

/** Page-view URLs without query strings (amounts, referral tags), keeping only `?ref=` share tags' channel. */
export function cleanUrl(url: string): string {
  try {
    const u = new URL(url)
    const ref = u.searchParams.get('ref')
    u.search = ''
    u.hash = ''
    const channel = ref?.split('-')[0]
    if (channel && /^(x|farcaster)$/.test(channel)) u.searchParams.set('ref', channel)
    return u.toString()
  } catch { return url }
}

type Sender = (name: string, props: Record<string, string | number | boolean>) => void
let sender: Sender | null = null

/** Wires the real `track` from `@vercel/analytics` (main.tsx). Until then, and in tests, events go nowhere. */
export function setSender(s: Sender | null) { sender = s }

/** Sends one custom event. Never throws: analytics must not break a trade. */
export function track(name: EventName, props?: Props) {
  try { sender?.(name, clean(name, props)) } catch { /* ignore */ }
}

/** Properties as strings, dropping empty ones: OneDollarStats accepts only string values (onedollarstats.ts). */
export function toStringProps(props: Record<string, string | number | boolean | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(props)) if (v !== null && v !== undefined) out[k] = String(v)
  return out
}
