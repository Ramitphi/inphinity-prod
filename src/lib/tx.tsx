import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Attribution } from 'ox/erc8021'
import { useConfig, usePublicClient, useWriteContract, useSendTransaction, useAccount, useSwitchChain, useSendCalls, type Connector } from 'wagmi'
import { waitForCallsStatus } from 'wagmi/actions'
import { concat, encodeFunctionData, erc20Abi, type Abi, type Address, type Hex, type Log } from 'viem'
import { appChain } from '../config'
import { BANKR, permit2Abi } from './bankr'
import { friendlyError, type ErrorContext } from './errors'
import { approvalsNeeded, PERMIT2_LIFETIME, withGasBuffer } from './funding'
import { createTxLock, IDLE, type TxPhase } from './txlock'
import { failureReason, track, type EventName, type Props } from './analytics'
import { activityKind, reportActivity } from './activity'
import { createRelayWake, relayerOf } from './relay-wake'
import { isEmailConnector, sendEmailTx } from './email-wallet'
import { carriesBuilderCode } from './attribution'

type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] }
export type Raw = { to: Address; data: Hex; value?: bigint }

/** ERC-8021 Builder Code suffix (attributes the transaction to Inphinity on Base), or undefined when unset. */
export const BUILDER_SUFFIX: Hex | undefined = (() => {
  const code = import.meta.env.VITE_BUILDER_CODE?.trim()
  return code ? Attribution.toDataSuffix({ codes: [code] }) : undefined
})()

// ── WalletConnect relay after the page was in the background (DECISIONS §41) ────────────────────────────────────────
let wcConnector: Connector | undefined
const relayWake = createRelayWake({
  relayer: async () => (wcConnector ? relayerOf(await wcConnector.getProvider()) : undefined),
  log: (e) => console.warn('WalletConnect relay restart failed', e),
})

/**
 * Mount once (App): with a WalletConnect wallet connected, a page that comes back from the background (the user was in
 * their wallet app) gets a fresh relay socket before it asks the wallet for anything else. See `relay-wake.ts`.
 */
export function useRelayWake() {
  const { connector } = useAccount()
  useEffect(() => { wcConnector = connector?.type === 'walletConnect' ? connector : undefined }, [connector])
  useEffect(() => {
    const on = () => (document.visibilityState === 'hidden' ? relayWake.hidden() : relayWake.visible())
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
}

/** What a finished step leaves behind: its transaction hash and the logs it emitted. */
export type Done = { hash: Hex; logs: readonly Log[] }
/** Step progress: the wallet must switch to Base, the wallet is open, or the transaction is sent and waiting. */
export type Phase = (p: 'switching' | 'wallet' | 'confirming', hash?: Hex) => void

/**
 * Sends transactions from the connected wallet on Base: switch chain if needed, simulate (for readable errors), send
 * with the Builder Code suffix and wait for the receipt. Every write throws on rejection, a revert or a failed
 * simulation; `useFlow` turns that into a step's error. Run every user action through `useFlow`, which holds the
 * one-click lock (DECISIONS §14) and shows the steps (DECISIONS §16).
 */
export function useTx() {
  const config = useConfig()
  const client = usePublicClient({ chainId: appChain.id })
  const { writeContractAsync } = useWriteContract()
  const { sendTransactionAsync } = useSendTransaction()
  const { sendCallsAsync } = useSendCalls()
  const { address, chainId, connector } = useAccount()
  // Email login (DECISIONS §57): Privy sends from the embedded wallet with gas sponsored and adds the Builder Code
  // itself (its dataSuffix plugin), so these sends skip our suffix and gas limit, and there is no wallet pop-up.
  const email = isEmailConnector(connector)
  const { switchChainAsync } = useSwitchChain()
  // Batching (EIP-5792) is off for now (DECISIONS §40): wallets that don't support the `dataSuffix` capability, MetaMask
  // among them, dropped the Builder Code from batches, and size a batch's gas themselves. Every flow sends plain
  // transactions, each with the code at the end of its calldata and an app-set gas limit. `writeBatch` stays for later.
  const batching = false as boolean

  async function onBase(phase: Phase) {
    if (!client || !address) throw new Error('Connect your wallet first.')
    // Every wallet request (the chain switch included) goes out on a live relay socket.
    await relayWake.ready()
    if (chainId !== appChain.id) {
      phase('switching')
      await switchChainAsync({ chainId: appChain.id })
    }
  }

  async function exec(go: () => Promise<Hex>, phase: Phase): Promise<Done> {
    await onBase(phase)
    // The email wallet has no confirmation screen: the click on Buy/Sell was the confirmation.
    phase(email ? 'confirming' : 'wallet')
    const hash = await go()
    phase('confirming', hash)
    const receipt = await client!.waitForTransactionReceipt({ hash })
    if (receipt.status !== 'success') throw new Error('The transaction reverted onchain.')
    if (email && BUILDER_SUFFIX) void checkSuffix(hash)
    return { hash, logs: receipt.logs }
  }

  /**
   * Privy's sponsored sends pass the Builder Code to Privy's server (experimental): count any that land without it.
   * They land as an ERC-4337 bundle, so the code is checked in our user operation (`carriesBuilderCode`).
   */
  async function checkSuffix(hash: Hex) {
    try {
      const t = await client!.getTransaction({ hash })
      if (!carriesBuilderCode(t, address!, BUILDER_SUFFIX!)) track('email_suffix_missing')
    } catch { /* a read failure says nothing about the code */ }
  }

  /** Simulates at the latest block, then sends from the email wallet (sponsored, Builder Code added by Privy). */
  async function sendEmail(tx: Raw): Promise<Hex> {
    await client!.call({ account: address, to: tx.to, data: tx.data, value: tx.value, blockTag: 'latest' })
    return sendEmailTx(tx)
  }

  /**
   * A contract call, simulated at the latest block first. The gas limit is our own estimate (with the Builder Code
   * suffix) plus 35% (`withGasBuffer`, DECISIONS §40), so the wallet's own sizing can't leave it short.
   */
  const write = (call: Call, phase: Phase) => exec(async () => {
    if (email) return sendEmail({ to: call.address, data: encodeFunctionData({ abi: call.abi, functionName: call.functionName, args: call.args }) })
    const { request } = await client!.simulateContract({ ...call, account: address, blockTag: 'latest' } as never)
    const estimate = await client!.estimateContractGas({ ...call, account: address, dataSuffix: BUILDER_SUFFIX })
    return writeContractAsync({ ...(request as object), chainId: appChain.id, dataSuffix: BUILDER_SUFFIX, gas: withGasBuffer(estimate) } as never)
  }, phase)

  /**
   * A prepared transaction (a swap, or a checked Bankr build-create transaction), simulated with eth_call first, then
   * sent with our gas estimate plus 35% as its limit (DECISIONS §40).
   */
  const writeRaw = (tx: Raw, phase: Phase) => exec(async () => {
    if (email) return sendEmail(tx)
    const data = BUILDER_SUFFIX ? concat([tx.data, BUILDER_SUFFIX]) : tx.data
    await client!.call({ account: address, to: tx.to, data, value: tx.value, blockTag: 'latest' })
    const estimate = await client!.estimateGas({ account: address!, to: tx.to, data, value: tx.value })
    return sendTransactionAsync({ to: tx.to, data, value: tx.value, chainId: appChain.id, gas: withGasBuffer(estimate) })
  }, phase)

  /**
   * Several calls as one atomic EIP-5792 batch (one wallet prompt). Not simulated here: later calls depend on the
   * approvals earlier in the batch, and the wallet simulates the whole batch itself. The Builder Code goes in the
   * `dataSuffix` capability, which the wallet appends to the batch's own calldata (Base Builder Codes docs).
   */
  async function writeBatch(calls: Raw[], phase: Phase): Promise<Done> {
    await onBase(phase)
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
/** One wallet step. `pending` is the button text while it confirms, e.g. "Buying" ("Buying… waiting for Base"). */
export type StepDef = { id: string; title: string; why: string; pending: string; run: (phase: Phase) => Promise<Done> }
export type Step = Omit<StepDef, 'run' | 'pending'> & { status: StepStatus; error?: string; hash?: Hex }

/**
 * Runs a user action's wallet steps in order with live status, stops at the first failure (that step shows its error
 * and can be retried on its own), and holds the one-click lock (`createTxLock`, DECISIONS §14) from the first click:
 * through the allowance reads or Bankr's build call that work the steps out, and through every step, until the action
 * is confirmed, rejected or failed. `phase` drives `<TxButton>` (step text, progress line, aria).
 */
/** Setup steps around the main action; one-click mode names the action by the step that isn't one of these. */
const SETUP_STEPS = new Set(['check', 'approve', 'permit2', 'close-stopped', 'lower-approval'])
/** Flows whose caller already shows its own success toast (no second one in one-click mode). */
const OWN_TOAST = new Set(['redeem', 'withdraw'])

export function useFlow() {
  // One-click mode (DECISIONS §60): the email wallet has no pop-ups to step through, so no step list; the button says
  // what is happening ("Buying…"), a toast says when it's done, and a failure is a toast with the button back.
  const { connector } = useAccount()
  const quiet = isEmailConnector(connector)
  const [steps, setSteps] = useState<Step[]>([])
  const [phase, setPhase] = useState<TxPhase>(IDLE)
  // One lock per component, created once (setPhase is stable). Anything a flow throws is shown as a toast.
  const [lock] = useState(() => createTxLock({
    onPhase: setPhase,
    onError: (e) => { console.error(e); toast.error(friendlyError(e), { duration: 10000 }) },
  }))
  // The running action's steps, results, error context, finish and analytics, shared by go and retry.
  type Running = { defs: StepDef[]; results: Done[]; ctx: ErrorContext; finish: (r: Done[]) => void | Promise<void>; track?: FlowTrack }
  const ref = useRef<Running>({ defs: [], results: [], ctx: {}, finish: () => {} })

  const patch = (i: number, p: Partial<Step>) => setSteps((s) => s.map((x, k) => (k === i ? { ...x, ...p } : x)))

  /** Runs the steps from `start`; true when every step and the finish succeeded. */
  async function runFrom(start: number, count: (n: number) => void): Promise<boolean> {
    const run = ref.current
    count(run.defs.length)
    const main = [...run.defs].reverse().find((d) => !SETUP_STEPS.has(d.id)) ?? run.defs[run.defs.length - 1]
    // Already-done steps count towards "(2 of 3)" on a retry.
    for (let i = 0; i < start; i++) lock.next()
    for (let i = start; i < run.defs.length; i++) {
      const def = run.defs[i]
      try {
        patch(i, { status: 'wallet', error: undefined, hash: undefined })
        if (quiet) lock.say(`${main.pending}…`)
        else lock.next()
        run.results[i] = await def.run((p, hash) => {
          if (p === 'switching') { if (!quiet) lock.switching(); return }
          if (!quiet) {
            if (p === 'wallet') lock.confirm()
            else lock.pending(def.pending)
          }
          patch(i, { status: p, ...(hash ? { hash } : {}) })
        })
        patch(i, { status: 'done', hash: run.results[i].hash })
      } catch (e) {
        console.error(e)
        trackFailure(run.track, def.id, e)
        if (quiet) {
          // No step list to retry from: say what went wrong and give the button back. A new click plans again, and
          // finished approvals are read onchain and skipped.
          toast.error(friendlyError(e, run.ctx), { duration: 10000 })
          setSteps([])
          return false
        }
        patch(i, { status: 'failed', error: friendlyError(e, run.ctx) })
        return false
      }
    }
    await run.finish(run.results)
    if (quiet && !(run.track && OWN_TOAST.has(run.track.flow))) toast.success(`${main.title} · done`)
    if (run.track) {
      track(FLOW_EVENTS[run.track.flow].completed, { ...run.track.props, ...run.track.completed?.(run.results) })
      // Creates, redeems and fee claims also go to our own database for the public analytics (DECISIONS §44).
      const kind = activityKind(run.track.flow, run.track.props)
      const last = run.results[run.results.length - 1]?.hash
      if (kind && last) reportActivity(kind, last)
    }
    return true
  }

  /**
   * Runs a whole user action under the lock, taken synchronously on the click (before any await), so a second click
   * does nothing: work out the steps with `plan` (reads only; null stops quietly, a thrown error stops with a toast),
   * show them and run them. `onDone` gets every step's result once the last one succeeds.
   */
  const go = (plan: () => Promise<StepDef[] | null>, onDone: (r: Done[]) => void | Promise<void>, errCtx: ErrorContext = {}, flowTrack?: FlowTrack) =>
    lock.flow(async ({ steps: count }) => {
      let list: StepDef[] | null
      try { list = await plan() } catch (e) { console.error(e); toast.error(friendlyError(e, errCtx), { duration: 10000 }); trackFailure(flowTrack, 'plan', e); return false }
      if (!list || list.length === 0) return false
      if (flowTrack) track(FLOW_EVENTS[flowTrack.flow].started, flowTrack.props)
      ref.current = { defs: list, results: [], finish: onDone, ctx: errCtx, track: flowTrack }
      setSteps(quiet ? [] : list.map(({ run: _run, pending: _pending, ...s }) => ({ ...s, status: 'todo' })))
      return runFrom(0, count)
    })

  /** Retries the failed step and continues from there, under the lock again. */
  const retry = () => lock.flow(async ({ steps: count }) => {
    const i = steps.findIndex((s) => s.status === 'failed')
    return i >= 0 ? runFrom(i, count) : false
  })

  const reset = () => { if (!lock.locked) setSteps([]) }
  const failed = steps.some((s) => s.status === 'failed')

  return {
    steps, failed, phase, go, retry, reset,
    /** One-click mode (email wallet): no step list, a toast at the end. */
    quiet,
    /** True from the first click until the action has ended (and its short success flash is over). */
    busy: phase.state !== 'idle',
    /** Shows an in-between step on the button, e.g. "Getting a fresh quote…". */
    say: lock.say,
  }
}

/**
 * Analytics for one user action run through `useFlow` (src/lib/analytics.ts): `<flow>_started` once the wallet steps
 * are known, `<flow>_completed` after the last step and the finish, and on a failed step `<flow>_cancelled` when the
 * user rejected it in the wallet (trade and create) or `<flow>_failed` with a reason category and the step.
 */
export type FlowTrack = { flow: keyof typeof FLOW_EVENTS; props?: Props; completed?: (results: Done[]) => Props }

const FLOW_EVENTS = {
  trade: { started: 'trade_started', completed: 'trade_completed', failed: 'trade_failed', cancelled: 'trade_cancelled' },
  create: { started: 'create_started', completed: 'create_completed', failed: 'create_failed', cancelled: 'create_cancelled' },
  redeem: { started: 'redeem_started', completed: 'redeem_completed', failed: 'redeem_failed', cancelled: undefined },
  fees_claim: { started: 'fees_claim_started', completed: 'fees_claim_completed', failed: 'fees_claim_failed', cancelled: undefined },
  withdraw: { started: 'withdraw_started', completed: 'withdraw_completed', failed: 'withdraw_failed', cancelled: 'withdraw_cancelled' },
  recurring: { started: 'recurring_started', completed: 'recurring_completed', failed: 'recurring_failed', cancelled: 'recurring_cancelled' },
  recurring_cancel: { started: 'recurring_cancel_started', completed: 'recurring_plan_cancelled', failed: 'recurring_cancel_failed', cancelled: undefined },
  recurring_edit: { started: 'recurring_edit_started', completed: 'recurring_plan_edited', failed: 'recurring_edit_failed', cancelled: undefined },
} as const satisfies Record<string, { started: EventName; completed: EventName; failed: EventName; cancelled: EventName | undefined }>

function trackFailure(t: FlowTrack | undefined, step: string, err: unknown) {
  if (!t) return
  const e = FLOW_EVENTS[t.flow]
  const reason = failureReason(err)
  if (reason === 'rejected' && e.cancelled) track(e.cancelled, { ...t.props, step })
  else track(e.failed, { ...t.props, reason, step })
}

/** Plain text for why each kind of step is needed. */
export const WHY = {
  approve: (sym: string) => `Lets Permit2, Uniswap's approval contract, move exactly this much ${sym} from your wallet. Once per amount.`,
  permit2: (sym: string) => `Lets the Uniswap router use that ${sym} through Permit2 for the next 30 minutes. Nothing moves yet.`,
  batch: 'Your wallet can run every step as one batch: one confirmation, and if any part fails, none of it happens.',
}
