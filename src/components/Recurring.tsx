import { Fragment, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, useReadContract } from 'wagmi'
import { toast } from 'sonner'
import { decodeEventLog, erc20Abi, formatUnits, isAddress, type Address, type Hex } from 'viem'
import { appChain } from '../config'
import { BANKR, estimateMinBuy, type IndexDetail } from '../lib/bankr'
import { EligibilityBox, gateFor, useEligibility } from '../lib/compliance'
import { EXPLORER, bps, parse, units } from '../lib/format'
import {
  DEFAULT_BUYS, KEEPER_FEE, MAX_PLANS_PER_WALLET, MIN_PLAN_USDC, FREQUENCIES, MAX_PLAN_USDC, RECURRING_ABI, RECURRING_BUY, RECURRING_RELAY,
  buildTimeline, defaultMaxCostBps, planKey, type RecurringHistory, frequencyOf, type Frequency,
} from '../lib/recurring'
import { useFlow, useTx, type Done, type FlowTrack, type StepDef } from '../lib/tx'
import { failureReason, track, usdBucket } from '../lib/analytics'
import { Link } from '../lib/router'
import { AmountInput, ConnectButton, KV, TxButton } from './ui'
import { Stepper } from './Flow'

/**
 * The RecurringBuy deployment: the address in src/lib/recurring.ts. VITE_RECURRING_ADDRESS is used only while that is
 * null, so a Vercel variable can never change the contract users approve (security review, 12 Dec, finding 6).
 */
export const RECURRING_ADDRESS: Address | null = (() => {
  if (RECURRING_BUY) return RECURRING_BUY
  const v = import.meta.env.VITE_RECURRING_ADDRESS?.trim()
  return v && isAddress(v) ? v : null
})()

/**
 * The KeeperRelay every new plan names as executor: RECURRING_RELAY in src/lib/recurring.ts (VITE_RECURRING_RELAY only
 * while that is null). Only it (Inphinity's keeper keys) or the owner may trigger a buy, except in the last two hours
 * of each period. Recurring buys stay hidden until it is set.
 */
export const RELAY: Address | null = (() => {
  if (RECURRING_RELAY) return RECURRING_RELAY
  const v = import.meta.env.VITE_RECURRING_RELAY?.trim()
  return v && isAddress(v) ? v : null
})()

/** An approval this large is "unlimited": the app never lowers or raises it. */
const UNLIMITED = 2n ** 200n
const nowSec = () => Math.floor(Date.now() / 1000)
const NO_HASH = { hash: '' as Hex, logs: [] } satisfies Done

/**
 * Setup box on the index page: amount, how often, and the wallet steps. The same for every wallet (MetaMask, Rabby,
 * Coinbase Wallet, a Coinbase Smart Wallet): approve USDC for the plan's buys, save the plan (Ramit, 12 Dec).
 */
export function RecurringBox({ detail: d }: { detail: IndexDetail }) {
  const rb = RECURRING_ADDRESS
  const { address } = useAccount()
  const tx = useTx()
  const flow = useFlow()
  const elig = useEligibility()
  const gate = gateFor(elig, 'buy')
  const qc = useQueryClient()
  const [amount, setAmount] = useState('')
  const [freq, setFreq] = useState<Frequency>('weekly')
  // The amount of the plan just saved, for the confirmation (null while not done).
  const [done, setDone] = useState<bigint | null>(null)
  // The contract caps open approval plans per wallet (MAX_PLANS_PER_OWNER); say so before the wallet opens.
  const open = useReadContract({
    address: rb ?? undefined, abi: RECURRING_ABI, functionName: 'openPlans', args: address ? [address] : undefined,
    chainId: appChain.id, query: { enabled: !!rb && !!address },
  })
  const mine = useRecurringRows()
  if (!rb || !RELAY) return null

  const amt = parse(amount, 6)
  const minBuy = estimateMinBuy(d.components.length, d.feeBps)
  const min = minBuy > MIN_PLAN_USDC ? minBuy : MIN_PLAN_USDC
  const tooSmall = amt > 0n && amt < min
  const tooBig = amt > MAX_PLAN_USDC
  // Only active plans count: the contract closes ended and stopped (approval lowered) plans before checking the limit.
  const full = (open.data ?? 0n) >= BigInt(MAX_PLANS_PER_WALLET) && (mine.data ?? []).filter((r) => r.status === 'active').length >= MAX_PLANS_PER_WALLET
  const cap = defaultMaxCostBps(d.feeBps)
  const buys = DEFAULT_BUYS[freq]
  const f = FREQUENCIES[freq]

  const plan = (a: bigint, fr: Frequency) => setupSteps(
    { tx, rb, address: address! },
    { index: d.address, symbol: d.symbol, amount: a, freq: fr, cap },
  )

  const submit = () => {
    if (!address || amt === 0n || !gate.ok || tooSmall || tooBig || full) return
    const a = amt, fr = freq
    setDone(null)
    void flow.go(() => plan(a, fr), () => {
      setDone(a)
      setAmount('')
      void qc.invalidateQueries({ queryKey: ['recurring'] })
      void open.refetch()
    }, {}, { flow: 'recurring', props: planProps(a, fr, d.symbol) })
  }
  const close = () => { setDone(null); flow.reset(); void qc.invalidateQueries({ queryKey: ['recurring'] }) }
  const inFlow = flow.steps.length > 0

  return (
    <div className="box" data-testid="recurring">
      <h3>Recurring buy</h3>
      <div className="in">
        {done !== null ? (
          <div className="success" data-testid="recurring-done" role="status">
            <h4>Recurring buy set up</h4>
            <div className="kv"><span>Plan</span><b>{f.label}, {d.symbol}</b></div>
            <div className="kv"><span>First buy</span><b>by Inphinity, usually within 15 minutes</b></div>
            <div className="info" data-testid="recurring-first-pending">
              Nothing else to sign. Inphinity's keeper makes the first buy once prices are fresh and sends the {d.symbol} to your wallet; it shows in Portfolio. Keep at least {units(done, 6)} USDC in your wallet until then.
            </div>
            <div className="row-actions">
              <Link className="btn" to="/portfolio">Manage in Portfolio</Link>
              <button className="btn" onClick={close}>Done</button>
            </div>
          </div>
        ) : (
          <>
            <RecurringManager symbolOf={() => d.symbol} onlyIndex={d.address} />
            <div className="seg" style={{ gridTemplateColumns: '1fr 1fr 1fr' }} role="tablist" aria-label="How often">
              {(Object.keys(FREQUENCIES) as Frequency[]).map((k) => (
                <button key={k} className={freq === k ? 'on' : ''} disabled={inFlow} data-testid={`recurring-${k}`} onClick={() => { if (k !== freq) track('recurring_freq_selected', { freq: k, where: 'setup' }); setFreq(k) }}>{FREQUENCIES[k].label}</button>
              ))}
            </div>
            <div className="lbl"><span>Each buy</span></div>
            <AmountInput id="recurring-amount" value={amount} onChange={(v) => { if (!inFlow) setAmount(v) }} unit="USDC" bad={tooSmall || tooBig} />
            {tooSmall && <div className="hint bad">At least {formatUnits(min, 6)} USDC per buy, so every stock in the basket can fill.</div>}
            {tooBig && <div className="hint bad">At most 10,000 USDC per buy.</div>}
            {full && <div className="hint bad" data-testid="recurring-full">You have {MAX_PLANS_PER_WALLET} recurring buys, the most per wallet. Cancel one in <Link to="/portfolio">Portfolio</Link> to add another.</div>}
            {amt > 0n && !tooSmall && !tooBig && (
              <>
                <KV k="You buy">{units(amt, 6)} USDC of {d.symbol}, {f.label.toLowerCase()}</KV>
                <KV k="Starts">now: Inphinity makes the first buy, usually within 15 minutes, then every {per(freq)} from this moment</KV>
                <KV k="For">{buys} buys (about a year), or until you cancel</KV>
                <KV k="Price guard">at most {bps(cap)} above NAV per buy</KV>
                <KV k="How">{flow.quiet
                  ? <>One click: approves {units(amt * BigInt(buys), 6)} USDC for its {buys} buys and saves the plan</>
                  : <>Approve {units(amt * BigInt(buys), 6)} USDC for its {buys} buys, then save the plan</>}</KV>
              </>
            )}
            <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={close} />
            {/* Not connected: the real wallet picker (and "Log in with email", DECISIONS §57), not a dead button. */}
            {!gate.ok ? <EligibilityBox gate={gate} onConfirm={elig.confirm} /> : !address ? <ConnectButton className="block solid" testId="recurring-connect" /> : !flow.failed && (
              <TxButton
                phase={flow.phase}
                className="block solid"
                testId="recurring-submit"
                disabled={amt === 0n || tooSmall || tooBig || full}
                onClick={submit}
                label={`Start ${f.label.toLowerCase()} buys`}
              />
            )}
            <div className="note" data-testid="recurring-note">
              One buy per {per(freq)}, up to {buys}, sent straight to your wallet.<br />
              Cancel any time in Portfolio. Each buy pays the {bps(d.feeBps)} index fee.
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * The new plan's id from a createPlan receipt: the PlanCreated event for this wallet (a smart-wallet bundle can carry
 * other people's plans too). No event means the plan was not created, whatever the receipt's status says.
 */
/** Analytics properties for a plan (src/lib/analytics.ts): the frequency, the amount per buy as a bucket, the ticker. */
function planProps(amount: bigint, freq: Frequency, symbol: string): NonNullable<FlowTrack['props']> {
  return { freq, usd: usdBucket(Number(amount) / 1e6), index: symbol }
}

function planIdFrom(r: Done, rb: Address, owner: Address): bigint {
  for (const log of r.logs) {
    if (log.address.toLowerCase() !== rb.toLowerCase()) continue
    try {
      const ev = decodeEventLog({ abi: RECURRING_ABI, data: log.data, topics: log.topics })
      if (ev.eventName === 'PlanCreated' && ev.args.owner.toLowerCase() === owner.toLowerCase()) return ev.args.id
    } catch { /* another event */ }
  }
  throw new Error('The plan was not saved. Try again.')
}

// ── Wallet steps shared by setup, cancel and edit ───────────────────────────────────────────────────────────────

type Ctx = { tx: ReturnType<typeof useTx>; rb: Address; address: Address }
type Setup = {
  index: Address; symbol: string; amount: bigint; freq: Frequency; cap: number
}

const per = (fr: Frequency) => (fr === 'daily' ? 'day' : fr === 'weekly' ? 'week' : '30 days')
const readAllowance = (c: Ctx) => c.tx.client!.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'allowance', args: [c.address, c.rb] })
const readCommitted = (c: Ctx) => c.tx.client!.readContract({ address: c.rb, abi: RECURRING_ABI, functionName: 'committed', args: [c.address] })

/** Registers a plan with Inphinity's keeper (POST /api/recurring), which runs only plans made in the app. */
async function register(body: unknown) {
  const r = await fetch('/api/recurring', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not save the recurring buy.')
}

/** Plans Portfolio already tried to register in this page load. */
const synced = new Set<string>()

/**
 * Registers a just-saved plan in the background, with retries, so setup never waits on it or fails because of it
 * (Ramit, 12 Dec: the server's Base node can lag the wallet's by a block). Portfolio registers any open plan that is
 * still missing when it loads (useRecurringRows), so a plan is synced from the chain even if every retry here fails.
 */
function registerInBackground(id: bigint) {
  const delays = [2_000, 5_000, 15_000, 45_000]
  const attempt = (i: number) => setTimeout(() => {
    register({ plan: id.toString() }).catch(() => { if (i + 1 < delays.length) attempt(i + 1) })
  }, delays[i])
  attempt(0)
}

/** What the wallet's open plans still need (`committed`), and how much of it belongs to plans already past their end. */
async function needs(c: Ctx): Promise<{ committed: bigint; endedLeft: bigint }> {
  const client = c.tx.client!
  const [committed, open] = await Promise.all([
    readCommitted(c),
    client.readContract({ address: c.rb, abi: RECURRING_ABI, functionName: 'openPlansOf', args: [c.address] }),
  ])
  const views = open.length ? await client.multicall({ contracts: open.map((id) => ({ address: c.rb, abi: RECURRING_ABI, functionName: 'plans', args: [id] }) as const), allowFailure: false }) : []
  const now = nowSec()
  return { committed, endedLeft: views.reduce((sum, v) => (now >= v.end ? sum + v.remaining : sum), 0n) }
}

/**
 * The steps that set up a recurring buy: check the wallet, close plans stopped by a lowered approval (only then),
 * approve exactly what all open plans need, save the plan (once, even on a retry), and optionally buy now. The plan
 * is registered with the keeper in the background, not as a step. Every amount is read when its step runs, so an edit's stop step or a keeper buy in between is
 * accounted for (audit, 12 Dec).
 */
async function setupSteps(c: Ctx, s: Setup): Promise<StepDef[]> {
  const f = FREQUENCIES[s.freq]
  const a = s.amount
  const buys = DEFAULT_BUYS[s.freq]
  const budget = a * BigInt(buys)
  const saved = { id: 0n }
  const client = c.tx.client!
  const [have, need, mine] = await Promise.all([
    readAllowance(c), needs(c),
    client.readContract({ address: c.rb, abi: RECURRING_ABI, functionName: 'plansOf', args: [c.address] }),
  ])
  const before = mine.length
  const stopped = have < UNLIMITED && have < need.committed
  const others = stopped ? 0n : need.committed - need.endedLeft
  return [
    {
      id: 'check', title: 'Check your wallet', pending: 'Checking',
      why: `Inphinity's keeper makes the first buy, usually within 15 minutes of saving, so your wallet needs at least ${units(a, 6)} USDC now. No wallet step.`,
      run: async (phase) => {
        phase('confirming')
        const balance = await client.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [c.address] })
        if (balance < a) throw new Error(`Add at least ${units(a, 6)} USDC to your wallet first (it has ${units(balance, 6)}).`)
        return NO_HASH
      },
    },
    ...(stopped ? [{
      id: 'close-stopped', title: 'Close your stopped recurring buys', pending: 'Closing',
      why: 'Your USDC approval was lowered below what your recurring buys need, so they stopped. This closes them for good (the tokens they bought stay in your wallet) before the new plan is set up, so they can never start again.',
      run: async (phase) => {
        const [h, cm] = await Promise.all([readAllowance(c), readCommitted(c)])
        if (h >= cm) return NO_HASH
        return c.tx.write({ address: c.rb, abi: RECURRING_ABI, functionName: 'closeUnderApproved', args: [c.address] }, phase)
      },
    } satisfies StepDef] : []),
    {
      id: 'approve', title: `Approve ${units(others + budget, 6)} USDC`, pending: 'Approving USDC',
      why: others > 0n
        ? `This plan's ${buys} buys of ${units(a, 6)} (${units(budget, 6)}) plus the ${units(others, 6)} your other recurring buys still need. The recurring-buy contract still takes at most one buy per period for each plan.`
        : `This plan's ${buys} buys of ${units(a, 6)} USDC, ${units(budget, 6)} in total. The recurring-buy contract takes at most one buy per period.`,
      run: async (phase) => {
        const [h, n] = await Promise.all([readAllowance(c), needs(c)])
        if (h >= UNLIMITED) return NO_HASH
        const target = n.committed - n.endedLeft + budget
        if (h === target) return NO_HASH
        return c.tx.write({ address: BANKR.usdc, abi: erc20Abi, functionName: 'approve', args: [c.rb, target] }, phase)
      },
    },
    {
      id: 'create', title: `Set up ${units(a, 6)} USDC ${f.label.toLowerCase()}`, pending: 'Saving the plan',
      why: `Saves the plan in the recurring-buy contract: ${units(a, 6)} USDC of ${s.symbol} ${f.label.toLowerCase()}, ${buys} buys, at most ${bps(s.cap)} above NAV per buy. Inphinity's keeper makes the first buy, usually within 15 minutes, then one every ${per(s.freq)}. Cancel any time.`,
      run: async (phase) => {
        // A retry after a create that was mined but looked failed (a lost reply, a timeout) must not save a second
        // plan: reuse the one this flow already created.
        const ids = await client.readContract({ address: c.rb, abi: RECURRING_ABI, functionName: 'plansOf', args: [c.address] })
        if (ids.length > before) {
          const last = ids[ids.length - 1]
          const v = await client.readContract({ address: c.rb, abi: RECURRING_ABI, functionName: 'plans', args: [last] })
          if (!v.cancelled && v.index.toLowerCase() === s.index.toLowerCase() && v.amount === a && v.period === f.seconds) {
            saved.id = last
            registerInBackground(last)
            return NO_HASH
          }
        }
        const r = await c.tx.write({ address: c.rb, abi: RECURRING_ABI, functionName: 'createPlan', args: [s.index, a, f.seconds, buys, s.cap, RELAY!, KEEPER_FEE] }, phase)
        saved.id = planIdFrom(r, c.rb, c.address)
        registerInBackground(saved.id)
        return r
      },
    },
  ]
}

const KEPT = 'The tokens it already bought stay in your wallet.'

/**
 * The steps that stop a recurring buy. A plan is cancelled in the contract (only its owner can); with
 * `lowerApproval`, a second step sets the USDC approval to exactly what the wallet's other plans still need, read
 * after the cancel, so a keeper buy in between can never leave them short (audit, 12 Dec).
 */
async function cancelSteps(c: Ctx, r: Row, symbol: string, lowerApproval: boolean, title?: string): Promise<StepDef[]> {
  const ended = r.status === 'ended'
  const steps: StepDef[] = [{
    id: 'cancel', title: title ?? `${ended ? 'Remove ended' : 'Cancel'} ${symbol} recurring buy`, pending: ended ? 'Removing' : 'Cancelling',
    why: ended
        ? `This plan has ended. Removing it frees one of your ${MAX_PLANS_PER_WALLET} recurring-buy slots. ${KEPT}`
        : `Cancels the plan in the recurring-buy contract: no more buys. ${KEPT}`,
    run: (phase) => c.tx.write({ address: c.rb, abi: RECURRING_ABI, functionName: 'cancelPlan', args: [r.id!] }, phase),
  }]
  if (lowerApproval) {
    const have = await readAllowance(c)
    if (have < UNLIMITED && have > 0n) steps.push({
      id: 'lower-approval', title: 'Lower the USDC approval', pending: 'Lowering the approval',
      why: `Sets what the recurring-buy contract may take to exactly what your other recurring buys still need (0 if this was the last one). This plan's ${units(r.remaining ?? 0n, 6)} is no longer needed.`,
      run: async (phase) => {
        const [now, need] = await Promise.all([readAllowance(c), readCommitted(c)])
        if (now <= need) return NO_HASH
        return c.tx.write({ address: BANKR.usdc, abi: erc20Abi, functionName: 'approve', args: [c.rb, need] }, phase)
      },
    })
  }
  return steps
}

/**
 * Edit = stop the old plan, then set up the new one with the same index and cost cap. Cancelling first means the
 * 5-plan limit never blocks an edit; the setup's approve step then sets the approval to exactly what the new plan and
 * the other plans need. Like every plan, the new one starts the moment it is saved (Ramit, 12 Dec), so its first buy
 * runs within its first period even if the old plan already bought this period; the edit form says so.
 */
async function editSteps(c: Ctx, r: Row, symbol: string, amount: bigint, freq: Frequency): Promise<StepDef[]> {
  const stop = await cancelSteps(c, r, symbol, false, `Stop the current ${symbol} plan`)
  const start = await setupSteps(c, { index: r.index, symbol, amount, freq, cap: r.maxCostBps })
  return [...stop, ...start.filter((x) => x.id !== 'check')]
}

// ── Your recurring buys (Portfolio, and the index page for that index) ──────────────────────────────────────────

type Row = {
  /** The history key (src/lib/recurring.ts `planKey`). */
  hkey: string
  key: string; kind: 'plan'; index: Address; amount: bigint; period: number; next: number | 'now'
  maxCostBps: number
  /** active: buying; ended: past its end date, or its last buy is done (holds a slot until removed); cancelled. */
  status: 'active' | 'ended' | 'cancelled'
  /** Closed after its last buy (shown as completed, not cancelled). */
  completed?: boolean
  /** Hasn't bought yet: the keeper makes the first buy, usually within 15 minutes of saving. */
  firstPending?: boolean
  /** Open but not registered with the keeper (its registration failed): shown with "Turn on". */
  unregistered?: boolean
  /** Why a plan stopped although nobody cancelled it (the USDC approval was lowered below what it needed). */
  stopped?: string
  /** Approval plans: buys left (exact, from the contract) and USDC still to buy. */
  buysLeft?: number; remaining?: bigint; id?: bigint
  /** The keeper paused this wallet (a real buy burned its gas after its simulation passed; a backstop that shouldn't fire). */
  paused?: { until: number; reason: string }
}

/** Every recurring buy of the connected wallet, from the contract (`plansOf`), plus any pause from /api/recurring. */
function useRecurringRows() {
  const { address } = useAccount()
  const tx = useTx()
  const rb = RECURRING_ADDRESS
  return useQuery({
    queryKey: ['recurring', rb, address],
    enabled: !!rb && !!address && !!tx.client,
    staleTime: 30_000,
    queryFn: async (): Promise<Row[]> => {
      const client = tx.client!
      const me = address!.toLowerCase()
      const now = nowSec()
      const rows: Row[] = []
      // Only this wallet's own plans (plansOf), never a walk over every plan ever created (spam can't hide them): every
      // open one (at most 5), plus the latest 50 for history.
      const [all, openIds] = await Promise.all([
        client.readContract({ address: rb!, abi: RECURRING_ABI, functionName: 'plansOf', args: [address!] }),
        client.readContract({ address: rb!, abi: RECURRING_ABI, functionName: 'openPlansOf', args: [address!] }),
      ])
      const ids = [...new Set([...openIds, ...all.slice(-50)])].sort((x, y) => (x < y ? -1 : 1))
      const plans = ids.length ? await client.multicall({ contracts: ids.map((id) => ({ address: rb!, abi: RECURRING_ABI, functionName: 'plans', args: [id] }) as const), allowFailure: true }) : []
      const [allowance, committed] = await Promise.all([
        client.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'allowance', args: [address!, rb!] }),
        client.readContract({ address: rb!, abi: RECURRING_ABI, functionName: 'committed', args: [address!] }),
      ])
      const underApproved = allowance < committed
      plans.forEach((r, i) => {
        if (r.status !== 'success') return
        const v = r.result
        if (v.owner.toLowerCase() !== me) return
        const nextAt = v.start + v.nextWindow * v.period
        // Buys that can still happen: periods left, never more than the budget left (skipped periods are gone).
        const periodsLeft = Math.max(0, Math.floor((v.end - v.start) / v.period) - v.nextWindow)
        const buysLeft = Math.min(Number(v.remaining / v.amount), periodsLeft)
        const open = !v.cancelled && now < v.end && nextAt < v.end
        rows.push({
          hkey: planKey(ids[i]), key: `plan-${ids[i]}`, kind: 'plan', id: ids[i], index: v.index, amount: v.amount, period: v.period, maxCostBps: v.maxCostBps,
          next: nextAt <= now ? 'now' : nextAt, buysLeft, remaining: v.remaining, firstPending: v.nextWindow === 0,
          status: v.cancelled || (open && underApproved) ? 'cancelled' : open ? 'active' : 'ended',
          completed: v.cancelled && v.remaining === 0n,
          stopped: open && underApproved ? 'stopped: the USDC approval was lowered' : undefined,
        })
      })
      type Status = { paused?: { until: number; reason: string } | null; registered?: string[] }
      const res: Status = await fetch(`/api/recurring?account=${address}`)
        .then((x) => (x.ok ? (x.json() as Promise<Status>) : {}))
        .catch(() => ({}))
      for (const r of rows) {
        if (res.paused) r.paused = res.paused
        if (res.registered && r.status === 'active' && !res.registered.includes(r.hkey)) r.unregistered = true
      }
      // Sync from the chain: an open plan the keeper doesn't know yet (its background registration failed, or it was
      // saved in another tab) is registered here, once per page load. "Turn on" stays as the fallback if this fails.
      await Promise.all(rows.filter((r) => r.unregistered && r.id !== undefined && !synced.has(r.hkey)).map((r) => {
        synced.add(r.hkey)
        return register({ plan: r.id!.toString() }).then(() => { r.unregistered = false }, () => undefined)
      }))
      return rows
    },
  })
}

/** The wallet's recurring-buy history: buys done and failed tries (/api/recurring?history=1). */
function useRecurringHistory() {
  const { address } = useAccount()
  return useQuery({
    queryKey: ['recurring-history', address],
    enabled: !!RECURRING_ADDRESS && !!address,
    staleTime: 60_000,
    queryFn: (): Promise<RecurringHistory> => fetch(`/api/recurring?account=${address}&history=1`)
      .then((x) => (x.ok ? (x.json() as Promise<RecurringHistory>) : { buys: [], attempts: [] }))
      .catch(() => ({ buys: [], attempts: [] })),
  })
}

function when(t: number) {
  return new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/**
 * The connected wallet's recurring buys with Cancel, Edit, Top up, Remove and each one's history. Portfolio shows all
 * of them, with cancelled ones folded away; the index page shows only that index's active and ended ones
 * (`onlyIndex`), above the setup form, and nothing when there are none.
 */
export function RecurringManager({ symbolOf, onlyIndex }: { symbolOf: (index: Address) => string; onlyIndex?: Address }) {
  const rows = useRecurringRows()
  const hist = useRecurringHistory()
  const tx = useTx()
  const flow = useFlow()
  const qc = useQueryClient()
  const { address } = useAccount()
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ key: string; amount: string; freq: Frequency } | null>(null)
  // Edit starts a new plan, so it has the same location and eligibility gate as setting one up (security review,
  // 12 Dec, finding 9). Cancel and Remove stay open everywhere.
  const elig = useEligibility()
  const gate = gateFor(elig, 'buy')
  if (!RECURRING_ADDRESS || !address) return null
  const rb = RECURRING_ADDRESS
  const c: Ctx = { tx, rb, address }
  const refresh = () => {
    flow.reset(); setEdit(null)
    void qc.invalidateQueries({ queryKey: ['recurring'] }); void qc.invalidateQueries({ queryKey: ['recurring-history'] })
  }

  const all = (rows.data ?? []).filter((r) => !onlyIndex || r.index.toLowerCase() === onlyIndex.toLowerCase())
  const live = all.filter((r) => r.status !== 'cancelled')
  const gone = onlyIndex ? [] : all.filter((r) => r.status === 'cancelled')
  if (onlyIndex && live.length === 0) return null

  // Analytics: the index page's box shows one index's plans, Portfolio shows all of them.
  const where = onlyIndex ? 'index' : 'portfolio'
  const cancel = (r: Row) => void flow.go(() => cancelSteps(c, r, symbolOf(r.index), true), refresh, {},
    { flow: 'recurring_cancel', props: { action: r.status === 'ended' ? 'remove' : 'cancel', index: symbolOf(r.index) } })
  // A plan whose registration failed (e.g. the wallet had no USDC yet): register it again, no wallet step.
  const turnOn = (r: Row) => {
    track('recurring_turn_on_clicked', { where })
    void register({ plan: r.id!.toString() })
      .then(() => { toast.success('Automatic buys are on for this plan.'); refresh() })
      .catch((e: unknown) => {
        track('recurring_turn_on_failed', { reason: failureReason(e) })
        toast.error(e instanceof Error ? e.message : 'Could not turn it on. Try again.')
      })
  }
  const saveEdit = (r: Row, amount: bigint, freq: Frequency) => {
    if (gate.ok) void flow.go(() => editSteps(c, r, symbolOf(r.index), amount, freq), refresh, {},
      { flow: 'recurring_edit', props: planProps(amount, freq, symbolOf(r.index)) })
  }
  const row = (r: Row) => {
    const f = frequencyOf(r.period)
    const timeline = hist.data ? buildTimeline(r.hkey, r.period, hist.data, nowSec()) : []
    const bought = timeline.filter((e) => e.kind === 'bought')
    const spent = bought.reduce((sum, e) => sum + (e.kind === 'bought' ? e.usdcRaw : 0n), 0n)
    const opened = openKey === r.key
    const editing = edit?.key === r.key ? edit : null
    const editAmt = editing ? parse(editing.amount, 6) : 0n
    const editBad = !!editing && editing.amount !== '' && (editAmt < MIN_PLAN_USDC || editAmt > MAX_PLAN_USDC)
    const unchanged = !!editing && editAmt === r.amount && FREQUENCIES[editing.freq].seconds === r.period
    const summary = (
      <button className="link" data-testid="recurring-history-toggle" onClick={() => { if (!opened) track('recurring_history_opened', { where, buys: bought.length }); setOpenKey(opened ? null : r.key) }}>
        {bought.length} bought{bought.length ? ` · ${units(spent, 6)} USDC in` : ''} · {opened ? 'hide' : 'history'}
      </button>
    )
    const next = r.stopped ?? (r.completed ? 'completed' : r.status === 'cancelled' ? 'cancelled' : r.status === 'ended' ? 'ended'
      : r.unregistered ? 'not turned on' : r.paused ? `paused until ${when(r.paused.until)}` : r.next === 'now' ? (r.firstPending ? 'first buy within ~15 min' : 'due now') : when(r.next))
    const pausedNote = r.status === 'active' && r.paused && (
      <div className="hint bad" data-testid="recurring-paused">
        Inphinity paused buys from this wallet until {when(r.paused.until)}: {r.paused.reason}.
      </div>
    )
    const actions = (
      <>
        {r.unregistered && <button className="btn solid" disabled={flow.busy} data-testid="recurring-turn-on" onClick={() => turnOn(r)}>Turn on</button>}{' '}
        {r.status === 'active' && (
          <button className="btn" disabled={flow.busy} data-testid="recurring-edit"
            onClick={() => {
              if (!editing) track('recurring_edit_opened', { where })
              setEdit(editing ? null : { key: r.key, amount: formatUnits(r.amount, 6), freq: frequencyOf(r.period) ?? 'weekly' })
            }}>
            {editing ? 'Close' : 'Edit'}
          </button>
        )}{' '}
        {r.status !== 'cancelled' && (
          <button className="btn" disabled={flow.busy} data-testid="recurring-cancel" onClick={() => cancel(r)}>{r.status === 'ended' ? 'Remove' : 'Cancel'}</button>
        )}
      </>
    )
    const editor = editing && (
      <div data-testid="recurring-edit-form">
        <div className="seg" style={{ gridTemplateColumns: '1fr 1fr 1fr' }} role="tablist" aria-label="How often">
          {(Object.keys(FREQUENCIES) as Frequency[]).map((k) => (
            <button key={k} className={editing.freq === k ? 'on' : ''} disabled={flow.busy} onClick={() => { if (k !== editing.freq) track('recurring_freq_selected', { freq: k, where: 'edit' }); setEdit({ ...editing, freq: k }) }}>{FREQUENCIES[k].label}</button>
          ))}
        </div>
        <AmountInput id={`recurring-edit-${r.key}`} value={editing.amount} onChange={(v) => { if (!flow.busy) setEdit({ ...editing, amount: v }) }} unit="USDC" bad={editBad} />
        {editBad && <div className="hint bad">Between 5 and 10,000 USDC per buy.</div>}
        <div className="note">
          Saving stops this plan and sets up the new one (cancel, approve, then save), same index and price guard.
          The new plan starts when you save it: {editing.freq === frequencyOf(r.period) ? '' : 'a new schedule, '}{DEFAULT_BUYS[editing.freq]} buys, approving {units((editAmt > 0n ? editAmt : r.amount) * BigInt(DEFAULT_BUYS[editing.freq]), 6)} USDC for them. Its first buy runs in its first period{r.next === 'now' ? '' : ', even though this plan already bought this period'}. {KEPT}
        </div>
        {!gate.ok ? <EligibilityBox gate={gate} onConfirm={elig.confirm} /> : (
          <button className="btn solid" data-testid="recurring-edit-save" disabled={flow.busy || editBad || editAmt === 0n || unchanged}
            onClick={() => saveEdit(r, editAmt, editing.freq)}>
            Save: {editAmt > 0n ? `${units(editAmt, 6)} USDC ` : ''}{FREQUENCIES[editing.freq].label.toLowerCase()}
          </button>
        )}
      </div>
    )
    const history = opened && (
      <div className="rec-hist" data-testid="recurring-history">
        {timeline.length === 0 && <div className="muted">{r.unregistered ? 'Not turned on yet: press Turn on to let Inphinity run it.' : 'No buys yet. The first runs in its first period, once prices are fresh (usually within 15 minutes).'}</div>}
        {timeline.map((e) => (
          <div key={`${e.kind}-${e.at}`}>
            <span className="mono">{when(e.at)}</span>{' '}
            {e.kind === 'bought' && <>✓ Bought {units(e.usdcRaw, 6)} USDC → {Number(formatUnits(e.sharesRaw, 18)).toFixed(4)} {symbolOf(r.index)}
              {e.retries > 0 && <span className="muted"> (after {e.retries} failed {e.retries === 1 ? 'try' : 'tries'})</span>}{' '}
              <a href={`${EXPLORER}/tx/${e.txHash}`} target="_blank" rel="noreferrer">tx ↗</a></>}
            {e.kind === 'retrying' && <span>… Retrying every 15 min: {e.reason} ({e.tries} {e.tries === 1 ? 'try' : 'tries'} so far)</span>}
            {e.kind === 'skipped' && <span className="skip">✗ Skipped this period: {e.reason}</span>}
          </div>
        ))}
      </div>
    )
    // The index page's box is narrow: one card per plan instead of the table.
    if (onlyIndex) return (
      <div key={r.key} className={`rec-card ${r.status === 'active' ? '' : 'muted'}`} data-testid={`recurring-row-${r.kind}`}>
        <div className="rec-line"><b>{units(r.amount, 6)} USDC {f ? FREQUENCIES[f].label.toLowerCase() : `every ${Math.round(r.period / 86_400)} days`}</b><span>{next === 'due now' || next.startsWith('first buy') || next === 'ended' || next.startsWith('paused') ? next : `next ${next}`}</span></div>
        <div className="rec-line"><span className="rec-sum">{summary}</span><span className="rec-actions">{actions}</span></div>
        {pausedNote}
        {editor}
        {history}
      </div>
    )
    return (
      <Fragment key={r.key}>
        <tr data-testid={`recurring-row-${r.kind}`} className={r.status === 'active' ? undefined : 'muted'}>
          <td>
            <Link to={`/index/${r.index}`} className="idx-sym">{symbolOf(r.index)}</Link>
            <div className="rec-sum">{summary}</div>
          </td>
          <td className="r mono">{units(r.amount, 6)} USDC</td>
          <td>{f ? FREQUENCIES[f].label : `${Math.round(r.period / 86_400)} days`}</td>
          <td>{next}</td>
          <td className="hide-sm">{r.status === 'active' ? `${r.buysLeft} buy${r.buysLeft === 1 ? '' : 's'} left` : '–'}</td>
          <td className="r">{actions}</td>
        </tr>
        {pausedNote && <tr><td colSpan={6}>{pausedNote}</td></tr>}
        {editor && <tr><td colSpan={6}>{editor}</td></tr>}
        {history && <tr><td colSpan={6}>{history}</td></tr>}
      </Fragment>
    )
  }

  const head = <thead><tr><th>Index</th><th className="r">Each buy</th><th>How often</th><th>Next buy</th><th className="hide-sm">Left</th><th></th></tr></thead>
  if (onlyIndex) return (
    <div data-testid="recurring-plans-index">
      <div className="lbl"><span>Your recurring buys of {symbolOf(onlyIndex)}</span></div>
      {live.map(row)}
      <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={refresh} />
      <div className="lbl"><span>Add another</span></div>
    </div>
  )
  return (
    <>
      <div className="eyebrow sect">B / recurring buys</div>
      <div className="scroll-x">
        <table className="board" data-testid="recurring-plans">
          {head}
          <tbody>
            {rows.isLoading && <tr><td colSpan={6}><span className="skel" style={{ width: '100%' }} /></td></tr>}
            {rows.data && live.length === 0 && <tr><td colSpan={6} className="muted">No recurring buys yet. Open an index and set one up under Buy.</td></tr>}
            {live.map(row)}
          </tbody>
        </table>
      </div>
      {gone.length > 0 && (
        <details className="rec-gone" data-testid="recurring-cancelled">
          <summary>Finished and cancelled ({gone.length})</summary>
          <div className="scroll-x">
            <table className="board">{head}<tbody>{gone.map(row)}</tbody></table>
          </div>
        </details>
      )}
      <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={refresh} />
    </>
  )
}

/** Portfolio's section: every recurring buy of the wallet. */
export function RecurringPlans({ symbolOf }: { symbolOf: (index: Address) => string }) {
  return <RecurringManager symbolOf={symbolOf} />
}
