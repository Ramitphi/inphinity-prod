import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount } from 'wagmi'
import { formatUnits, type Address } from 'viem'
import { BANKR, encodeSwap, estimateMinBuy, findMinBuy, lensAbi, quoterAbi, vaultAbi, withSlippage, zeroForOne, USDC_DECIMALS, SHARE_DECIMALS, type IndexDetail, type PoolKey } from '../lib/bankr'
import { useFlow, useTx, WHY, type Done, type Raw, type StepDef } from '../lib/tx'
import { friendlyError, isPriceStale } from '../lib/errors'
import { nyseStatus } from '../lib/market'
import { EligibilityBox, ExitNotice, gateFor, useEligibility } from '../lib/compliance'
import { Link } from '../lib/router'
import { EXPLORER, parse, pct, ticker, toNum, units, usdN } from '../lib/format'
import { received } from '../lib/funding'
import { usePassRequired, useShareBalance, useStablePool, useUsdcBalance } from '../hooks/bankr'
import { shade, AmountInput, KV, TxButton, useDebounced, ConnectButton } from './ui'
import { Stepper, SuccessScreen, type SuccessInfo } from './Flow'
import { FundingPanel, useFunding } from './Funding'
import { track, usdBucket } from '../lib/analytics'
import { costVsNav, MAX_EXTRA_COST, tooCostly as overCost } from '../lib/tradecost'

type Side = 'buy' | 'sell' | 'redeem'
const SLIPPAGE_BPS = 100 // 1% below the quote
/** Unix time `seconds` from now, for the router deadline. */
const deadlineIn = (seconds: number) => BigInt(Math.floor(Date.now() / 1000) + seconds)

export function TradeBox({ detail: d }: { detail: IndexDetail }) {
  const index = d.address
  // /index/<address>?side=sell|redeem (from a Portfolio holding) opens that tab; anything else opens Buy.
  const [side, setSide] = useState<Side>(() => {
    const v = new URLSearchParams(window.location.search).get('side')
    return v === 'sell' || v === 'redeem' ? v : 'buy'
  })
  // /index/<address>?buy=50 (from a Feed proposal) pre-fills the buy amount.
  const [amount, setAmount] = useState(() => {
    const v = new URLSearchParams(window.location.search).get('buy') ?? ''
    return /^\d{1,9}(\.\d{0,6})?$/.test(v) ? v : ''
  })
  const [success, setSuccess] = useState<SuccessInfo | null>(null)
  const { address } = useAccount()
  const usdc = useUsdcBalance()
  const shares = useShareBalance(index)
  const pool = useStablePool(index)
  const pass = usePassRequired(index)
  const tx = useTx()
  const flow = useFlow()
  const elig = useEligibility()
  const qc = useQueryClient()
  // Buy needs an allowed location and the attestation; Sell and Redeem are open everywhere, so people can exit (M-5).
  const gate = gateFor(elig, side)

  const decimals = side === 'buy' ? USDC_DECIMALS : SHARE_DECIMALS
  const unit = side === 'buy' ? 'USDC' : d.symbol
  const amt = parse(amount, decimals)
  const debounced = useDebounced(amt, 400)
  const balance = side === 'buy' ? usdc.data : shares.data
  const tooMuch = balance !== undefined && amt > balance

  // Bankr's hook refuses buys under a floor that grows with the basket size (BuyTooSmall); find it once per index.
  const minBuy = useQuery({
    queryKey: ['minBuy', index],
    enabled: !!tx.client && !!pool.data && side === 'buy',
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: () => findMinBuy((a) => quoteSwap(tx.client!, pool.data!, BANKR.usdc, a), d.components.length, d.feeBps),
  })
  const minBuyUsdc = minBuy.data ? formatUnits(minBuy.data, USDC_DECIMALS) : undefined
  // Shown before anything is typed: the probed floor, or Bankr's rule of thumb while the probe runs or when quotes fail.
  const minBuyShown = minBuyUsdc ? `$${minBuyUsdc}` : `about $${formatUnits(estimateMinBuy(d.components.length, d.feeBps), USDC_DECIMALS)}`
  const belowMin = side === 'buy' && !!minBuy.data && amt > 0n && amt < minBuy.data
  const byAddr = new Map(d.components.map((c) => [c.address.toLowerCase(), c]))
  const symbolOf = (t: Address) => { const c = byAddr.get(t.toLowerCase()); return c && (c.isStock ? ticker(c.symbol) : c.symbol) }
  const errCtx = { minBuyUsdc, marketOpen: nyseStatus().open, symbolOf }

  const quote = useQuery({
    queryKey: ['quote', index, side, debounced.toString()],
    enabled: !!tx.client && !!pool.data && debounced > 0n && !(side === 'buy' && !!minBuy.data && debounced < minBuy.data),
    retry: false,
    refetchInterval: 15_000,
    queryFn: async () => side === 'redeem'
      ? (await tx.client!.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [index, debounced] }))
      : quoteSwap(tx.client!, pool.data!, side === 'buy' ? BANKR.usdc : index, debounced),
  })

  // What the trade is worth at NAV vs what goes in, for the cost line. Without an API NAV the cost can't be checked,
  // so buys and sells wait for it (redeem doesn't use it).
  const navPerShare = d.navPerShareUsd
  const noNav = side !== 'redeem' && navPerShare === null
  const cost = quote.data !== undefined && side !== 'redeem' ? costVsNav(side, debounced, quote.data as bigint, navPerShare) : undefined
  const tooCostly = overCost(cost, d.feeBps)

  const blocked = side === 'buy' ? (d.status.buysBlocked ?? (pass.data ? 'this index requires a Bankr pass to buy' : null))
    : side === 'sell' ? d.status.sellsBlocked : null

  // Stale basket prices (Bankr's navStale, or the quote reverting with PriceStale): say why and point to Redeem.
  const staleRevert = isPriceStale(quote.error)
  const stale = side !== 'redeem' && (d.status.navStale || staleRevert)

  // Funds check before the wallet opens: USDC for a buy, ETH for fees on every side (approvals counted for buy/sell).
  const funding = useFunding({ kind: side, components: d.components.length, approvals: side === 'redeem' ? 0 : 2, usdc: usdc.data, usdcNeeded: amt })

  /** The wallet steps this trade still needs: approvals that aren't in place yet, then the trade itself. */
  async function plan(s: Side, a: bigint): Promise<StepDef[]> {
    if (s === 'redeem') {
      return [{
        id: 'trade', title: `Redeem ${d.symbol} for the basket`, pending: 'Redeeming',
        why: 'Swaps your index tokens for your slice of every token in the basket, straight from the index contract. No fee; no approval needed.',
        run: async (phase) => {
          // Fresh preview right before sending, so the minimums reflect the latest basket.
          const [tokens, amounts] = await tx.client!.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [index, a] })
          return tx.write({ address: index, abi: vaultAbi, functionName: 'redeem', args: [a, address!, tokens, amounts.map((x) => withSlippage(x, 50)), []] }, phase)
        },
      }]
    }
    const currencyIn: Address = s === 'buy' ? BANKR.usdc : index
    const sym = s === 'buy' ? 'USDC' : d.symbol
    const { approve, permit2 } = await tx.permit2Calls(currencyIn, a)
    // Fresh quote right before sending, so the minimum reflects the latest prices.
    const swap = async (): Promise<Raw> => {
      flow.say('Getting a fresh quote…')
      const fresh = await quoteSwap(tx.client!, pool.data!, currencyIn, a)
      // The cost line was checked on the quote on screen; prices can move before the wallet opens, so check again.
      if (overCost(costVsNav(s, a, fresh, navPerShare), d.feeBps)) {
        throw new Error(`The price moved: this trade now costs more than the index fee plus ${MAX_EXTRA_COST}%. Nothing was sent. Try a smaller amount or try again shortly.`)
      }
      return { to: BANKR.universalRouter, data: encodeSwap(pool.data!, currencyIn, a, withSlippage(fresh, SLIPPAGE_BPS), deadlineIn(600)) }
    }
    const verb = s === 'buy' ? 'Buy' : 'Sell'
    const pending = s === 'buy' ? 'Buying' : 'Selling'
    const tradeWhy = s === 'buy'
      ? 'Swaps your USDC for the index token; the index buys every stock in its basket at its weight. You get at least the minimum shown (1% slippage), or nothing happens.'
      : 'Sells your index tokens for USDC; the index sells its share of every basket token. You get at least the minimum shown (1% slippage), or nothing happens.'
    if (tx.batching && (approve || permit2)) {
      return [{
        id: 'batch', title: `Approve and ${verb.toLowerCase()} ${d.symbol}, in one confirmation`, why: WHY.batch, pending,
        run: async (phase) => tx.writeBatch([approve, permit2, await swap()].filter((c): c is Raw => !!c), phase),
      }]
    }
    return [
      ...(approve ? [{ id: 'approve', title: `Approve ${sym}`, why: WHY.approve(sym), pending: `Approving ${sym}`, run: (phase) => tx.writeRaw(approve, phase) } satisfies StepDef] : []),
      ...(permit2 ? [{ id: 'permit2', title: 'Allow the router (Permit2)', why: WHY.permit2(sym), pending: `Allowing ${sym}`, run: (phase) => tx.writeRaw(permit2, phase) } satisfies StepDef] : []),
      { id: 'trade', title: `${verb} ${d.symbol}`, why: tradeWhy, pending, run: async (phase) => tx.writeRaw(await swap(), phase) },
    ]
  }

  /** The success screen's figures, read from the receipt and a fresh balance. */
  async function done(s: Side, results: Done[]) {
    const last = results[results.length - 1]
    const logs = results.flatMap((r) => r.logs)
    const me = address!
    const read = await tx.client!.readContract({ address: index, abi: vaultAbi, functionName: 'balanceOf', args: [me] }).catch(() => undefined)
    // A node a block behind the receipt can still read the old balance; after a buy it is at least what was received.
    const bought = s === 'buy' ? received(logs, index, me) : 0n
    const held = read === undefined ? undefined : read < bought ? bought : read
    const atNav = navPerShare === null || held === undefined ? '' : ` · ${usdN(toNum(held, 18) * navPerShare)} at NAV`
    const position = held === undefined ? '—' : `${units(held, 18)} ${d.symbol}${atNav}`
    let info: SuccessInfo
    if (s === 'redeem') {
      const got = d.components.map((c) => ({ c, v: received(logs, c.address, me) })).filter((x) => x.v > 0n)
      const stocks = got.filter((x) => x.c.isStock).length
      info = {
        kind: 'redeem', title: `You now hold ${stocks} tokenized stock${stocks === 1 ? '' : 's'}`, hash: last.hash, index, symbol: d.symbol, stocks: d.components.length,
        rows: [
          { k: 'You received', v: got.length ? got.map((x) => `${units(x.v, x.c.decimals)} ${ticker(x.c.symbol)}`).join(' · ') : 'see Basescan' },
          { k: `${d.symbol} left`, v: position },
        ],
        note: <>They are separate tokens in your wallet now. See them in your wallet app, on{' '}
          <a href={`${EXPLORER}/tokenholdings?a=${me}`} target="_blank" rel="noopener noreferrer">Basescan ↗</a>, and their prices on the{' '}
          <Link to="/stocks">Stocks</Link> page.</>,
      }
    } else {
      const got = s === 'buy' ? received(logs, index, me) : received(logs, BANKR.usdc, me)
      info = {
        kind: s, title: s === 'buy' ? `You bought ${d.symbol}` : `You sold ${d.symbol}`, hash: last.hash, index, symbol: d.symbol, stocks: d.components.length,
        rows: [
          { k: 'You received', v: got > 0n ? (s === 'buy' ? `${units(got, 18)} ${d.symbol}` : `${units(got, 6)} USDC`) : 'see Basescan' },
          { k: s === 'buy' ? 'Your position' : `${d.symbol} left`, v: position },
        ],
      }
    }
    setSuccess(info)
    setAmount('')
    void usdc.refetch(); void shares.refetch(); void funding.refetchEth()
    void qc.invalidateQueries({ queryKey: ['bankr', 'index'] })
  }

  /** One click = one flow: locked before the first await, through the allowance reads, every approval and the trade. */
  const submit = () => {
    if (!address || amt === 0n || !gate.ok) return
    setSuccess(null)
    const s = side
    const a = amt
    // Rough dollars for the analytics bucket: USDC in for a buy, tokens at NAV for a sell or redeem.
    const usd = s === 'buy' ? toNum(a, USDC_DECIMALS) : navPerShare ? toNum(a, SHARE_DECIMALS) * navPerShare : undefined
    void flow.go(() => plan(s, a), (r) => done(s, r), errCtx, { flow: 'trade', props: { side: s, index: d.symbol }, completed: () => ({ usd: usdBucket(usd) }) })
  }
  const close = () => { setSuccess(null); flow.reset() }

  const label = side === 'buy' ? (amt > 0n ? `Buy $${amount} of ${d.symbol}` : `Buy ${d.symbol}`) : side === 'sell' ? `Sell ${d.symbol}` : 'Redeem for the basket'
  const inFlow = flow.steps.length > 0

  return (
    <div className="box">
      <div className="seg" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        {(['buy', 'sell', 'redeem'] as Side[]).map((s) => (
          <button key={s} className={side === s ? 'on' : ''} disabled={flow.busy} onClick={() => { setSide(s); setAmount(''); close(); track('trade_side_selected', { side: s, index: d.symbol }) }}>{s}</button>
        ))}
      </div>
      <div className="in">
        {success ? <SuccessScreen info={success} onClose={close} /> : (
          <>
            <div className="lbl">
              <span>{side === 'buy' ? 'You pay' : `${d.symbol} to ${side}`}</span>
              {balance !== undefined && (
                <button disabled={inFlow} onClick={() => setAmount(formatUnits(balance, decimals))}>
                  Balance {units(balance, decimals)}
                </button>
              )}
            </div>
            <AmountInput id="trade-amount" value={amount} onChange={(v) => { if (!inFlow) setAmount(v) }} unit={unit} decimals={decimals} bad={tooMuch || belowMin} />
            {side === 'buy' && (
              <div className="chips quick" role="group" aria-label="Quick amounts">
                {QUICK_USD.map((q) => (
                  <button key={q} type="button" className={`chip ${amount === String(q) ? 'on' : ''}`} disabled={inFlow} data-testid={`quick-${q}`} onClick={() => { setAmount(String(q)); track('quick_amount_used', { amount: q, index: d.symbol }) }}>${q}</button>
                ))}
              </div>
            )}
            {tooMuch ? (
              <div className="hint bad" data-testid="amount-error">Not enough {unit}: you have {units(balance, decimals)}.</div>
            ) : side === 'buy' && (
              <div className={`hint ${belowMin ? 'bad' : ''}`} data-testid="min-buy">Minimum buy: {minBuyShown}. Smaller buys can't fill every stock in the basket.</div>
            )}

            {side === 'buy' && amt > 0n && !belowMin && !tooMuch && <Goes usd={Number(amount)} parts={d.components} />}
            {side !== 'redeem' && quote.data !== undefined && debounced > 0n && !belowMin && (
              <>
                <KV k="You get (about)">{side === 'buy' ? `${units(quote.data as bigint, 18)} ${d.symbol}` : `${units(quote.data as bigint, 6)} USDC`}</KV>
                <KV k="Cost vs NAV">{cost === undefined ? '—' : pct(-cost)}</KV>
                <KV k="Minimum (1% slippage)">{side === 'buy' ? `${units(withSlippage(quote.data as bigint, SLIPPAGE_BPS), 18)} ${d.symbol}` : `${units(withSlippage(quote.data as bigint, SLIPPAGE_BPS), 6)} USDC`}</KV>
              </>
            )}
            {side === 'redeem' && quote.data !== undefined && debounced > 0n && (
              <div className="note" style={{ marginTop: 0 }}>
                You receive:{' '}
                {(() => {
                  const [tokens, amounts] = quote.data as readonly [readonly Address[], readonly bigint[]]
                  return tokens.map((t, i) => `${units(amounts[i], byAddr.get(t.toLowerCase())?.decimals ?? 18)} ${symbolOf(t) ?? t.slice(0, 8)}`).join(' · ')
                })()}
                . Free, and works even when trading is paused.
              </div>
            )}
            {belowMin ? (
              <div className="alert" data-testid="trade-error">This amount is too small for every stock in the basket to fill. Try at least ${minBuyUsdc}.</div>
            ) : quote.error && debounced > 0n && !(stale && staleRevert) && <div className="alert" data-testid="trade-error">{friendlyError(quote.error, errCtx)}</div>}
            {stale && (
              <div className="alert" data-testid="trade-stale">
                {staleRevert
                  ? friendlyError(quote.error, errCtx)
                  : `Some basket prices haven't updated yet${errCtx.marketOpen ? '' : ' (the US market is closed)'}, so ${side === 'buy' ? 'buying' : 'selling'} may not go through. It resumes when prices refresh; you can redeem for the basket now.`}
                {' '}<button className="link" data-testid="trade-stale-redeem" disabled={flow.busy} onClick={() => { setSide('redeem'); setAmount(''); close() }}>Redeem instead →</button>
              </div>
            )}
            {tooCostly && <div className="alert">This trade costs more than the index fee plus {MAX_EXTRA_COST}%. Try a smaller amount.</div>}
            {noNav && !blocked && <div className="alert" data-testid="trade-no-nav">Bankr has no current NAV for this index, so the cost of a trade can't be checked. Buying and selling wait until it's back.</div>}
            {blocked && <div className="alert">{side === 'buy' ? 'Buying' : 'Selling'} is paused: {blocked}.</div>}
            {address && !inFlow && gate.ok && <FundingPanel funding={funding} address={address} purpose={side} usdc={usdc.data} />}

            <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={close} />
            {side !== 'buy' && <ExitNotice gate={gate} />}
            {!gate.ok ? <EligibilityBox gate={gate} onConfirm={elig.confirm} /> : !address ? <ConnectButton testId="trade-connect" /> : !flow.failed && (
              <TxButton
                phase={flow.phase}
                className="block signal"
                testId="trade-submit"
                disabled={!address || amt === 0n || tooMuch || belowMin || !!blocked || noNav || tooCostly || funding.blocks || (side !== 'redeem' && !quote.data)}
                onClick={submit}
                label={!address ? 'Connect wallet' : label}
              />
            )}
            {side === 'buy' && gate.ok && (
              <div className="elig-line" data-testid="eligibility-status">
                ■ Eligibility confirmed in this browser · <Link to="/disclosures">disclosures</Link>
              </div>
            )}
            <div className="note">
              {side === 'buy' && (flow.quiet
                ? 'Your USDC buys every stock in the basket at its weight. One click; the network fee is paid by Inphinity.'
                : tx.batching
                ? 'Your USDC buys every stock in the basket at its weight. Your wallet supports batching, so a first buy is one confirmation.'
                : 'Your USDC buys every stock in the basket at its weight. A first buy takes up to three confirmations: approve USDC, allow the Uniswap router (Permit2), then buy.')}
              {side === 'sell' && 'Sells your share of every basket token for USDC. Large sells may be cheaper as a redeem.'}
              {side === 'redeem' && 'Swaps index tokens for your slice of every basket token, straight from the index contract. No fee.'}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

const QUICK_USD = [25, 50, 100, 250]

/** Where a buy goes: the amount split across the basket at its current weights, in dollars (before fees, so "about"). */
function Goes({ usd, parts }: { usd: number; parts: IndexDetail['components'] }) {
  const list = parts.filter((c) => c.lifecycle === 'active' && c.currentBps > 0).sort((a, b) => b.currentBps - a.currentBps)
  const total = list.reduce((n, c) => n + c.currentBps, 0)
  if (!Number.isFinite(usd) || usd <= 0 || total === 0) return null
  return (
    <div className="goes" data-testid="trade-split">
      <div className="goes-h">Where it goes <span>about, before the fee</span></div>
      <div className="goes-bar">
        {list.map((c, i) => (
          <span key={c.address} style={{ flexGrow: c.currentBps, ...shade(i, list.length) }} title={`${c.name}: about $${((usd * c.currentBps) / total).toFixed(2)}`}>
            {c.currentBps / total >= 0.13 && <><b>{c.isStock ? ticker(c.symbol) : c.symbol}</b><i>${((usd * c.currentBps) / total).toFixed(2)}</i></>}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Exact-input quote through Uniswap's V4Quoter, which runs Bankr's hook (every leg, price and band). */
async function quoteSwap(client: NonNullable<ReturnType<typeof useTx>['client']>, key: PoolKey, currencyIn: Address, amount: bigint) {
  const { result } = await client.simulateContract({
    address: BANKR.v4Quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
    args: [{ poolKey: key, zeroForOne: zeroForOne(key, currencyIn), exactAmount: amount, hookData: '0x' }],
    blockTag: 'latest',
  })
  return result[0]
}
