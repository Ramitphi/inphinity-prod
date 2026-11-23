import { useRef, useState } from 'react'
import { Attribution } from 'ox/erc8021'
import { useConfig, usePublicClient, useWriteContract, useSendTransaction, useAccount, useSwitchChain, useCapabilities, useSendCalls } from 'wagmi'
import { waitForCallsStatus } from 'wagmi/actions'
import { concat, encodeFunctionData, erc20Abi, type Abi, type Address, type Hex, type Log } from 'viem'
import { appChain } from '../config'
import { BANKR, permit2Abi } from './bankr'
import { friendlyError, type ErrorContext } from './errors'
import { approvalsNeeded, canBatch, PERMIT2_LIFETIME } from './funding'

type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] }
export type Raw = { to: Address; data: Hex; value?: bigint }

/** ERC-8021 Builder Code suffix (attributes the transaction to Inphinity on Base), or undefined when unset. */
export const BUILDER_SUFFIX: Hex | undefined = (() => {
  const code = import.meta.env.VITE_BUILDER_CODE?.trim()
  return code ? Attribution.toDataSuffix({ codes: [code] }) : undefined
})()

/** What a finished step leaves behind: its transaction hash and the logs it emitted. */
export type Done = { hash: Hex; logs: readonly Log[] }
/** Step progress: the wallet is open, or the transaction is sent and waiting to be included. */
export type Phase = (p: 'wallet' | 'confirming', hash?: Hex) => void

/**
 * Sends transactions from the connected wallet on Base: switch chain if needed, simulate (for readable errors), send
 * with the Builder Code suffix and wait for the receipt. Every write throws on rejection, a revert or a failed
 * simulation; `useFlow` turns that into a step's error.
 */
export function useTx() {
  const config = useConfig()
  const client = usePublicClient({ chainId: appChain.id })
  const { writeContractAsync } = useWriteContract()
  const { sendTransactionAsync } = useSendTransaction()
  const { sendCallsAsync } = useSendCalls()
  const { address, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  // wallet_getCapabilities; wallets without EIP-5792 throw, which reads as "no batching".
  const caps = useCapabilities({ query: { enabled: !!address, retry: false, staleTime: 5 * 60_000 } })
  const batching = canBatch(caps.data, appChain.id)

  async function onBase() {
    if (!client || !address) throw new Error('Connect your wallet first.')
    if (chainId !== appChain.id) await switchChainAsync({ chainId: appChain.id })
  }

  async function exec(go: () => Promise<Hex>, phase: Phase): Promise<Done> {
    await onBase()
    phase('wallet')
    const hash = await go()
    phase('confirming', hash)
    const receipt = await client!.waitForTransactionReceipt({ hash })
    if (receipt.status !== 'success') throw new Error('The transaction reverted onchain.')
    return { hash, logs: receipt.logs }
  }

  /** A contract call, simulated at the latest block first. */
  const write = (call: Call, phase: Phase) => exec(async () => {
    const { request } = await client!.simulateContract({ ...call, account: address, blockTag: 'latest' } as never)
    return writeContractAsync({ ...(request as object), chainId: appChain.id, dataSuffix: BUILDER_SUFFIX } as never)
  }, phase)

  /** A prepared transaction (a swap, or Bankr's build-create), simulated with eth_call first. */
  const writeRaw = (tx: Raw, phase: Phase) => exec(async () => {
    const data = BUILDER_SUFFIX ? concat([tx.data, BUILDER_SUFFIX]) : tx.data
    await client!.call({ account: address, to: tx.to, data, value: tx.value, blockTag: 'latest' })
    return sendTransactionAsync({ to: tx.to, data, value: tx.value, chainId: appChain.id })
  }, phase)

  /**
   * Several calls as one atomic EIP-5792 batch (one wallet prompt). Not simulated here: later calls depend on the
   * approvals earlier in the batch, and the wallet simulates the whole batch itself. The Builder Code goes in the
   * `dataSuffix` capability, which the wallet appends to the batch's own calldata (Base Builder Codes docs).
   */
  async function writeBatch(calls: Raw[], phase: Phase): Promise<Done> {
    await onBase()
    phase('wallet')
    const { id } = await sendCallsAsync({
      calls: calls.map((c) => ({ to: c.to, data: c.data, value: c.value })),
      chainId: appChain.id,
      forceAtomic: true,
      capabilities: BUILDER_SUFFIX ? { dataSuffix: { value: BUILDER_SUFFIX, optional: true } } : undefined,
    })
    phase('confirming')
    const res = await waitForCallsStatus(config, { id, timeout: 180_000 })
    const receipts = res.receipts ?? []
    if (res.status !== 'success' || receipts.some((r) => r.status !== 'success')) throw new Error('The batch reverted onchain.')
    return { hash: receipts[receipts.length - 1]?.transactionHash ?? (id as Hex), logs: receipts.flatMap((r) => r.logs as unknown as Log[]) }
  }

  /**
   * Which approvals a Universal Router trade of `amount` of `token` still needs, as calls: an ERC-20 approval of
   * exactly `amount` to Permit2, then a Permit2 allowance for the router (30 minutes). Empty when both are in place.
   */
  async function permit2Calls(token: Address, amount: bigint): Promise<{ approve?: Raw; permit2?: Raw }> {
    if (!client || !address) throw new Error('Connect your wallet first.')
    const [erc20, [p2, expiration]] = await Promise.all([
      client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [address, BANKR.permit2] }),
      client.readContract({ address: BANKR.permit2, abi: permit2Abi, functionName: 'allowance', args: [address, token, BANKR.universalRouter] }),
    ])
    const now = Math.floor(Date.now() / 1000)
    const need = approvalsNeeded({ erc20Allowance: erc20, permit2Amount: p2, permit2Expiration: expiration, amount, now })
    return {
      approve: need.approve ? { to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [BANKR.permit2, amount] }) } : undefined,
      permit2: need.permit2 ? {
        to: BANKR.permit2,
        data: encodeFunctionData({ abi: permit2Abi, functionName: 'approve', args: [token, BANKR.universalRouter, amount, now + PERMIT2_LIFETIME] }),
      } : undefined,
    }
  }

  return { write, writeRaw, writeBatch, permit2Calls, batching, client, address }
}

// ── Steps ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type StepStatus = 'todo' | 'wallet' | 'confirming' | 'done' | 'failed'
export type StepDef = { id: string; title: string; why: string; run: (phase: Phase) => Promise<Done> }
export type Step = Omit<StepDef, 'run'> & { status: StepStatus; error?: string; hash?: Hex }

/**
 * Runs a trade's wallet steps in order with live status, stops at the first failure (that step shows its error and can
 * be retried on its own), and locks against double submission from the first click: `busy` is true while the steps
 * are being worked out (allowance reads, Bankr's build call) and while they run.
 */
export function useFlow() {
  const [steps, setSteps] = useState<Step[]>([])
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const defs = useRef<StepDef[]>([])
  const results = useRef<Done[]>([])
  const finish = useRef<(r: Done[]) => void | Promise<void>>(() => {})
  const ctx = useRef<ErrorContext>({})

  const patch = (i: number, p: Partial<Step>) => setSteps((s) => s.map((x, k) => (k === i ? { ...x, ...p } : x)))

  async function runFrom(start: number) {
    for (let i = start; i < defs.current.length; i++) {
      try {
        patch(i, { status: 'wallet', error: undefined, hash: undefined })
        results.current[i] = await defs.current[i].run((p, hash) => patch(i, { status: p, ...(hash ? { hash } : {}) }))
        patch(i, { status: 'done', hash: results.current[i].hash })
      } catch (e) {
        console.error(e)
        patch(i, { status: 'failed', error: friendlyError(e, ctx.current) })
        return
      }
    }
    await finish.current(results.current)
  }

  /** Takes the lock for `fn` (a whole submit); a second click while it holds is ignored. */
  async function guard(fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try { await fn() } finally { lock.current = false; setBusy(false) }
  }

  /** Shows `list` and runs it; `onDone` gets every step's result once the last one succeeds. Call inside `guard`. */
  async function start(list: StepDef[], onDone: (r: Done[]) => void | Promise<void>, errCtx: ErrorContext = {}) {
    defs.current = list
    results.current = []
    finish.current = onDone
    ctx.current = errCtx
    setSteps(list.map(({ run: _run, ...s }) => ({ ...s, status: 'todo' })))
    await runFrom(0)
  }

  /** Retries the failed step and continues from there. */
  const retry = () => guard(async () => {
    const i = steps.findIndex((s) => s.status === 'failed')
    if (i >= 0) await runFrom(i)
  })

  const reset = () => { if (!lock.current) setSteps([]) }
  const failed = steps.some((s) => s.status === 'failed')

  return { steps, busy, failed, guard, start, retry, reset }
}

/** Plain text for why each kind of step is needed. */
export const WHY = {
  approve: (sym: string) => `Lets Permit2, Uniswap's approval contract, move exactly this much ${sym} from your wallet. Once per amount.`,
  permit2: (sym: string) => `Lets the Uniswap router use that ${sym} through Permit2 for the next 30 minutes. Nothing moves yet.`,
  batch: 'Your wallet can run every step as one batch: one confirmation, and if any part fails, none of it happens.',
}
