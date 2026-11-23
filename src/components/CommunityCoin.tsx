import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWalletClient } from 'wagmi'
import { erc20Abi, formatUnits, type Address, type Hex } from 'viem'
import type { LaunchClient, LaunchInput, LaunchPlan } from '@bankr/launch-sdk'
import { appChain } from '../config'
import { BANKR, encodeSwap, quoterAbi, withSlippage, zeroForOne, SHARE_DECIMALS, type IndexDetail, type PoolKey } from '../lib/bankr'
import {
  DEFAULT_OPENING_USD, MAX_DESCRIPTION, MAX_OPENING_USD, MIN_OPENING_USD, cleanText, coinFormProblem, coinPoolKey, defaultCoinName,
  defaultCoinSymbol, feeText, metadataUri, poolIdOf, splitLines, startFdvFor,
} from '../lib/community'
import { EligibilityBox, useEligibility } from '../lib/compliance'
import { friendlyError } from '../lib/errors'
import { EXPLORER, parse, short, units, usdN } from '../lib/format'
import type { Room, RoomCoin } from '../lib/rooms'
import { useTx } from '../lib/tx'
import { useShareBalance } from '../hooks/bankr'
import { COMMUNITY_LAUNCHPAD_ID, launchClient, launchErrorText, useAttachCoin, useNavPerShare } from '../hooks/community'
import { AmountInput, KV, useDebounced } from './ui'

/**
 * The room's community coin (DECISIONS §13), at the top of the Community box: the coin card for everyone once there is
 * one; before that, the launch panel for the index's creator (or "being set up" while Inphinity's launchpad isn't
 * configured). Non-owners see nothing until a coin exists.
 */
export function CoinSection({ detail, room, isOwner }: { detail: IndexDetail; room?: Room; isOwner: boolean }) {
  if (!room) return null
  if (room.coin) return <CoinCard detail={detail} coin={room.coin} />
  if (!isOwner) return null
  if (COMMUNITY_LAUNCHPAD_ID === null) {
    return (
      <div className="coin-box" data-testid="coin-setup">
        <div className="coin-head"><b>Community coin</b></div>
        <p className="coin-p">Community coins are being set up. As {detail.symbol}'s creator you will be able to launch one coin for this room, priced in {detail.symbol}, from your own wallet.</p>
      </div>
    )
  }
  return <LaunchPanel detail={detail} launchpadId={COMMUNITY_LAUNCHPAD_ID} />
}

// ── Launch ───────────────────────────────────────────────────────────────────────────────────────────────────────
type Review = { input: LaunchInput<'base'>; plan: LaunchPlan<'base'>; usd: number }

const days = (s: number | bigint) => Math.round(Number(s) / 86_400)
const pctBps = (b: number | bigint) => `${(Number(b) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`

function LaunchPanel({ detail: d, launchpadId }: { detail: IndexDetail; launchpadId: bigint }) {
  const { address, chainId } = useAccount()
  const { data: walletClient } = useWalletClient({ chainId: appChain.id })
  const publicClient = usePublicClient({ chainId: appChain.id })
  const { switchChainAsync } = useSwitchChain()
  const elig = useEligibility()
  const nav = useNavPerShare(d.address)
  const attach = useAttachCoin(d.address)
  const client = useRef<LaunchClient<'base'> | null>(null)

  const [open, setOpen] = useState(false)
  const [name, setName] = useState(() => defaultCoinName(d))
  const [symbol, setSymbol] = useState(() => defaultCoinSymbol(d.symbol))
  const [description, setDescription] = useState('')
  const [usd, setUsd] = useState(String(DEFAULT_OPENING_USD))
  const [review, setReview] = useState<Review | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [launched, setLaunched] = useState<{ token: Address; txHash: Hex } | null>(null)

  const form = { name: cleanText(name), symbol: cleanText(symbol), description: cleanText(description) }
  const opening = Number(usd)
  const formProblem = coinFormProblem(form)
    ?? (!(opening >= MIN_OPENING_USD && opening <= MAX_OPENING_USD) ? `The opening value is $${MIN_OPENING_USD.toLocaleString()} to $${MAX_OPENING_USD.toLocaleString()}.` : null)
  const navE18 = nav.data
  const indexUnits = navE18 && opening > 0 ? startFdvFor(opening, navE18) : undefined
  /** Any edit invalidates the reviewed plan. */
  const edit = (set: (v: string) => void) => (v: string) => { set(v); setReview(null); setAgreed(false); setError(null) }

  if (!open) {
    return (
      <div className="coin-box" data-testid="coin-launch-closed">
        <div className="coin-head"><b>Community coin</b></div>
        <p className="coin-p">As {d.symbol}'s creator you can launch one coin for this room, priced in {d.symbol}: every buy of it is paid in {d.symbol}. You launch it from your own wallet and earn its creator fees.</p>
        <button className="btn solid" onClick={() => setOpen(true)} data-testid="coin-open">Launch the community coin</button>
      </div>
    )
  }

  async function ready(): Promise<LaunchClient<'base'>> {
    if (!walletClient || !publicClient || !address) throw new Error('Connect the wallet that created the index first.')
    if (chainId !== appChain.id) await switchChainAsync({ chainId: appChain.id })
    client.current ??= await launchClient(walletClient, publicClient)
    return client.current
  }

  async function onReview() {
    setError(null)
    setBusy("Checking the launch with Inphinity's server…")
    try {
      if (!navE18) throw new Error(`${d.symbol}'s NAV is not available right now, so the opening price can't be set. Try again shortly.`)
      const c = await ready()
      const input: LaunchInput<'base'> = {
        name: form.name, symbol: form.symbol, metadataUri: metadataUri(d.address, form), launcher: address!, launchpadId,
        quote: d.address, startFdv: startFdvFor(opening, navE18), autoLpBps: 0,
      }
      setReview({ input, plan: await c.plan(input), usd: opening })
    } catch (e) {
      console.error(e)
      setError(launchErrorText(e))
    } finally { setBusy(null) }
  }

  async function onAttach(token: Address) {
    setBusy('Attaching the coin to the room…')
    try {
      await attach.mutateAsync(token)
      toast.success(`${form.symbol} is now the ${d.symbol} room's community coin.`)
    } catch (e) {
      setError(`Your coin is live, but Inphinity could not attach it to the room yet: ${e instanceof Error ? e.message : String(e)}`)
    } finally { setBusy(null) }
  }

  async function onLaunch() {
    if (!review || !agreed) return
    setError(null)
    setBusy('Launch: confirm in your wallet…')
    const id = toast.loading(`Launching ${review.input.symbol}: confirm in your wallet…`)
    try {
      const c = await ready()
      const r = await c.launch(review.input)
      setLaunched({ token: r.token, txHash: r.txHash })
      toast.success(<span>{review.input.symbol} launched. <a href={`${EXPLORER}/tx/${r.txHash}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>Basescan ↗</a></span>, { id, duration: 8000 })
      await onAttach(r.token)
    } catch (e) {
      console.error(e)
      const msg = launchErrorText(e)
      if (msg.startsWith('Cancelled')) toast.message('Launch cancelled in your wallet.', { id })
      else toast.error(`Launch failed. ${msg}`, { id, duration: 10000 })
      setError(msg)
      setBusy(null)
    }
  }

  if (launched) {
    return (
      <div className="coin-box" data-testid="coin-launched">
        <div className="coin-head"><b>{form.symbol} launched</b></div>
        <KV k="Coin"><a href={`${EXPLORER}/token/${launched.token}`} target="_blank" rel="noopener noreferrer">{short(launched.token)} ↗</a></KV>
        <KV k="Transaction"><a href={`${EXPLORER}/tx/${launched.txHash}`} target="_blank" rel="noopener noreferrer">{short(launched.txHash)} ↗</a></KV>
        {busy && <div className="note">{busy}</div>}
        {error && (
          <>
            <div className="alert" data-testid="coin-error">{error}</div>
            <button className="btn" disabled={!!busy} onClick={() => void onAttach(launched.token)}>Try attaching again</button>
          </>
        )}
      </div>
    )
  }

  const p = review?.plan
  const t = p?.resolved.terms
  const buy = p?.economics.buy
  return (
    <div className="coin-box" data-testid="coin-launch">
      <div className="coin-head"><b>Launch the community coin</b><button className="btn sm" onClick={() => setOpen(false)}>Close</button></div>
      <p className="coin-p">One coin for the {d.symbol} room, priced in {d.symbol}. You launch it from your own wallet, so you are its creator and its fee recipient. The terms are fixed for good at launch.</p>

      <label className="lbl" htmlFor="coin-name"><span>Name</span><span>{[...form.name].length}/100</span></label>
      <div className="field"><input id="coin-name" className="txt" value={name} maxLength={100} onChange={(e) => edit(setName)(e.target.value)} /></div>
      <label className="lbl" htmlFor="coin-symbol"><span>Symbol</span></label>
      <div className="field"><input id="coin-symbol" className="txt mono" value={symbol} maxLength={20} onChange={(e) => edit(setSymbol)(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></div>
      <label className="lbl" htmlFor="coin-desc"><span>Short description</span><span>{[...form.description].length}/{MAX_DESCRIPTION}</span></label>
      <textarea id="coin-desc" className="txt" rows={2} value={description} maxLength={MAX_DESCRIPTION} placeholder={`What the ${d.symbol} room's coin is for (optional)`} onChange={(e) => edit(setDescription)(e.target.value)} />
      <label className="lbl" htmlFor="coin-usd" style={{ marginTop: 10 }}><span>Opening value of the whole supply</span></label>
      <AmountInput id="coin-usd" value={usd} onChange={edit(setUsd)} unit="USD" decimals={0} bad={!!formProblem && formProblem.startsWith('The opening')} />
      <div className="note" style={{ marginTop: -6 }} data-testid="coin-opening">
        {indexUnits !== undefined
          ? <>About {units(indexUnits, SHARE_DECIMALS)} {d.symbol} at today's NAV ({usdN(Number(navE18) / 1e18)} per {d.symbol}). The price is set in {d.symbol}, so its dollar value moves with {d.symbol}.</>
          : nav.isLoading ? `Reading ${d.symbol}'s NAV…` : `${d.symbol}'s NAV is not available right now.`}
      </div>

      {formProblem && <div className="alert">{formProblem}</div>}

      {!p && (
        !elig.ok ? <EligibilityBox blocked={elig.blocked} onConfirm={elig.confirm} /> : (
          <button className="btn block solid" style={{ marginTop: 10 }} disabled={!!formProblem || !!busy || !address || !navE18} onClick={() => void onReview()} data-testid="coin-review">
            {!address ? 'Connect wallet' : busy ?? 'Review the launch'}
          </button>
        )
      )}

      {p && t && buy && (
        <div data-testid="coin-plan">
          <div className="coin-sub">How every trade's fee splits</div>
          <p className="coin-p">
            Each buy and sell of {review.input.symbol} pays {feeText(buy.steadyPips)}, in {d.symbol}
            {buy.startPips > buy.steadyPips && buy.decaySecs > 0 ? <> (it opens at {feeText(buy.startPips)} and falls to {feeText(buy.steadyPips)} over the first {buy.decaySecs} seconds, to deter snipers)</> : null}:
          </p>
          {splitLines(p.volumeSplit, d.symbol).map((l) => <KV key={l.who} k={l.who}>{l.pct}</KV>)}
          <div className="coin-sub">Supply</div>
          <p className="coin-p" data-testid="coin-supply">
            {units(t.totalSupply, 18)} {review.input.symbol}, minted once. {Number(t.vestBps) > 0
              ? <>{pctBps(t.vestBps)} vests to you: locked {days(t.vestCliffSecs)} days, fully unlocked after {days(t.vestSecs)} days. </>
              : null}
            The rest is sold in the coin's pool, starting at {usdN(review.usd)} for the whole supply. {t.capSecs > 0
              ? <>For the first {Math.round(Number(t.capSecs) / 3600)} hours no wallet can hold more than {pctBps((t.capAmount * 10_000n) / t.totalSupply)} of it. </>
              : null}
            The pool's liquidity is locked for good. Holder rewards are paid in {d.symbol}.
          </p>

          <div className="info" data-testid="coin-confirm">
            <b>Before you launch</b>
            <ul className="coin-list">
              <li>This coin is your own decision and your own project. Inphinity provides the tools; it does not launch, endorse or promote it.</li>
              <li>It is priced in {d.symbol}: buyers pay in {d.symbol} and every fee is paid in {d.symbol}. It gives no rights in {d.symbol}, its basket or any company.</li>
              <li>It is not available to US persons, or to anyone in the US, the UK or a sanctioned country or region.</li>
              <li>Nothing here is advice. The coin's terms can't be changed after launch.</li>
            </ul>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '8px 0' }}>
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} data-testid="coin-agree" />
              <span>I understand, and I am launching this coin as {d.symbol}'s creator.</span>
            </label>
          </div>
          <button className="btn block solid" disabled={!agreed || !!busy || !!formProblem} onClick={() => void onLaunch()} data-testid="coin-launch-submit">
            {busy ?? `Launch ${review.input.symbol}`}
          </button>
          <div className="note">Your wallet sends one transaction (gas only, about {p.gasEstimate ? `${(Number(p.gasEstimate) / 1e6).toFixed(1)} million` : '8 million'} gas). Inphinity's server approves the exact terms first; it never holds your keys.</div>
        </div>
      )}
      {error && <div className="alert" data-testid="coin-error">{error}</div>}
    </div>
  )
}

// ── The coin ─────────────────────────────────────────────────────────────────────────────────────────────────────
function CoinCard({ detail: d, coin }: { detail: IndexDetail; coin: RoomCoin }) {
  const key = coinPoolKey(coin)
  const poolOk = poolIdOf(key).toLowerCase() === coin.poolId.toLowerCase()
  return (
    <div className="coin-box" data-testid="coin-card">
      <div className="coin-head">
        <b className="mono">{coin.symbol}</b>
        <span className="muted">{coin.name}</span>
        <span className="room-badge" data-testid="coin-quote">Priced in {d.symbol}</span>
      </div>
      <KV k="Coin"><a href={`${EXPLORER}/token/${coin.address}`} target="_blank" rel="noopener noreferrer" data-testid="coin-basescan">{short(coin.address)} ↗</a></KV>
      <KV k="Launched by"><a href={`${EXPLORER}/address/${coin.attachedBy}`} target="_blank" rel="noopener noreferrer">{short(coin.attachedBy)}</a> (the index's creator)</KV>
      {poolOk ? <CoinTrade detail={d} coin={coin} poolKey={key} /> : (
        <div className="alert">This coin's pool doesn't match its record, so trading here is off. You can still see it on Basescan.</div>
      )}
      <div className="note">
        The room's community coin, launched by {d.symbol}'s creator, not by Inphinity. It trades against {d.symbol} in its own Uniswap pool
        with locked liquidity; fees are paid in {d.symbol}. It gives no rights in the index, its basket or any company. Not available to
        US persons. Not advice.
      </div>
    </div>
  )
}

type Side = 'buy' | 'sell'
/** USD for a coin's price, which can be far below a cent: 3 significant digits there. */
const tinyUsd = (n: number) => (Number.isFinite(n) && n > 0 && n < 0.01 ? `$${n.toPrecision(3)}` : usdN(n))
const COIN_SLIPPAGE_BPS = 200 // 2% below the quote: a launch curve moves faster than an index pool
const deadlineIn = (seconds: number) => BigInt(Math.floor(Date.now() / 1000) + seconds)

/** Index → coin and coin → index, one hop through the coin's Bankr pool (Universal Router V4 swap, V4Quoter quotes). */
function CoinTrade({ detail: d, coin, poolKey }: { detail: IndexDetail; coin: RoomCoin; poolKey: PoolKey }) {
  const [side, setSide] = useState<Side>('buy')
  const [amount, setAmount] = useState('')
  const { address } = useAccount()
  const tx = useTx()
  const elig = useEligibility()
  const indexBal = useShareBalance(d.address)
  const coinBal = useReadContract({
    chainId: appChain.id, address: coin.address, abi: erc20Abi, functionName: 'balanceOf', args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 30_000 },
  })
  // The SDK's swap helpers: hook data for one Bankr pool, and the gas a swap adds for it (960k plus any extension's).
  const extras = useQuery({
    queryKey: ['coin-swap-extras', coin.poolId],
    enabled: !!tx.client,
    staleTime: Infinity,
    queryFn: async () => {
      const { encodeHookData, readExtSwapGasHeadroom, swapGasHeadroom } = await import('@bankr/launch-sdk')
      const extHeadroom = await readExtSwapGasHeadroom(tx.client!, { hook: coin.hook, poolId: coin.poolId })
      return { hookData: encodeHookData({}), gas: swapGasHeadroom({ extHeadroom }) }
    },
  })

  const currencyIn: Address = side === 'buy' ? d.address : coin.address
  const inSymbol = side === 'buy' ? d.symbol : coin.symbol
  const outSymbol = side === 'buy' ? coin.symbol : d.symbol
  const amt = parse(amount, 18)
  const debounced = useDebounced(amt, 400)
  const balance = side === 'buy' ? indexBal.data : coinBal.data
  const tooMuch = balance !== undefined && amt > balance

  const quoteFor = async (a: bigint) => {
    const { result } = await tx.client!.simulateContract({
      address: BANKR.v4Quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
      args: [{ poolKey, zeroForOne: zeroForOne(poolKey, currencyIn), exactAmount: a, hookData: extras.data!.hookData }],
      blockTag: 'latest',
    })
    return result[0]
  }
  const quote = useQuery({
    queryKey: ['coin-quote', coin.address, side, debounced.toString()],
    enabled: !!tx.client && !!extras.data && debounced > 0n,
    retry: false,
    refetchInterval: 15_000,
    queryFn: () => quoteFor(debounced),
  })
  /** A quote for the amount on screen (the debounce can lag a side switch by one stale amount). */
  const current = quote.data !== undefined && debounced > 0n && debounced === amt
  const priceIn = current && quote.data
    ? (side === 'buy' ? Number(formatUnits(debounced, 18)) / Number(formatUnits(quote.data, 18)) : Number(formatUnits(quote.data, 18)) / Number(formatUnits(debounced, 18)))
    : undefined

  async function submit() {
    if (!address || amt === 0n || !extras.data) return
    if (!(await tx.ensurePermit2(currencyIn, amt, inSymbol))) return
    let fresh: bigint
    try { fresh = await quoteFor(amt) } catch (e) { toast.error(friendlyError(e)); return }
    const r = await tx.sendRaw(side === 'buy' ? `Buy ${coin.symbol}` : `Sell ${coin.symbol}`, {
      to: BANKR.universalRouter,
      data: encodeSwap(poolKey, currencyIn, amt, withSlippage(fresh, COIN_SLIPPAGE_BPS), deadlineIn(600), extras.data.hookData),
      gasHeadroom: extras.data.gas,
    })
    if (r) setAmount('')
    void indexBal.refetch(); void coinBal.refetch()
  }

  return (
    <div className="coin-trade" data-testid="coin-trade">
      <div className="seg">
        {(['buy', 'sell'] as Side[]).map((s) => (
          <button key={s} className={side === s ? 'on' : ''} onClick={() => { setSide(s); setAmount('') }}>
            {s === 'buy' ? `Buy with ${d.symbol}` : `Sell for ${d.symbol}`}
          </button>
        ))}
      </div>
      <div className="in">
        <div className="lbl">
          <span>You pay</span>
          {balance !== undefined && <button onClick={() => setAmount(formatUnits(balance, 18))}>Balance {units(balance, 18)}</button>}
        </div>
        <AmountInput id="coin-amount" value={amount} onChange={setAmount} unit={inSymbol} decimals={18} bad={tooMuch} />
        {current && quote.data !== undefined && (
          <>
            <KV k="You get (about)">{units(quote.data, 18)} {outSymbol}</KV>
            <KV k="Price">{priceIn ? `${priceIn.toPrecision(4)} ${d.symbol} per ${coin.symbol} (≈ ${tinyUsd(priceIn * d.navPerShareUsd)})` : '—'}</KV>
            <KV k="Minimum (2% slippage)">{units(withSlippage(quote.data, COIN_SLIPPAGE_BPS), 18)} {outSymbol}</KV>
          </>
        )}
        {quote.error && debounced > 0n && <div className="alert" data-testid="coin-trade-error">{friendlyError(quote.error)}</div>}
        {!elig.ok ? <EligibilityBox blocked={elig.blocked} onConfirm={elig.confirm} /> : (
          <button
            className={`btn block ${side === 'sell' ? 'sell on' : 'solid'}`}
            data-testid="coin-trade-submit"
            disabled={!address || amt === 0n || tooMuch || !current || !!tx.busy}
            onClick={() => void submit()}
          >
            {!address ? 'Connect wallet' : tx.busy ?? (side === 'buy' ? `Buy ${coin.symbol}` : `Sell ${coin.symbol}`)}
          </button>
        )}
        <div className="note">
          {side === 'buy'
            ? <>Paid in {d.symbol}. Need {d.symbol}? <a href="#trade" data-testid="coin-buy-index">Buy it with USDC in the index's Buy box</a>. First time: approve {d.symbol}, then allow the Uniswap router to use it (Permit2).</>
            : <>You receive {d.symbol}, which you can hold, sell for USDC or redeem for the basket above.</>}
        </div>
      </div>
    </div>
  )
}
