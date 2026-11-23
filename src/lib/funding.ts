/**
 * Funding and first-trade helpers with no React and no browser-only code (DECISIONS §15 and §16): what a wallet is
 * missing before it can trade, links to get funds on Base, the fee in dollars, which approval steps a buy still needs,
 * what a receipt paid out, and the share post. One module for the whole app (PRs #21 and #22 each had one; unified in
 * the 23 Nov release). Kept pure so `bun test src/lib` covers it.
 */
import { erc20Abi, formatEther, isAddressEqual, parseEventLogs, type Address, type Log } from 'viem'

// ── What's missing ──────────────────────────────────────────────────────────────────────────────────────────────
export type TradeKind = 'buy' | 'sell' | 'redeem' | 'create'

/**
 * Rough gas for one Inphinity write. A buy or sell runs one swap per basket token inside Bankr's hook, so it grows with
 * the basket. Deliberately on the high side: it only decides whether to warn before the wallet opens.
 */
export function gasUnits(kind: TradeKind, components: number, approvals = 0): bigint {
  const n = BigInt(Math.max(1, components))
  const base = kind === 'create' ? 3_000_000n + 250_000n * n
    : kind === 'redeem' ? 150_000n + 80_000n * n
    : 250_000n + 180_000n * n
  return base + 70_000n * BigInt(approvals)
}

/** Wei a wallet should hold for `gas` at `gasPrice`: twice the L2 cost (covers the L1 data fee), at least 0.000001 ETH. */
export function ethNeeded(gas: bigint, gasPrice: bigint): bigint {
  const floor = 1_000_000_000_000n // 0.000001 ETH
  const est = gas * gasPrice * 2n
  return est > floor ? est : floor
}

export type FundingNeeds = { usdc: boolean; eth: boolean }

/**
 * What the wallet lacks for a trade: USDC when it holds less than `usdcNeeded` (or none at all, before an amount is
 * typed), ETH when it holds less than `ethNeededWei`. Unknown balances count as fine, so nothing flashes while loading.
 */
export function fundingNeeds(p: { usdc?: bigint; eth?: bigint; usdcNeeded?: bigint; ethNeededWei?: bigint; needsUsdc: boolean }): FundingNeeds {
  const want = p.usdcNeeded && p.usdcNeeded > 0n ? p.usdcNeeded : 1n
  return {
    usdc: p.needsUsdc && p.usdc !== undefined && p.usdc < want,
    eth: p.eth !== undefined && p.ethNeededWei !== undefined && p.eth < p.ethNeededWei,
  }
}

/**
 * Whether low ETH should stop the submit button (DECISIONS §15/§16). A plain wallet (no code at its address) can't pay
 * the fee, so the app doesn't open a transaction that would fail. A smart account (Coinbase Smart Wallet, or an EIP-7702
 * account) may have its fees sponsored, which the app can't see, so it only warns.
 */
export const ethBlocks = (needs: FundingNeeds, smartAccount: boolean) => needs.eth && !smartAccount

/** "0.0000021" ETH, trimmed for display. */
export const ethText = (wei: bigint) => {
  const s = formatEther(wei)
  const [i, f = ''] = s.split('.')
  return f ? `${i}.${f.slice(0, 7).replace(/0+$/, '') || '0'}` : i
}

/** "about $0.04", or "less than $0.01"; undefined when the ETH price is unknown. */
export function feeUsdText(wei: bigint, ethUsd: number | undefined): string | undefined {
  if (!ethUsd || !Number.isFinite(ethUsd)) return undefined
  const usd = (Number(wei) / 1e18) * ethUsd
  return usd < 0.01 ? 'less than $0.01' : `about $${usd.toFixed(2)}`
}

/** Chainlink ETH / USD on Base (description() checked onchain 23 Nov 2026), for showing the fee in dollars. */
export const ETH_USD_FEED = '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70' as const

// ── Getting funds ───────────────────────────────────────────────────────────────────────────────────────────────
/** Base's own guide to getting funds onto Base. */
export const BASE_GET_FUNDS_URL = 'https://docs.base.org/get-started/get-funds'
/** Base's own page of routes onto Base (Coinbase withdrawals, the standard bridge via Superbridge/Brid.gg, CCTP). */
export const BASE_BRIDGE_URL = 'https://docs.base.org/base-chain/network-information/ecosystem-bridges'
/** Coinbase's general guide to buying USDC, used when no Onramp app id is configured. */
export const COINBASE_BUY_USDC_URL = 'https://www.coinbase.com/how-to-buy/usdc'
export const COINBASE_BUY_ETH_URL = 'https://www.coinbase.com/how-to-buy/ethereum'

/**
 * Coinbase Onramp for `address` on Base, preset to `asset`, when a CDP Onramp app id is configured; otherwise
 * Coinbase's general "how to buy" page for that asset. See .env.example (VITE_ONRAMP_APP_ID).
 */
export function onrampUrl(address: Address | undefined, appId: string | undefined, asset: 'USDC' | 'ETH' = 'USDC'): string {
  const id = appId?.trim()
  if (!id || !address) return asset === 'ETH' ? COINBASE_BUY_ETH_URL : COINBASE_BUY_USDC_URL
  const q = new URLSearchParams({
    appId: id,
    addresses: JSON.stringify({ [address]: ['base'] }),
    assets: JSON.stringify([asset]),
    defaultAsset: asset,
    defaultNetwork: 'base',
  })
  return `https://pay.coinbase.com/buy/select-asset?${q}`
}

// ── Approval steps ──────────────────────────────────────────────────────────────────────────────────────────────
/** Permit2 allowances for the router shorter than this are renewed before a trade. */
export const PERMIT2_MIN_LIFETIME = 120
/** How long a new Permit2 allowance for the router lasts. */
export const PERMIT2_LIFETIME = 1800

/**
 * Which approvals a Universal Router trade of `amount` still needs: an ERC-20 approval to Permit2 if the allowance is
 * short, and a Permit2 allowance for the router if it is short or expires within two minutes.
 */
export function approvalsNeeded(p: { erc20Allowance: bigint; permit2Amount: bigint; permit2Expiration: number; amount: bigint; now: number }) {
  return {
    approve: p.erc20Allowance < p.amount,
    permit2: p.permit2Amount < p.amount || p.permit2Expiration < p.now + PERMIT2_MIN_LIFETIME,
  }
}

// ── Batching (EIP-5792) ─────────────────────────────────────────────────────────────────────────────────────────
/**
 * True when the wallet says it can run a batch of calls atomically on `chainId` right now (`atomic.status` "supported",
 * or the older `atomicBatch.supported`). "ready" (an EOA that would first have to upgrade to a smart account) is not
 * used: that upgrade is the wallet's own prompt and a bigger ask than a first trade.
 */
export function canBatch(capabilities: unknown, chainId: number): boolean {
  const c = (capabilities as Record<number, { atomic?: { status?: string }; atomicBatch?: { supported?: boolean } }> | undefined)?.[chainId]
  return c?.atomic?.status === 'supported' || c?.atomicBatch?.supported === true
}

// ── Receipts ────────────────────────────────────────────────────────────────────────────────────────────────────
/** Sum of `token` transferred to `to` in `logs` (what a trade paid out). */
export function received(logs: readonly Log[], token: Address, to: Address): bigint {
  return parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: logs as Log[], strict: false })
    .filter((l) => isAddressEqual(l.address, token) && l.args.to && isAddressEqual(l.args.to, to))
    .reduce((s, l) => s + (l.args.value ?? 0n), 0n)
}

// ── Sharing ─────────────────────────────────────────────────────────────────────────────────────────────────────
export type ShareChannel = 'x' | 'farcaster'

/** Share links always point at production (AGENTS.md: inphinity.trade in share links), even from staging or a preview. */
export const SHARE_ORIGIN = 'https://inphinity.trade'

/** Index page link with `?ref=<channel>-<id>`: `id` is a random per-browser tag, never the wallet address. */
export const shareLink = (origin: string, index: Address, channel: ShareChannel, id: string) =>
  `${origin.replace(/\/+$/, '')}/index/${index}?ref=${channel}-${id}`

/**
 * The prefilled post: what the user did, in plain words. No prices, returns or endorsements, and the availability
 * notice, because the post travels without the app's disclosures.
 */
export function shareText(kind: TradeKind, symbol: string, stocks: number): string {
  const what = `${symbol}, an index of ${stocks} tokenized stock${stocks === 1 ? '' : 's'} on Base`
  const lead = kind === 'create' ? `I just created ${what}, on Inphinity.`
    : kind === 'buy' ? `I just bought ${what}, on Inphinity.`
    : `Have a look at ${what}, on Inphinity.`
  return `${lead} Not available in the US or the UK.`
}

/** Inphinity's account on X. The X composer adds "via @inphinitytrade" to the post, so it mentions the account. */
export const X_HANDLE = 'inphinitytrade'

export function shareIntent(channel: ShareChannel, text: string, link: string): string {
  if (channel === 'x') return `https://x.com/intent/post?${new URLSearchParams({ text, url: link, via: X_HANDLE })}`
  const q = new URLSearchParams({ text })
  q.append('embeds[]', link)
  return `https://farcaster.xyz/~/compose?${q}`
}
