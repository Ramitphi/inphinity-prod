import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { erc20Abi, formatUnits, type Address } from 'viem'
import { useReadContract, useReadContracts } from 'wagmi'
import { appChain } from '../config'
import { BANKR, SHARE_DECIMALS, lensAbi, vaultAbi, withSlippage } from '../lib/bankr'
import { useFlow, useTx } from '../lib/tx'
import { friendlyError } from '../lib/errors'
import { ExitNotice, useEligibility } from '../lib/compliance'
import { EXPLORER, parse, short, ticker, units } from '../lib/format'
import { Link } from '../lib/router'
import { useIsBankrVault, useShareBalance } from '../hooks/bankr'
import { AmountInput, KV, TxButton, useDebounced, ConnectButton } from './ui'
import { Stepper } from './Flow'

const chainId = appChain.id
/** Same minimum as the TradeBox redeem: 0.5% below the preview. */
const REDEEM_SLIPPAGE_BPS = 50

/**
 * Redeem built only from chain reads, for when Bankr's API is unavailable (or for indexes Inphinity does not list).
 * Refuses unless `hook.poolsOf(address)` proves the address is a Bankr index vault. No buy, no sell, no `?buy=` prefill.
 */
export function RedeemOnchain({ address, notice }: { address: Address; notice: ReactNode }) {
  const vault = useIsBankrVault(address)
  const meta = useReadContracts({
    contracts: [
      { chainId, address, abi: erc20Abi, functionName: 'symbol' },
      { chainId, address, abi: erc20Abi, functionName: 'name' },
      { chainId, address, abi: erc20Abi, functionName: 'decimals' },
    ],
    query: { enabled: vault.data === true, staleTime: Infinity },
  })

  if (vault.isLoading || (vault.data === true && meta.isLoading)) return <div className="empty"><span className="skel" style={{ width: '60%' }} /></div>
  if (vault.data === false) return <NotAnIndex address={address} />
  if (vault.data === undefined) {
    return (
      <div className="alert" data-testid="vault-check-failed">
        Could not reach Base to check this address{vault.error ? `: ${vault.error.message.split('\n')[0]}` : ''}. Try again later. <Link to="/indexes">Back to indexes</Link>
      </div>
    )
  }
  const symbol = meta.data?.[0]?.result ?? short(address)
  const name = meta.data?.[1]?.result
  const decimals = meta.data?.[2]?.result ?? SHARE_DECIMALS
  return (
    <>
      <div className="eyebrow"><Link to="/indexes">Indexes</Link> / {symbol}</div>
      <h2 className="title" style={{ marginTop: 4 }}>{name ?? symbol} {name && name !== symbol && <span className="muted mono" style={{ fontSize: 22 }}>{symbol}</span>}</h2>
      {notice}
      <div className="split">
        <div>
          <div className="box">
            <h3>About this view</h3>
            <div className="in">
              <KV k="Contract"><a href={`${EXPLORER}/token/${address}`} target="_blank" rel="noopener noreferrer">{short(address)} ↗</a></KV>
              <KV k="Bankr index vault">Yes (checked onchain)</KV>
              <div className="note">
                Redeeming burns your index tokens and sends you your slice of every token in the basket, straight from
                the index contract. It is free and works even when trading is paused.
              </div>
            </div>
          </div>
        </div>
        <div><RedeemBox index={address} symbol={symbol} decimals={decimals} /></div>
      </div>
    </>
  )
}

export function NotAnIndex({ address }: { address: string }) {
  return (
    <div className="empty" data-testid="index-not-found">
      <b>Not an index</b>
      <p style={{ margin: '6px 0 0' }}>
        {short(address)} is not a Bankr index token on Base, so Inphinity has nothing to show for it.{' '}
        <Link to="/indexes">Browse indexes →</Link>
      </p>
    </div>
  )
}

export function RedeemBox({ index, symbol, decimals }: { index: Address; symbol: string; decimals: number }) {
  const [amount, setAmount] = useState('')
  const tx = useTx()
  const flow = useFlow()
  const elig = useEligibility()
  const shares = useShareBalance(index)
  const amt = parse(amount, decimals)
  const debounced = useDebounced(amt, 400)
  const tooMuch = shares.data !== undefined && amt > shares.data

  const preview = useReadContract({
    chainId, address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [index, debounced],
    query: { enabled: debounced > 0n, retry: false, refetchInterval: 15_000 },
  })
  const tokens = preview.data?.[0] ?? []
  const tokenMeta = useReadContracts({
    contracts: tokens.flatMap((t) => [
      { chainId, address: t, abi: erc20Abi, functionName: 'symbol' },
      { chainId, address: t, abi: erc20Abi, functionName: 'decimals' },
    ] as const),
    query: { enabled: tokens.length > 0, staleTime: Infinity },
  })

  /** One click = one flow: locked before the fresh preview read, so a double click gives one wallet prompt. */
  function submit() {
    const client = tx.client
    const account = tx.address
    if (!account || amt === 0n || !client) return
    const a = amt
    void flow.go(() => Promise.resolve([{
      id: 'redeem', title: `Redeem ${symbol} for the basket`, pending: 'Redeeming',
      why: 'Burns your index tokens and sends you your slice of every basket token, straight from the index contract.',
      run: async (phase) => {
        // Fresh preview right before sending, so the minimums reflect the latest basket.
        const [ts, amounts] = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [index, a] })
        return tx.write({
          address: index, abi: vaultAbi, functionName: 'redeem',
          args: [a, account, ts, amounts.map((x) => withSlippage(x, REDEEM_SLIPPAGE_BPS)), []],
        }, phase)
      },
    }]), () => { setAmount(''); void shares.refetch(); toast.success(`Redeemed ${symbol}. The basket tokens are in your wallet.`) }, {}, { flow: 'redeem', props: { index: symbol } })
  }

  return (
    <div className="box" data-testid="redeem-onchain">
      <h3>Redeem (onchain)</h3>
      <div className="in">
        <div className="lbl">
          <span>{symbol} to redeem</span>
          {shares.data !== undefined && (
            <button onClick={() => setAmount(formatUnits(shares.data, decimals))}>Balance {units(shares.data, decimals)}</button>
          )}
        </div>
        <AmountInput id="redeem-amount" value={amount} onChange={setAmount} unit={symbol} decimals={decimals} bad={tooMuch} />
        {preview.data && debounced > 0n && (
          <div className="note" style={{ marginTop: 0 }} data-testid="redeem-preview">
            You receive:{' '}
            {tokens.map((t, i) => {
              const sym = tokenMeta.data?.[2 * i]?.result as string | undefined
              const dec = tokenMeta.data?.[2 * i + 1]?.result as number | undefined
              return `${dec === undefined ? '…' : units(preview.data[1][i], dec)} ${sym ? ticker(sym) : short(t)}`
            }).join(' · ')}
            . Minimum per token: 0.5% below this.
          </div>
        )}
        {preview.error && debounced > 0n && <div className="alert">{friendlyError(preview.error)}</div>}
        {/* Redeem is an exit: open from every location (M-5). */}
        <ExitNotice gate={elig.exit} />
        <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={flow.reset} />
        {!tx.address ? <ConnectButton testId="redeem-connect" /> : !flow.failed && (
          <TxButton
            phase={flow.phase}
            testId="redeem-submit"
            disabled={!tx.address || amt === 0n || tooMuch || !preview.data}
            onClick={submit}
            label={!tx.address ? 'Connect wallet' : 'Redeem for the basket'}
          />
        )}
        <div className="note">Inphinity simulates the redeem first; nothing is sent until you confirm it in your wallet.</div>
      </div>
    </div>
  )
}
