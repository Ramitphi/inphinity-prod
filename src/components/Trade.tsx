import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAccount } from 'wagmi'
import { formatUnits, type Address } from 'viem'
import { BANKR, encodeSwap, findMinBuy, lensAbi, quoterAbi, vaultAbi, withSlippage, zeroForOne, USDC_DECIMALS, SHARE_DECIMALS, type IndexDetail, type PoolKey } from '../lib/bankr'
import { useTx } from '../lib/tx'
import { friendlyError } from '../lib/errors'
import { EligibilityBox, useEligibility } from '../lib/compliance'
import { Link } from '../lib/router'
import { parse, pct, ticker, toNum, units } from '../lib/format'
import { usePassRequired, useShareBalance, useStablePool, useUsdcBalance } from '../hooks/bankr'
import { AmountInput, KV, useDebounced } from './ui'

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

  // What the trade is worth at NAV vs what goes in, for the cost line.
  const navPerShare = d.navPerShareUsd
  let cost: number | undefined
  if (quote.data && side !== 'redeem' && debounced > 0n) {
    const out = quote.data as bigint
    cost = side === 'buy'
      ? 100 * (1 - (toNum(out, 18) * navPerShare) / toNum(debounced, 6))
      : 100 * (1 - toNum(out, 6) / (toNum(debounced, 18) * navPerShare))
  }
  const tooCostly = cost !== undefined && cost > d.feeBps / 100 + MAX_EXTRA_COST

  const blocked = side === 'buy' ? (d.status.buysBlocked ?? (pass.data ? 'this index requires a Bankr pass to buy' : null))
    : side === 'sell' ? d.status.sellsBlocked : null

  async function submit() {
    if (!address || amt === 0n) return
    if (side === 'redeem') {
      const [tokens, amounts] = await tx.client!.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [index, amt] })
      const r = await tx.send(`Redeem ${d.symbol}`, {
        address: index, abi: vaultAbi, functionName: 'redeem', args: [amt, address, tokens, amounts.map((a) => withSlippage(a, 50)), []],
      })
      if (r) setAmount('')
    } else {
      const currencyIn: Address = side === 'buy' ? BANKR.usdc : index
      const symbol = side === 'buy' ? 'USDC' : d.symbol
      if (!(await tx.ensurePermit2(currencyIn, amt, symbol))) return
      // Fresh quote right before sending, so the minimum reflects the latest prices.
      let fresh: bigint
      try { fresh = await quoteSwap(tx.client!, pool.data!, currencyIn, amt) } catch (e) { toast.error(friendlyError(e, errCtx)); return }
      const deadline = deadlineIn(600)
      const r = await tx.sendRaw(side === 'buy' ? `Buy ${d.symbol}` : `Sell ${d.symbol}`, {
        to: BANKR.universalRouter, data: encodeSwap(pool.data!, currencyIn, amt, withSlippage(fresh, SLIPPAGE_BPS), deadline),
      })
      if (r) setAmount('')
    }
    void usdc.refetch(); void shares.refetch(); void qc.invalidateQueries({ queryKey: ['bankr', 'index'] })
  }

  const label = side === 'buy' ? `Buy ${d.symbol}` : side === 'sell' ? `Sell ${d.symbol}` : 'Redeem for the basket'

  return (
    <div className="box">
      <div className="seg" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        {(['buy', 'sell', 'redeem'] as Side[]).map((s) => (
          <button key={s} className={side === s ? 'on' : ''} onClick={() => { setSide(s); setAmount('') }}>{s}</button>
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

        {side === 'buy' && debounced > 0n && (
          <KV k={`Index fee ${(d.feeBps / 100).toFixed(2)}%`}>${((toNum(debounced, USDC_DECIMALS) * d.feeBps) / 10000).toFixed(2)}</KV>
        )}
        {side === 'buy' && minBuyUsdc && <KV k="Minimum buy">{minBuyUsdc} USDC</KV>}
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
        ) : quote.error && debounced > 0n && <div className="alert" data-testid="trade-error">{friendlyError(quote.error, errCtx)}</div>}
        {tooCostly && <div className="alert">This trade costs more than the index fee plus {MAX_EXTRA_COST}%. Try a smaller amount.</div>}
        {blocked && <div className="alert">{side === 'buy' ? 'Buying' : 'Selling'} is paused: {blocked}.</div>}

        {side === 'buy' && (
          <>
            <div className="eyebrow" style={{ margin: '16px 0 8px' }}>First buy only: 3 wallet confirmations</div>
            <div className="steps3">
              <div><b>01</b>approve USDC</div>
              <div><b>02</b>allow router (Permit2)</div>
              <div><b>03</b>buy</div>
            </div>
          </>
        )}
        {!elig.ok ? <EligibilityBox blocked={elig.blocked} onConfirm={elig.confirm} /> : (
          <button
            className="btn block signal"
            data-testid="trade-submit"
            disabled={!address || amt === 0n || tooMuch || belowMin || !!blocked || tooCostly || (side !== 'redeem' && !quote.data) || !!tx.busy}
            onClick={() => void submit()}
          >
            {!address ? 'Connect wallet' : tx.busy ?? label}
          </button>
        )}
        {elig.ok && (
          <div className="elig-line" data-testid="eligibility-status">
            ■ Eligibility confirmed in this browser · <Link to="/disclosures">disclosures</Link>
          </div>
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
