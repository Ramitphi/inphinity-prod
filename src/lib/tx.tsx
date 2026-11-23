import { useState } from 'react'
import { toast } from 'sonner'
import { Attribution } from 'ox/erc8021'
import { usePublicClient, useWriteContract, useSendTransaction, useAccount, useSwitchChain } from 'wagmi'
import { concat, erc20Abi, type Abi, type Address, type Hex, type TransactionReceipt } from 'viem'
import { appChain } from '../config'
import { BANKR, permit2Abi } from './bankr'
import { EXPLORER } from './format'
import { friendlyError } from './errors'
import { createTxLock, IDLE, type TxPhase } from './txlock'

type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] }
type Raw = { to: Address; data: Hex; value?: bigint }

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

type Step = { label: string; pending: string; call: Call }

/**
 * Sends transactions from the connected wallet on Base: switch chain if needed, simulate (for readable errors), send
 * with the Builder Code suffix, wait for the receipt, and toast every step.
 *
 * Wrap every user action in `flow()`: it locks on the first click (synchronously, before any await) and stays locked
 * through every read, quote and transaction of that action until it is confirmed, rejected or failed. `phase` drives
 * `<TxButton>` (label, progress line, aria). `send`/`sendRaw` called outside a flow take the lock themselves.
 */
export function useTx() {
  const client = usePublicClient({ chainId: appChain.id })
  const { writeContractAsync } = useWriteContract()
  const { sendTransactionAsync } = useSendTransaction()
  const { address, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const [phase, setPhase] = useState<TxPhase>(IDLE)
  // One lock per component, created once (setPhase is stable).
  const [lock] = useState(() => createTxLock({
    onPhase: setPhase,
    onError: (e) => { console.error(e); toast.error(friendlyError(e), { duration: 10000 }) },
  }))

  /** Runs `go` as one step of the current flow, or as a flow of its own when none is running. */
  async function guarded<T>(go: () => Promise<T | null>): Promise<T | null> {
    if (lock.locked) return go()
    const box: { out: T | null } = { out: null }
    await lock.flow(async () => { box.out = await go(); return box.out !== null })
    return box.out
  }

  async function run(label: string, pending: string, go: () => Promise<Hex>): Promise<TransactionReceipt | null> {
    if (!client || !address) {
      toast.error('Connect your wallet first.')
      return null
    }
    const id = toast.loading(`${label}: confirm in your wallet…`)
    lock.next()
    try {
      if (chainId !== appChain.id) {
        lock.switching()
        toast.loading(`${label}: switch your wallet to Base…`, { id })
        await switchChainAsync({ chainId: appChain.id })
        lock.confirm()
        toast.loading(`${label}: confirm in your wallet…`, { id })
      }
      const hash = await go()
      lock.pending(pending)
      toast.loading(<TxLink hash={hash} text={`${label}: pending…`} />, { id })
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(`${label} reverted onchain.`)
      toast.success(<TxLink hash={hash} text={`${label}: done.`} />, { id, duration: 8000 })
      return receipt
    } catch (e) {
      console.error(e)
      const msg = friendlyError(e)
      // toast.message would keep the loading toast's type (and its spinner); info replaces it.
      if (msg.startsWith('Cancelled')) toast.info(`${label}: cancelled in your wallet.`, { id, duration: 5000 })
      else toast.error(`${label} failed. ${msg}`, { id, duration: 10000 })
      return null
    }
  }

  /** A contract call, simulated at the latest block first. `pending` is the waiting text, e.g. "Redeeming". */
  const send = (label: string, call: Call, pending = label) => guarded(() => run(label, pending, async () => {
    const { request } = await client!.simulateContract({ ...call, account: address, blockTag: 'latest' } as never)
    return writeContractAsync({ ...(request as object), chainId: appChain.id, dataSuffix: BUILDER_SUFFIX } as never)
  }))

  /** A prepared transaction (e.g. from Bankr's build-create), simulated with eth_call first. */
  const sendRaw = (label: string, tx: Raw, pending = label) => guarded(() => run(label, pending, async () => {
    const data = BUILDER_SUFFIX ? concat([tx.data, BUILDER_SUFFIX]) : tx.data
    await client!.call({ account: address, to: tx.to, data, value: tx.value, blockTag: 'latest' })
    return sendTransactionAsync({ to: tx.to, data, value: tx.value, chainId: appChain.id })
  }))

  /**
   * The transactions needed before the Universal Router can pull `amount` of `token` from the wallet through Permit2:
   * an ERC-20 approval of exactly `amount` to Permit2 if it is lower, then a Permit2 allowance for the router
   * (expires in 30 minutes). Only reads; send each step with `send` inside the same flow.
   */
  async function permit2Steps(token: Address, amount: bigint, symbol: string): Promise<Step[]> {
    if (!client || !address) return []
    const steps: Step[] = []
    const erc20 = await client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [address, BANKR.permit2] })
    if (erc20 < amount) {
      steps.push({
        label: `Approve ${symbol}`, pending: `Approving ${symbol}`,
        call: { address: token, abi: erc20Abi, functionName: 'approve', args: [BANKR.permit2, amount] },
      })
    }
    const [p2, expiration] = await client.readContract({
      address: BANKR.permit2, abi: permit2Abi, functionName: 'allowance', args: [address, token, BANKR.universalRouter],
    })
    const now = Math.floor(Date.now() / 1000)
    if (p2 < amount || expiration < now + 120) {
      steps.push({
        label: `Allow the router to use ${symbol}`, pending: `Allowing ${symbol}`,
        call: { address: BANKR.permit2, abi: permit2Abi, functionName: 'approve', args: [token, BANKR.universalRouter, amount, now + 1800] },
      })
    }
    return steps
  }

  return {
    send, sendRaw, permit2Steps, client, address,
    /** Runs one user action under the lock; see `createTxLock`. */
    flow: lock.flow,
    /** Shows an in-between step on the button, e.g. "Getting a fresh quote…". */
    say: lock.say,
    phase,
    /** True from the first click until the flow has ended (and its success flash is over). */
    locked: phase.state !== 'idle',
    /** The current step's text while busy, else null (kept for older callers). */
    busy: phase.state === 'busy' ? phase.text : null,
  }
}
