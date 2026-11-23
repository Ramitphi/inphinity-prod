import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAccount } from 'wagmi'
import { formatUnits, type Address } from 'viem'
import { BANKR, encodeSwap, estimateMinBuy, findMinBuy, lensAbi, quoterAbi, vaultAbi, withSlippage, zeroForOne, USDC_DECIMALS, SHARE_DECIMALS, type IndexDetail, type PoolKey } from '../lib/bankr'
import { useTx } from '../lib/tx'
import { friendlyError, isPriceStale } from '../lib/errors'
import { nyseStatus } from '../lib/market'
import { FirstTradeChecklist, GasWarning, LowUsdc } from './Funding'
import { EligibilityBox, useEligibility } from '../lib/compliance'
import { parse, pct, ticker, toNum, units } from '../lib/format'
import { useIndexList, usePassRequired, usePositions, useShareBalance, useStablePool, useUsdcBalance } from '../hooks/bankr'
import { AmountInput, KV, TxButton, useDebounced } from './ui'

type Side = 'buy' | 'sell' | 'redeem'
const SLIPPAGE_BPS = 100 // 1% below the quote
/** Bankr's own app refuses trades costing more than the index fee plus 1.5%; Inphinity does the same. */
const MAX_EXTRA_COST = 1.5
/** Unix time `seconds` from now, for the router deadline. */
const deadlineIn = (seconds: number) => BigInt(Math.floor(Date.now() / 1000) + seconds)

export function TradeBox({ detail: d }: { detail: IndexDetail }) {
  const index = d.address
  const [side, setSide] = useState<Side>('buy')
  // /index/<address>?buy=50 (from a Feed proposal) pre-fills the buy amount.
  const [amount, setAmount] = useState(() => {
    const v = new URLSearchParams(window.location.search).get('buy') ?? ''
    return /^\d{1,9}(\.\d{0,6})?$/.test(v) ? v : ''
  })
  const { address } = useAccount()
  const usdc = useUsdcBalance()
  const shares = useShareBalance(index)
  const pool = useStablePool(index)
  const pass = usePassRequired(index)
  const tx = useTx()
  const elig = useEligibility()
  const qc = useQueryClient()

  const decimals = side === 'buy' ? USDC_DECIMALS : SHARE_DECIMALS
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
  const belowMin = side === 'buy' && !!minBuy.data && amt > 0n && amt < minBuy.data
  const byAddr = new Map(d.components.map((c) => [c.address.toLowerCase(), c]))
  const errCtx = {
    minBuyUsdc,
    marketOpen: nyseStatus().open,
    symbolOf: (t: Address) => { const c = byAddr.get(t.toLowerCase()); return c && (c.isStock ? ticker(c.symbol) : c.symbol) },
  }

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
  let cost: number | undefined
  if (quote.data && side !== 'redeem' && debounced > 0n && navPerShare !== null && navPerShare > 0) {
    const out = quote.data as bigint
    cost = side === 'buy'
      ? 100 * (1 - (toNum(out, 18) * navPerShare) / toNum(debounced, 6))
      : 100 * (1 - toNum(out, 6) / (toNum(debounced, 18) * navPerShare))
  }
  const tooCostly = cost !== undefined && cost > d.feeBps / 100 + MAX_EXTRA_COST

  const blocked = side === 'buy' ? (d.status.buysBlocked ?? (pass.data ? 'this index requires a Bankr pass to buy' : null))
    : side === 'sell' ? d.status.sellsBlocked : null

  /** One click = one flow: locked before the first await, through every read, approval and the trade itself. */
  function submit() {
    if (!address || amt === 0n) return
    void tx.flow(async ({ steps }) => {
      let ok: boolean
      if (side === 'redeem') {
        const [tokens, amounts] = await tx.client!.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [index, amt] })
        ok = !!(await tx.send(`Redeem ${d.symbol}`, {
          address: index, abi: vaultAbi, functionName: 'redeem', args: [amt, address, tokens, amounts.map((a) => withSlippage(a, 50)), []],
        }, 'Redeeming'))
      } else {
        const currencyIn: Address = side === 'buy' ? BANKR.usdc : index
        const symbol = side === 'buy' ? 'USDC' : d.symbol
        const pre = await tx.permit2Steps(currencyIn, amt, symbol)
        steps(pre.length + 1)
        for (const s of pre) if (!(await tx.send(s.label, s.call, s.pending))) return false
        // Fresh quote right before sending, so the minimum reflects the latest prices.
        tx.say('Getting a fresh quote…')
        let fresh: bigint
        try { fresh = await quoteSwap(tx.client!, pool.data!, currencyIn, amt) } catch (e) { toast.error(friendlyError(e, errCtx)); return false }
        const deadline = deadlineIn(600)
        ok = !!(await tx.sendRaw(side === 'buy' ? `Buy ${d.symbol}` : `Sell ${d.symbol}`, {
          to: BANKR.universalRouter, data: encodeSwap(pool.data!, currencyIn, amt, withSlippage(fresh, SLIPPAGE_BPS), deadline),
        }, side === 'buy' ? 'Buying' : 'Selling'))
      }
      if (ok) setAmount('')
      void usdc.refetch(); void shares.refetch(); void qc.invalidateQueries({ queryKey: ['bankr', 'index'] })
      return ok
    })
  }

  // Stale basket prices (Bankr's navStale, or the quote reverting with PriceStale): say why and point to Redeem.
  const staleRevert = isPriceStale(quote.error)
  const stale = side !== 'redeem' && (d.status.navStale || staleRevert)
  // When the exact minimum can't be found (e.g. quotes failing on stale prices), show the estimate instead.
  const minBuyEstimate = side === 'buy' && !minBuyUsdc ? formatUnits(estimateMinBuy(d.components.length, d.feeBps), USDC_DECIMALS) : undefined
  const { list: indexList } = useIndexList()
  const { positions, isLoading: positionsLoading } = usePositions(indexList)
  const firstTrade = !!address && !positionsLoading && indexList.length > 0 && positions.length === 0 && side === 'buy'

  const label = side === 'buy' ? `Buy ${d.symbol}` : side === 'sell' ? `Sell ${d.symbol}` : 'Redeem for the basket'

  return (
    <div className="box">
      <div className="seg" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        {(['buy', 'sell', 'redeem'] as Side[]).map((s) => (
          <button key={s} className={side === s ? 'on' : ''} disabled={tx.locked} onClick={() => { setSide(s); setAmount('') }}>{s}</button>
        ))}
      </div>
      <div className="in">
        <div className="lbl">
          <span>{side === 'buy' ? 'You pay' : `${d.symbol} to ${side}`}</span>
          {balance !== undefined && (
            <button onClick={() => setAmount(formatUnits(balance, decimals))}>
              Balance {units(balance, decimals)}
            </button>
          )}
        </div>
        <AmountInput id="trade-amount" value={amount} onChange={setAmount} unit={side === 'buy' ? 'USDC' : d.symbol} decimals={decimals} bad={tooMuch} />

        {side === 'buy' && minBuyUsdc && <KV k="Minimum buy">{minBuyUsdc} USDC</KV>}
        {minBuyEstimate && <KV k="Minimum buy (estimate)">about {minBuyEstimate} USDC</KV>}
        {tooMuch && (side === 'buy' ? <LowUsdc have={usdc.data} /> : <div className="alert" data-testid="low-shares">You have {units(shares.data, 18)} {d.symbol}. Enter {side === 'sell' ? 'a smaller amount to sell' : 'a smaller amount to redeem'}.</div>)}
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
              return tokens.map((t, i) => {
                const c = byAddr.get(t.toLowerCase())
                return `${units(amounts[i], c?.decimals ?? 18)} ${c ? (c.isStock ? ticker(c.symbol) : c.symbol) : t.slice(0, 8)}`
              }).join(' · ')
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
            {' '}<button className="link" data-testid="trade-stale-redeem" onClick={() => { setSide('redeem'); setAmount('') }}>Redeem instead →</button>
          </div>
        )}
        {tooCostly && <div className="alert">This trade costs more than the index fee plus {MAX_EXTRA_COST}%. Try a smaller amount.</div>}
        {noNav && !blocked && <div className="alert" data-testid="trade-no-nav">Bankr has no current NAV for this index, so the cost of a trade can't be checked. Buying and selling wait until it's back.</div>}
        {blocked && <div className="alert">{side === 'buy' ? 'Buying' : 'Selling'} is paused: {blocked}.</div>}

        {firstTrade && <FirstTradeChecklist usdc={usdc.data} minUsdc={minBuy.data ?? undefined} />}
        {!!address && amt > 0n && <GasWarning step={side} />}
        {!elig.ok ? <EligibilityBox blocked={elig.blocked} onConfirm={elig.confirm} /> : (
          <TxButton
            phase={tx.phase}
            className={`block ${side === 'sell' ? 'sell on' : 'solid'}`}
            testId="trade-submit"
            disabled={!address || amt === 0n || tooMuch || belowMin || !!blocked || noNav || tooCostly || (side !== 'redeem' && !quote.data)}
            onClick={submit}
            label={!address ? 'Connect wallet' : label}
          />
        )}
        <div className="note">
          {side === 'buy' && 'Your USDC buys every stock in the basket at its weight in one transaction. First time: approve USDC, then allow the Uniswap router to use it (Permit2).'}
          {side === 'sell' && 'Sells your share of every basket token for USDC in one transaction. Large sells may be cheaper as a redeem.'}
          {side === 'redeem' && 'Swaps index tokens for your slice of every basket token, straight from the index contract. No fee.'}
        </div>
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
