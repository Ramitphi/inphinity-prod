import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from 'viem'
import { BankrApiError } from './bankr'

/** A short, readable reason for a failed quote, simulation or transaction. */
export function friendlyError(err: unknown): string {
  if (err instanceof BankrApiError) return err.message
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return 'Cancelled in your wallet.'
    const rev = err.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null
    const name = rev?.data?.errorName
    if (name) return `The trade would fail onchain (${name}). Prices may have moved or a basket token may be paused; try again or a smaller amount.`
    if (/insufficient funds|exceeds balance/i.test(err.message)) return 'Not enough ETH on Base for gas.'
    return err.shortMessage || err.message
  }
  return err instanceof Error ? err.message : String(err)
}
