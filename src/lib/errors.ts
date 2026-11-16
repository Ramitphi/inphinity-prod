import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Address } from 'viem'
import { BankrApiError, bankrRevert, type BankrRevert } from './bankr'

/** Optional context that makes messages specific: symbols for basket tokens and the index's known minimum buy. */
export type ErrorContext = {
  symbolOf?: (token: Address) => string | undefined
  /** Smallest buy that fills right now, in USDC (e.g. "1.76"). */
  minBuyUsdc?: string
}

/** A short, readable reason for a failed quote, simulation or transaction. Never shows raw selectors. */
export function friendlyError(err: unknown, ctx: ErrorContext = {}): string {
  if (err instanceof BankrApiError) return err.message
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return 'Cancelled in your wallet.'
    const bankr = bankrRevert(err)
    if (bankr) return describeRevert(bankr, ctx)
    if (err.walk((e) => e instanceof ContractFunctionRevertedError)) {
      return 'The trade would fail onchain right now. Prices may have moved or a basket token may be paused; try a different amount or try again shortly.'
    }
    if (/insufficient funds|exceeds balance/i.test(err.message)) return 'Not enough ETH on Base for gas.'
    return err.shortMessage || err.message
  }
  return err instanceof Error ? err.message : String(err)
}

/** Plain-language text for an error from Bankr's IndexHook or IndexVault. */
export function describeRevert({ name, args }: BankrRevert, ctx: ErrorContext = {}): string {
  const token = typeof args[0] === 'string' ? (ctx.symbolOf?.(args[0] as Address) ?? 'one basket token') : 'one basket token'
  switch (name) {
    case 'BuyTooSmall':
      return `This amount is too small for every stock in the basket to fill. ${ctx.minBuyUsdc ? `Try at least $${ctx.minBuyUsdc}.` : 'Try a larger amount.'}`
    case 'SellTooSmall':
      return 'This amount is too small to sell: every token in the basket has to fill. Sell a larger amount.'
    case 'SellTooLarge':
      return 'This sell is too large for the pools right now. Sell less, or redeem for the basket instead (no fee).'
    case 'LegBelowMinimum':
      return `This amount is too small for ${token} to fill. Try a larger amount.`
    case 'BuysPaused': return 'Buying this index is paused right now.'
    case 'SellsPaused': return 'Selling is paused right now. You can still redeem for the basket.'
    case 'PassInvalid': return 'This index requires a Bankr pass to buy.'
    case 'ComponentNotBuyable':
    case 'ComponentStatus':
      return `${token} can't be traded right now (its market may be closed or paused). Try again later.`
    case 'LegOutOfBand':
    case 'MispricedComponent':
    case 'LegDispersion':
      return `${token}'s pool price is too far from its reference price right now, so the trade is blocked for safety. Try a smaller amount or try again later.`
    case 'PartialFill':
    case 'InsufficientPoolManagerFloat':
    case 'NoVenue':
      return `There isn't enough liquidity for ${token} to fill this amount. Try a smaller amount.`
    case 'LegFeeTooHigh': return `${token}'s pool fee is too high right now. Try again later.`
    case 'LegacyMaterial':
    case 'LegacyUnpriced':
      return 'This index still holds a retired token, so this trade is blocked. You can redeem for the basket instead.'
    case 'ComponentListChanged': return 'The basket changed while quoting. Try again.'
    case 'ZeroShares': return 'Enter an amount above zero.'
    default:
      return 'The trade would fail onchain right now. Try a different amount or try again shortly.'
  }
}
