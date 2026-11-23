/**
 * How much ETH a wallet needs on Base for the next step's network fee, and links for getting USDC or ETH onto Base.
 * No browser-only code, so tests can import it.
 */

/** The next step a wallet takes, for its gas estimate. */
export type Step = 'approve' | 'buy' | 'sell' | 'redeem' | 'create'

/**
 * Generous gas limits per step (a Bankr swap runs every basket leg in one transaction; creating an index deploys it).
 * Over-estimating only makes the warning show a little early.
 */
export const GAS_UNITS: Record<Step, bigint> = {
  approve: 70_000n, buy: 2_000_000n, sell: 2_000_000n, redeem: 1_000_000n, create: 8_000_000n,
}

/** Used when the gas price isn't known yet: about 0.00005 ETH. */
export const FALLBACK_NEED_WEI = 50_000_000_000_000n
/** Allowance for Base's L1 data fee, which the L2 gas price doesn't include. */
const L1_FEE_WEI = 5_000_000_000_000n

/** ETH (in wei) to have for `step`: gas price × gas limit with 50% headroom, plus the L1 data fee allowance. */
export function gasNeedWei(step: Step, gasPrice: bigint | undefined): bigint {
  if (!gasPrice || gasPrice <= 0n) return FALLBACK_NEED_WEI
  return (gasPrice * GAS_UNITS[step] * 3n) / 2n + L1_FEE_WEI
}

/** "about $0.04", or "less than $0.01"; undefined when the ETH price is unknown. */
export function feeUsdText(wei: bigint, ethUsd: number | undefined): string | undefined {
  if (!ethUsd || !Number.isFinite(ethUsd)) return undefined
  const usd = (Number(wei) / 1e18) * ethUsd
  return usd < 0.01 ? 'less than $0.01' : `about $${usd.toFixed(2)}`
}

/**
 * Neutral help links (Base's own documentation). Listing a route is not an endorsement of any exchange or bridge.
 */
export const FUNDING_LINKS = [
  { href: 'https://docs.base.org/get-started/get-funds', label: 'Getting funds onto Base (Base docs)' },
  { href: 'https://docs.base.org/base-chain/network-information/ecosystem-bridges', label: 'Bridges to Base (Base docs)' },
] as const

/** Chainlink ETH / USD on Base (description() checked onchain 23 Nov 2026), for showing the fee in dollars. */
export const ETH_USD_FEED = '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70' as const
