import { useState } from 'react'
import { toast } from 'sonner'
import { Attribution } from 'ox/erc8021'
import { usePublicClient, useWriteContract, useSendTransaction, useAccount, useSwitchChain } from 'wagmi'
import { concat, erc20Abi, type Abi, type Address, type Hex, type TransactionReceipt } from 'viem'
import { appChain } from '../config'
import { BANKR, permit2Abi } from './bankr'
import { EXPLORER } from './format'
import { friendlyError } from './errors'

type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] }
/** `gasHeadroom`: gas added to the estimate (Bankr launch pools ask for it: `swapGasHeadroom`). */
type Raw = { to: Address; data: Hex; value?: bigint; gasHeadroom?: bigint }

/** ERC-8021 Builder Code suffix (attributes the transaction to Inphinity on Base), or undefined when unset. */
export const BUILDER_SUFFIX: Hex | undefined = (() => {
  const code = import.meta.env.VITE_BUILDER_CODE?.trim()
  return code ? Attribution.toDataSuffix({ codes: [code] }) : undefined
})()

const TxLink = ({ hash, text }: { hash: string; text: string }) => (
  <span>
    {text}{' '}
    <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>Basescan ↗</a>
  </span>
)

/**
 * Sends transactions from the connected wallet on Base: switch chain if needed, simulate (for readable errors), send
 * with the Builder Code suffix, wait for the receipt, and toast every step.
 */
export function useTx() {
  const client = usePublicClient({ chainId: appChain.id })
  const { writeContractAsync } = useWriteContract()
  const { sendTransactionAsync } = useSendTransaction()
  const { address, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const [busy, setBusy] = useState<string | null>(null)

  async function run(label: string, go: () => Promise<Hex>): Promise<TransactionReceipt | null> {
    if (!client || !address) {
      toast.error('Connect your wallet first.')
      return null
    }
    const id = toast.loading(`${label}: confirm in your wallet…`)
    setBusy(label)
    try {
      if (chainId !== appChain.id) {
        toast.loading(`${label}: switch your wallet to Base…`, { id })
        await switchChainAsync({ chainId: appChain.id })
        toast.loading(`${label}: confirm in your wallet…`, { id })
      }
      const hash = await go()
      toast.loading(<TxLink hash={hash} text={`${label}: pending…`} />, { id })
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(`${label} reverted onchain.`)
      toast.success(<TxLink hash={hash} text={`${label}: done.`} />, { id, duration: 8000 })
      return receipt
    } catch (e) {
      console.error(e)
      const msg = friendlyError(e)
      if (msg.startsWith('Cancelled')) toast.message(`${label}: cancelled in your wallet.`, { id })
      else toast.error(`${label} failed. ${msg}`, { id, duration: 10000 })
      return null
    } finally {
      setBusy(null)
    }
  }

  /** A contract call, simulated at the latest block first. */
  const send = (label: string, call: Call) => run(label, async () => {
    const { request } = await client!.simulateContract({ ...call, account: address, blockTag: 'latest' } as never)
    return writeContractAsync({ ...(request as object), chainId: appChain.id, dataSuffix: BUILDER_SUFFIX } as never)
  })

  /** A prepared transaction (e.g. from Bankr's build-create), simulated with eth_call first. */
  const sendRaw = (label: string, tx: Raw) => run(label, async () => {
    const data = BUILDER_SUFFIX ? concat([tx.data, BUILDER_SUFFIX]) : tx.data
    await client!.call({ account: address, to: tx.to, data, value: tx.value, blockTag: 'latest' })
    const gas = tx.gasHeadroom === undefined ? undefined
      : (await client!.estimateGas({ account: address, to: tx.to, data, value: tx.value, blockTag: 'latest' })) + tx.gasHeadroom
    return sendTransactionAsync({ to: tx.to, data, value: tx.value, chainId: appChain.id, gas })
  })

  /**
   * Makes sure the Universal Router can pull `amount` of `token` from the wallet through Permit2:
   * an ERC-20 approval of exactly `amount` to Permit2 if it is lower, then a Permit2 allowance for the router
   * (expires in 30 minutes). Returns false if a step failed or was cancelled.
   */
  async function ensurePermit2(token: Address, amount: bigint, symbol: string): Promise<boolean> {
    if (!client || !address) return false
    const erc20 = await client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [address, BANKR.permit2] })
    if (erc20 < amount) {
      const r = await send(`Approve ${symbol}`, { address: token, abi: erc20Abi, functionName: 'approve', args: [BANKR.permit2, amount] })
      if (!r) return false
    }
    const [p2, expiration] = await client.readContract({
      address: BANKR.permit2, abi: permit2Abi, functionName: 'allowance', args: [address, token, BANKR.universalRouter],
    })
    const now = Math.floor(Date.now() / 1000)
    if (p2 < amount || expiration < now + 120) {
      const r = await send(`Allow the router to use ${symbol}`, {
        address: BANKR.permit2, abi: permit2Abi, functionName: 'approve',
        args: [token, BANKR.universalRouter, amount, now + 1800],
      })
      if (!r) return false
    }
    return true
  }

  return { send, sendRaw, ensurePermit2, busy, client, address }
}
