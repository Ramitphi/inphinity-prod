import { Fragment, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, useCapabilities, useReadContract, useSignTypedData } from 'wagmi'
import { decodeEventLog, erc20Abi, formatUnits, isAddress, type Address, type Hex } from 'viem'
import { appChain } from '../config'
import { BANKR, estimateMinBuy, type IndexDetail } from '../lib/bankr'
import { EligibilityBox, gateFor, useEligibility } from '../lib/compliance'
import { EXPLORER, bps, parse, units } from '../lib/format'
import {
  APPROVAL_PERIODS, MAX_PLANS_PER_WALLET, RECURRING_KEEPER, MIN_PLAN_USDC, FREQUENCIES, MAX_PLAN_USDC, RECURRING_ABI, RECURRING_BUY, SPEND_PERMISSION_ABI, SPEND_PERMISSION_MANAGER,
  buildTimeline, decodePlanExtra, defaultMaxCostBps, permissionKey, planKey, type RecurringHistory, frequencyOf, newPermission, permissionFromJson, permissionToJson, spendPermissionTypedData,
  type Frequency, type SpendPermission,
} from '../lib/recurring'
import { useFlow, useTx, type Done, type StepDef } from '../lib/tx'
import { Link } from '../lib/router'
import { AmountInput, KV, TxButton } from './ui'
import { Stepper } from './Flow'

/** The RecurringBuy deployment: VITE_RECURRING_ADDRESS (staging) or the address in src/lib/recurring.ts. */
export const RECURRING_ADDRESS: Address | null = (() => {
  const v = import.meta.env.VITE_RECURRING_ADDRESS?.trim()
  return v && isAddress(v) ? v : RECURRING_BUY
})()

/** The keeper new plans name as executor: VITE_RECURRING_KEEPER (staging) or RECURRING_KEEPER in src/lib/recurring.ts. */
const KEEPER: Address | null = (() => {
  const v = import.meta.env.VITE_RECURRING_KEEPER?.trim()
  return v && isAddress(v) ? v : RECURRING_KEEPER
})()
const NO_EXECUTOR = '0x0000000000000000000000000000000000000000' as Address

const ONE_YEAR = 365 * 86_400
const nowSec = () => Math.floor(Date.now() / 1000)
const NO_HASH = { hash: '' as Hex, logs: [] } satisfies Done

/**
 * True for a Coinbase Smart Wallet (Base Account): the Coinbase connector, and a wallet that reports atomic batching on
 * Base in `wallet_getCapabilities` (EIP-5792), which only the smart wallet does. Those get the spend-permission flow;
 * every other wallet (and Coinbase Wallet with a plain account) gets the approval flow (DECISIONS §50).
 * Asked of the wallet, not read from `useTx().batching`: the app sends plain transactions only (§40), so that switch is
 * always off.
 */
export function useSmartWallet() {
  const { connector, address } = useAccount()
  const coinbase = connector?.id === 'coinbaseWalletSDK'
  const { data } = useCapabilities({
    account: address, chainId: appChain.id,
    query: { enabled: coinbase && !!address, retry: false, staleTime: 5 * 60_000 },
  })
  const atomic = (data as { atomic?: { status?: string } } | undefined)?.atomic?.status
  return coinbase && (atomic === 'supported' || atomic === 'ready')
}

/** Setup box on the index page: amount, how often, and the wallet steps for this wallet type. */
export function RecurringBox({ detail: d }: { detail: IndexDetail }) {
  const rb = RECURRING_ADDRESS
  const { address } = useAccount()
  const tx = useTx()
  const flow = useFlow()
  const elig = useEligibility()
  const gate = gateFor(elig, 'buy')
  const smart = useSmartWallet()
  const qc = useQueryClient()
  const { signTypedDataAsync } = useSignTypedData()
  const [amount, setAmount] = useState('')
  const [freq, setFreq] = useState<Frequency>('weekly')
  const [done, setDone] = useState<{ firstBuy?: Hex } | null>(null)
  // The contract caps open approval plans per wallet (MAX_PLANS_PER_OWNER); say so before the wallet opens.
  const open = useReadContract({
    address: rb ?? undefined, abi: RECURRING_ABI, functionName: 'openPlans', args: address ? [address] : undefined,
    chainId: appChain.id, query: { enabled: !!rb && !!address && !smart },
  })
  if (!rb) return null

  const amt = parse(amount, 6)
  const minBuy = estimateMinBuy(d.components.length, d.feeBps)
  const min = minBuy > MIN_PLAN_USDC ? minBuy : MIN_PLAN_USDC
  const tooSmall = amt > 0n && amt < min
  const tooBig = amt > MAX_PLAN_USDC
  const full = !smart && (open.data ?? 0n) >= BigInt(MAX_PLANS_PER_WALLET)
  const cap = defaultMaxCostBps(d.feeBps)
  const periods = APPROVAL_PERIODS[freq]
  const f = FREQUENCIES[freq]

  async function plan(a: bigint, fr: Frequency): Promise<StepDef[]> {
    const now = nowSec()
    if (smart) {
      const p = newPermission({ account: address!, spender: rb!, index: d.address, amount: a, frequency: fr, maxCostBps: cap, now, executor: KEEPER })
      const signed = { signature: '0x' as Hex }
      return [
        {
          id: 'sign', title: `Allow ${units(a, 6)} USDC ${f.label.toLowerCase()} for ${d.symbol}`, pending: 'Saving',
          why: `A spend permission in your Coinbase Smart Wallet: Inphinity's recurring-buy contract may take at most ${units(a, 6)} USDC per ${fr === 'daily' ? 'day' : fr === 'weekly' ? 'week' : '30 days'}, only to buy ${d.symbol} for you, for one year. Your wallet enforces the limit. No transaction and no fee.`,
          run: async (phase) => {
            phase('wallet')
            const signature = await signTypedDataAsync({ ...spendPermissionTypedData(p, appChain.id) })
            signed.signature = signature
            phase('confirming')
            const r = await fetch('/api/recurring', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ permission: permissionToJson(p), signature }) })
            if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not save the recurring buy.')
            return NO_HASH
          },
        },
        {
          id: 'first', title: 'First buy now', pending: 'Buying',
          why: `Runs the first ${units(a, 6)} USDC buy from your wallet right away. If it can't run now (for example while prices refresh), Inphinity runs it within 15 minutes.`,
          run: (phase) => tx.write({ address: rb!, abi: RECURRING_ABI, functionName: 'buyWithPermission', args: [p, signed.signature, 0n] }, phase),
        },
      ]
    }
    const need = a * BigInt(periods)
    const allowance = await tx.client!.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'allowance', args: [address!, rb!] })
    const saved = { id: 0n }
    const create: StepDef = {
      id: 'create', title: `Set up ${units(a, 6)} USDC ${f.label.toLowerCase()}`, pending: 'Saving the plan',
      why: `Saves the plan in the recurring-buy contract: ${units(a, 6)} USDC of ${d.symbol} ${f.label.toLowerCase()} for one year, at most ${bps(cap)} above NAV per buy. Cancel any time.`,
      run: async (phase) => {
        const r = await tx.write({ address: rb!, abi: RECURRING_ABI, functionName: 'createPlan', args: [d.address, a, f.seconds, 0, now + ONE_YEAR, cap, KEEPER ?? NO_EXECUTOR] }, phase)
        saved.id = planIdFrom(r, rb!)
        return r
      },
    }
    return [
      ...(allowance < need ? [{
        id: 'approve', title: `Approve ${units(need, 6)} USDC`, pending: 'Approving USDC',
        why: `Lets the recurring-buy contract take USDC for the next ${periods} buys (${units(a, 6)} each), never more than one buy per period. Top it up later from Portfolio; remove it any time in your wallet.`,
        run: (phase) => tx.write({ address: BANKR.usdc, abi: erc20Abi, functionName: 'approve', args: [rb!, need] }, phase),
      } satisfies StepDef] : []),
      create,
      {
        id: 'first', title: 'First buy now', pending: 'Buying',
        why: `Runs the first buy from your wallet right away. If it can't run now, Inphinity runs it within 15 minutes.`,
        run: (phase) => tx.write({ address: rb!, abi: RECURRING_ABI, functionName: 'buyPlan', args: [saved.id, 0n] }, phase),
      },
    ]
  }

  const submit = () => {
    if (!address || amt === 0n || !gate.ok || tooSmall || tooBig || full) return
    const a = amt, fr = freq
    setDone(null)
    void flow.go(() => plan(a, fr), (r) => {
      const firstBuy = r[r.length - 1]?.hash || undefined
      setDone({ firstBuy })
      // File the first buy in the history (the server reads it from the receipt; the keeper logs the rest).
      if (firstBuy) void fetch('/api/recurring', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ buyTx: firstBuy }) })
        .then(() => qc.invalidateQueries({ queryKey: ['recurring-history'] })).catch(() => {})
      setAmount('')
      void qc.invalidateQueries({ queryKey: ['recurring'] })
      void open.refetch()
    })
  }
  // A failed first buy still leaves a working plan: say so instead of a bare error.
  const setupDone = flow.steps.length > 0 && flow.steps.slice(0, -1).every((s) => s.status === 'done')
  const firstFailed = setupDone && flow.steps[flow.steps.length - 1].status === 'failed'
  const close = () => { setDone(null); flow.reset() }
  const inFlow = flow.steps.length > 0

  return (
    <div className="box" data-testid="recurring">
      <h3>Recurring buy</h3>
      <div className="in">
        {done ? (
          <div className="success" data-testid="recurring-done" role="status">
            <h4>Recurring buy set up</h4>
            <div className="kv"><span>Plan</span><b>{f.label}, {d.symbol}</b></div>
            {done.firstBuy && <div className="kv"><span>First buy</span><b><a href={`${EXPLORER}/tx/${done.firstBuy}`} target="_blank" rel="noopener noreferrer">Basescan ↗</a></b></div>}
            <div className="row-actions">
              <Link className="btn" to="/portfolio">Manage in Portfolio</Link>
              <button className="btn" onClick={close}>Done</button>
            </div>
          </div>
        ) : (
          <>
            <div className="seg" style={{ gridTemplateColumns: '1fr 1fr 1fr' }} role="tablist" aria-label="How often">
              {(Object.keys(FREQUENCIES) as Frequency[]).map((k) => (
                <button key={k} className={freq === k ? 'on' : ''} disabled={inFlow} data-testid={`recurring-${k}`} onClick={() => setFreq(k)}>{FREQUENCIES[k].label}</button>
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
                <KV k="For">one year, or until you cancel</KV>
                <KV k="Price guard">at most {bps(cap)} above NAV per buy</KV>
                <KV k="How">{smart ? 'Spend permission in your Coinbase Smart Wallet' : `Approve ${units(amt * BigInt(periods), 6)} USDC (${periods} buys), then save the plan`}</KV>
              </>
            )}
            <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={close} />
            {firstFailed && (
              <div className="info" data-testid="recurring-first-failed">
                Your recurring buy is set up. The first buy couldn't run from here just now; Inphinity runs it within 15
                minutes. <Link to="/portfolio">See it in Portfolio</Link>
              </div>
            )}
            {!gate.ok ? <EligibilityBox gate={gate} onConfirm={elig.confirm} /> : !flow.failed && (
              <TxButton
                phase={flow.phase}
                className="block solid"
                testId="recurring-submit"
                disabled={!address || amt === 0n || tooSmall || tooBig || full}
                onClick={submit}
                label={!address ? 'Connect wallet' : `Start ${f.label.toLowerCase()} buys`}
              />
            )}
            <div className="note">
              {smart
                ? 'Your Coinbase Smart Wallet holds the limit: one buy per period, never more. Cancel any time from Portfolio or your wallet.'
                : `Works with any wallet. The recurring-buy contract takes at most one buy per period and sends the ${d.symbol} straight to your wallet. Cancel any time from Portfolio.`}
              {' '}Buys run when the market's prices are fresh; a buy that can't run waits and retries within its period. Each buy pays the index fee ({bps(d.feeBps)}), like any buy.
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** The new plan's id from a createPlan receipt. */
function planIdFrom(r: Done, rb: Address): bigint {
  for (const log of r.logs) {
    if (log.address.toLowerCase() !== rb.toLowerCase()) continue
    try {
      const ev = decodeEventLog({ abi: RECURRING_ABI, data: log.data, topics: log.topics })
      if (ev.eventName === 'PlanCreated') return ev.args.id
    } catch { /* another event */ }
  }
  throw new Error('The plan was saved, but its id could not be read. Open Portfolio to run it.')
}

// ── Portfolio: your recurring buys ───────────────────────────────────────────────────────────────────────────────

type Row = {
  /** The history key (src/lib/recurring.ts `planKey` / `permissionKey`). */
  hkey: string
  key: string; kind: 'plan' | 'permission'; index: Address; amount: bigint; period: number; next: number | 'now'
  funded?: number; id?: bigint; permission?: SpendPermission; active: boolean
}

/** Every recurring buy of the connected wallet: approval plans from the contract, permissions from /api/recurring. */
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
      const count = Number(await client.readContract({ address: rb!, abi: RECURRING_ABI, functionName: 'planCount' }))
      const ids = Array.from({ length: count }, (_, i) => BigInt(i + 1))
      const plans = count ? await client.multicall({ contracts: ids.map((id) => ({ address: rb!, abi: RECURRING_ABI, functionName: 'plans', args: [id] }) as const), allowFailure: true }) : []
      const allowance = await client.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'allowance', args: [address!, rb!] })
      plans.forEach((r, i) => {
        if (r.status !== 'success') return
        const [owner, start, end, , index, period, nextWindow, cancelled, amount] = r.result
        if (owner.toLowerCase() !== me || cancelled) return
        // An ended plan still holds one of the wallet's MAX_PLANS_PER_WALLET slots until it is cancelled, so it stays
        // listed (inactive) with a Remove button instead of vanishing.
        const nextAt = start + nextWindow * period
        rows.push({
          hkey: planKey(ids[i]), key: `plan-${ids[i]}`, kind: 'plan', id: ids[i], index, amount, period, next: nextAt <= now ? 'now' : nextAt,
          funded: Number(allowance / amount), active: now < end,
        })
      })
      type Stored = { items?: { permission: Parameters<typeof permissionFromJson>[0] }[] }
      const res: Stored = await fetch(`/api/recurring?account=${address}`)
        .then((x) => (x.ok ? (x.json() as Promise<Stored>) : { items: [] }))
        .catch(() => ({ items: [] }))
      const perms = (res.items ?? []).map((i) => permissionFromJson(i.permission))
      const reads = perms.length ? await client.multicall({
        contracts: perms.flatMap((p) => [
          { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'isRevoked', args: [p] },
          { address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'getCurrentPeriod', args: [p] },
        ] as const),
        allowFailure: true,
      }) : []
      perms.forEach((p, i) => {
        const revoked = reads[2 * i]?.status === 'success' && reads[2 * i].result === true
        if (revoked || now >= p.end) return
        const period = reads[2 * i + 1]
        const spent = period?.status === 'success' ? (period.result as { end: number; spend: bigint }) : undefined
        rows.push({
          hkey: permissionKey(p), key: `perm-${p.salt}`, kind: 'permission', index: decodePlanExtra(p.extraData).index, amount: p.allowance, period: p.period,
          next: spent && spent.spend >= p.allowance ? spent.end + 1 : 'now', permission: p, active: true,
        })
      })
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

const when = (t: number) => new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function RecurringPlans({ symbolOf }: { symbolOf: (index: Address) => string }) {
  const rows = useRecurringRows()
  const hist = useRecurringHistory()
  const [openKey, setOpenKey] = useState<string | null>(null)
  const tx = useTx()
  const flow = useFlow()
  const qc = useQueryClient()
  if (!RECURRING_ADDRESS) return null
  const rb = RECURRING_ADDRESS
  const refresh = () => { flow.reset(); void qc.invalidateQueries({ queryKey: ['recurring'] }) }

  /**
   * Cancel. For an approval plan that is the wallet's last open one, a second step sets the USDC approval to the
   * recurring-buy contract back to zero, so nothing lingers (DECISIONS §50). With other approval plans still open the
   * approval stays, because they share it.
   */
  const cancel = (r: Row) => void flow.go(async () => {
    const steps: StepDef[] = [{
      id: 'cancel', title: `${r.active ? 'Cancel' : 'Remove ended'} ${symbolOf(r.index)} recurring buy`, pending: r.active ? 'Cancelling' : 'Removing',
      why: r.kind === 'permission' ? 'Revokes the spend permission in your wallet. No more buys.'
        : r.active ? 'Cancels the plan in the recurring-buy contract. No more buys.'
          : `This plan has ended. Removing it frees one of your ${MAX_PLANS_PER_WALLET} recurring-buy slots.`,
      run: (phase) => r.kind === 'permission'
        ? tx.write({ address: SPEND_PERMISSION_MANAGER, abi: SPEND_PERMISSION_ABI, functionName: 'revoke', args: [r.permission!] }, phase)
        : tx.write({ address: rb, abi: RECURRING_ABI, functionName: 'cancelPlan', args: [r.id!] }, phase),
    }]
    const othersOpen = (rows.data ?? []).some((x) => x.kind === 'plan' && x.active && x.key !== r.key)
    if (r.kind === 'plan' && !othersOpen) {
      const have = await tx.client!.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'allowance', args: [tx.address!, rb] })
      if (have > 0n) steps.push({
        id: 'revoke-approval', title: 'Remove the USDC approval', pending: 'Removing the approval',
        why: `Sets what the recurring-buy contract may take from your wallet back to 0 (it was ${units(have, 6)} USDC). This was your last recurring buy funded by an approval.`,
        run: (phase) => tx.write({ address: BANKR.usdc, abi: erc20Abi, functionName: 'approve', args: [rb, 0n] }, phase),
      })
    }
    return steps
  }, refresh)

  const topUp = (r: Row) => {
    const f = frequencyOf(r.period) ?? 'weekly'
    const add = r.amount * BigInt(APPROVAL_PERIODS[f])
    void flow.go(async () => {
      const have = await tx.client!.readContract({ address: BANKR.usdc, abi: erc20Abi, functionName: 'allowance', args: [tx.address!, rb] })
      return [{
        id: 'topup', title: `Approve ${units(have + add, 6)} USDC`, pending: 'Approving USDC',
        why: `Lets the recurring-buy contract take USDC for ${APPROVAL_PERIODS[f]} more buys. It still takes at most one buy per period.`,
        run: (phase) => tx.write({ address: BANKR.usdc, abi: erc20Abi, functionName: 'approve', args: [rb, have + add] }, phase),
      }]
    }, refresh)
  }

  return (
    <>
      <div className="eyebrow sect">B / recurring buys</div>
      <div className="scroll-x">
        <table className="board" data-testid="recurring-plans">
          <thead><tr><th>Index</th><th className="r">Each buy</th><th>How often</th><th>Next buy</th><th className="hide-sm">Funded by</th><th></th></tr></thead>
          <tbody>
            {rows.isLoading && <tr><td colSpan={6}><span className="skel" style={{ width: '100%' }} /></td></tr>}
            {rows.data?.length === 0 && <tr><td colSpan={6} className="muted">No recurring buys yet. Open an index and set one up under Buy.</td></tr>}
            {rows.data?.map((r) => {
              const f = frequencyOf(r.period)
              const timeline = hist.data ? buildTimeline(r.hkey, r.period, hist.data, nowSec()) : []
              const bought = timeline.filter((e) => e.kind === 'bought')
              const spent = bought.reduce((sum, e) => sum + (e.kind === 'bought' ? e.usdcRaw : 0n), 0n)
              const opened = openKey === r.key
              return (
                <Fragment key={r.key}>
                <tr data-testid={`recurring-row-${r.kind}`} className={r.active ? undefined : 'muted'}>
                  <td>
                    <Link to={`/index/${r.index}`} className="idx-sym">{symbolOf(r.index)}</Link>
                    <div className="rec-sum">
                      <button className="link" data-testid="recurring-history-toggle" onClick={() => setOpenKey(opened ? null : r.key)}>
                        {bought.length} bought{bought.length ? ` · ${units(spent, 6)} USDC in` : ''} · {opened ? 'hide' : 'history'}
                      </button>
                    </div>
                  </td>
                  <td className="r mono">{units(r.amount, 6)} USDC</td>
                  <td>{f ? FREQUENCIES[f].label : `${Math.round(r.period / 86_400)} days`}</td>
                  <td>{!r.active ? 'ended' : r.next === 'now' ? 'due now' : new Date(r.next * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="hide-sm">{r.kind === 'permission' ? 'spend permission' : `approval · ${r.funded} buy${r.funded === 1 ? '' : 's'} left`}</td>
                  <td className="r">
                    {r.kind === 'plan' && r.active && (r.funded ?? 0) < 3 && <button className="btn" disabled={flow.busy} onClick={() => topUp(r)}>Top up</button>}{' '}
                    <button className="btn" disabled={flow.busy} data-testid="recurring-cancel" onClick={() => cancel(r)}>{r.active ? 'Cancel' : 'Remove'}</button>
                  </td>
                </tr>
                {opened && (
                  <tr data-testid="recurring-history">
                    <td colSpan={6} className="rec-hist">
                      {timeline.length === 0 && <div className="muted">No buys yet. The first runs at the start of the next period, within 15 minutes.</div>}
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
                    </td>
                  </tr>
                )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={refresh} />
    </>
  )
}
