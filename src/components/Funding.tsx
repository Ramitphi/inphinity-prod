import type { ReactNode } from 'react'
import { useAccount, useBalance, useBytecode, useGasPrice, useReadContract } from 'wagmi'
import { appChain } from '../config'
import { units } from '../lib/format'
import { FUNDING_LINKS, ETH_USD_FEED, feeUsdText, gasNeedWei, type Step } from '../lib/funding'
import { FEED_DECIMALS, feedAbi } from '../lib/mag7'

const chainId = appChain.id

/** ETH balance on Base, what the next step needs for fees, and whether the account is a smart account. */
export function useGas(step: Step) {
  const { address } = useAccount()
  const eth = useBalance({ address, chainId, query: { enabled: !!address, refetchInterval: 30_000 } })
  const gasPrice = useGasPrice({ chainId, query: { refetchInterval: 60_000 } })
  const price = useReadContract({ chainId, address: ETH_USD_FEED, abi: feedAbi, functionName: 'latestRoundData', query: { staleTime: 5 * 60_000 } })
  // Smart accounts (e.g. Coinbase Smart Wallet) have code and may have fees sponsored; we can't tell, so we only warn.
  const code = useBytecode({ address, chainId, query: { enabled: !!address, staleTime: Infinity } })
  const needWei = gasNeedWei(step, gasPrice.data)
  const ethUsd = price.data ? Number(price.data[1]) / 10 ** FEED_DECIMALS : undefined
  return {
    balance: eth.data?.value,
    known: eth.data !== undefined,
    needWei,
    low: eth.data !== undefined && eth.data.value < needWei,
    feeText: feeUsdText(needWei, ethUsd),
    smart: !!code.data && code.data !== '0x',
  }
}

/** Links for getting USDC or ETH onto Base, folded away until asked for. */
export function FundingHelp({ what }: { what: 'USDC' | 'ETH' }) {
  return (
    <details className="small" data-testid={`funding-help-${what}`}>
      <summary className="link small">How to get {what} on Base</summary>
      <ul className="facts" style={{ marginTop: 6 }}>
        <li><p>From an exchange account: withdraw {what} and choose <b>Base</b> as the network. Sending on another network can lose the funds.</p></li>
        <li><p>From another chain: bridge {what} to Base.</p></li>
        {FUNDING_LINKS.map((l) => <li key={l.href}><a href={l.href} target="_blank" rel="noopener noreferrer">{l.label} ↗</a></li>)}
      </ul>
      <p className="small">These are general routes, not a recommendation of any exchange or bridge.</p>
    </details>
  )
}

/** Shown when an amount is more than the wallet's USDC. */
export function LowUsdc({ have, action = 'buy' }: { have: bigint | undefined; action?: string }) {
  return (
    <div className="alert" data-testid="low-usdc">
      You have {units(have ?? 0n, 6)} USDC on Base. Add USDC to {action}.
      <FundingHelp what="USDC" />
    </div>
  )
}

/** A warning (never a block) when the wallet may not have enough ETH for the next step's network fee. */
export function GasWarning({ step }: { step: Step }) {
  const { address } = useAccount()
  const g = useGas(step)
  if (!address || !g.low) return null
  return (
    <div className="info" data-testid="low-eth">
      You need a little ETH on Base for network fees{g.feeText ? ` (${g.feeText})` : ''}. You have {units(g.balance ?? 0n, 18)} ETH.
      {g.smart && <> Your wallet is a smart account: if it covers fees for you, you can ignore this.</>}
      <FundingHelp what="ETH" />
    </div>
  )
}

function Row({ ok, children }: { ok: boolean | undefined; children: ReactNode }) {
  return <li className={ok ? 'up' : ok === false ? 'down' : 'muted'}>{ok ? '✓' : ok === false ? '✗' : '…'} {children}</li>
}

/** "Before your first trade": a short checklist for a connected wallet that holds no index tokens yet. */
export function FirstTradeChecklist({ usdc, minUsdc }: { usdc: bigint | undefined; minUsdc?: bigint }) {
  const { chainId: walletChain } = useAccount()
  const g = useGas('buy')
  const onBase = walletChain === chainId
  const hasUsdc = usdc !== undefined && usdc > 0n && (!minUsdc || usdc >= minUsdc)
  return (
    <div className="note" data-testid="first-trade-checklist">
      <b>Before your first trade</b>
      <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 0' }}>
        <Row ok={onBase}>Wallet on Base{onBase ? '' : ' (switch network in your wallet)'}</Row>
        <Row ok={usdc === undefined ? undefined : hasUsdc}>USDC on Base{usdc !== undefined && <> · {units(usdc, 6)}</>}</Row>
        <Row ok={g.known ? !g.low || g.smart : undefined}>ETH for network fees{g.known && <> · {units(g.balance, 18)}</>}</Row>
      </ul>
    </div>
  )
}
