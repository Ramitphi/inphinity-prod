/**
 * What a buy or sell costs against NAV, in percent (positive = you get less than NAV). Shared by the Trade box's cost
 * line and by the fresh quote taken right before the wallet opens, so a price that moved between the two is checked
 * again (security review, 26 Nov 2026). Pure, so `bun test src/lib` covers it.
 */
import { toNum } from './format'

/** Bankr's own app refuses trades costing more than the index fee plus 1.5%; Inphinity does the same. */
export const MAX_EXTRA_COST = 1.5

/** `amountIn` is USDC (6 decimals) for a buy and shares (18) for a sell; `out` is the other side. */
export function costVsNav(side: 'buy' | 'sell', amountIn: bigint, out: bigint, navPerShare: number | null): number | undefined {
  if (amountIn <= 0n || navPerShare === null || !(navPerShare > 0)) return undefined
  return side === 'buy'
    ? 100 * (1 - (toNum(out, 18) * navPerShare) / toNum(amountIn, 6))
    : 100 * (1 - toNum(out, 6) / (toNum(amountIn, 18) * navPerShare))
}

export const tooCostly = (cost: number | undefined, feeBps: number) => cost !== undefined && cost > feeBps / 100 + MAX_EXTRA_COST
