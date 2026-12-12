import { useEffect, useState, type ReactNode } from 'react'
import { track } from '../lib/analytics'
import { toast } from 'sonner'
import type { Address } from 'viem'
import { useAccount, useBytecode, useReadContract } from 'wagmi'
import { appChain } from '../config'
import { units } from '../lib/format'
import {
  BASE_BRIDGE_URL, BASE_GET_FUNDS_URL, ETH_USD_FEED, ethBlocks, ethNeeded, ethText, feeUsdText, fundingNeeds, gasUnits,
  onrampUrl, type TradeKind,
} from '../lib/funding'
import { FEED_DECIMALS, feedAbi } from '../lib/mag7'
import { useBaseGasPrice, useEthBalance } from '../hooks/bankr'
import { isEmailConnector } from '../lib/email-wallet'

/**
 * The app's one funding check and panel (PRs #21 and #22 each had one; unified in the 23 Nov release, DECISIONS §15
 * and §16): what the connected wallet is missing on Base for this action, the fee in dollars, and how to get funds.
 */

const chainId = appChain.id
const ONRAMP_APP_ID = import.meta.env.VITE_ONRAMP_APP_ID
const ext = { target: '_blank', rel: 'noopener noreferrer' } as const

/**
 * Funds check before the wallet opens: USDC for a buy (or Create's first buy), ETH for network fees on every action.
 * `blocks` is true only when a plain wallet clearly can't pay the fee; smart accounts are warned, never blocked.
 */
export function useFunding(p: { kind: TradeKind; components: number; approvals: number; usdc?: bigint; usdcNeeded: bigint }) {
  const { address, connector } = useAccount()
  // The email wallet's gas is paid by Inphinity through Privy (DECISIONS §57): it never needs ETH, so a fresh one (no
  // ETH, no code) must not be blocked or told to buy ETH.
  const sponsored = isEmailConnector(connector)
  const eth = useEthBalance()
  const gasPrice = useBaseGasPrice()
  const price = useReadContract({ chainId, address: ETH_USD_FEED, abi: feedAbi, functionName: 'latestRoundData', query: { staleTime: 5 * 60_000 } })
  // Smart accounts (e.g. Coinbase Smart Wallet) have code and may have fees sponsored; we can't tell, so we only warn.
  const code = useBytecode({ address, chainId, query: { enabled: !!address, staleTime: Infinity } })
  const ethWei = gasPrice.data === undefined ? undefined : ethNeeded(gasUnits(p.kind, p.components, p.approvals), gasPrice.data)
  const needs = fundingNeeds({
    usdc: p.usdc, eth: eth.data, usdcNeeded: p.usdcNeeded, ethNeededWei: sponsored ? 0n : ethWei, needsUsdc: p.kind === 'buy' || p.kind === 'create',
  })
  const smart = !!code.data && code.data !== '0x'
  const ethUsd = price.data ? Number(price.data[1]) / 10 ** FEED_DECIMALS : undefined
  return {
    needs, smart, sponsored, eth: eth.data, refetchEth: eth.refetch,
    blocks: ethBlocks(needs, smart),
    feeText: ethWei === undefined ? undefined : feeUsdText(ethWei, ethUsd),
  }
}

/**
 * "Before your first trade": a checklist of what the wallet has on Base, what is missing (USDC to pay, ETH for network
 * fees) and three ways to get it. Shown only when something is missing. Third-party services are named as options
 * only; Inphinity has no relationship with them.
 */
export function FundingPanel({ funding, address, purpose, usdc }: {
  funding: ReturnType<typeof useFunding>; address: Address; purpose: 'buy' | 'sell' | 'redeem' | 'create'; usdc?: bigint
}) {
  const { chainId: walletChain } = useAccount()
  const { needs, eth, smart, sponsored, feeText } = funding
  const need = needs.usdc && needs.eth ? 'both' : needs.usdc ? 'usdc' : needs.eth ? 'eth' : null
  // Once per panel shown, per kind of need: what stops people at their first trade.
  useEffect(() => { if (need) track('funding_needed', { need, action: purpose }) }, [need, purpose])
  if (!needs.usdc && !needs.eth) return null
  const onBase = walletChain === chainId
  const asset = needs.usdc ? 'USDC' : 'ETH'
  const what = [needs.usdc && 'USDC', needs.eth && 'a little ETH'].filter(Boolean).join(' and ')
  return (
    <div className="fund" data-testid="funding-panel">
      <b>Before your first trade</b>
      <ul className="checks" data-testid="funding-checklist">
        <Check ok={onBase}>Wallet on Base{onBase ? '' : ' (your wallet will be asked to switch)'}</Check>
        {(purpose === 'buy' || purpose === 'create') && <Check ok={!needs.usdc}>USDC on Base{usdc !== undefined && <> · {units(usdc, 6)}</>}</Check>}
        {sponsored
          ? <Check ok>Network fees · paid by Inphinity</Check>
          : <Check ok={!needs.eth}>ETH for network fees{eth !== undefined && <> · {ethText(eth)}</>}</Check>}
      </ul>
      {needs.usdc && (
        <div className="need" data-testid="need-usdc">
          You need USDC on Base to {purpose === 'create' ? 'make the first buy' : 'buy'}. Trades are paid in USDC, a dollar
          stablecoin issued by Circle.
        </div>
      )}
      {needs.eth && (
        <div className="need" data-testid="need-eth">
          You need a little ETH on Base for network fees ({feeText ?? 'usually under $0.05 per transaction'}).
          {eth !== undefined && <> You have {ethText(eth)} ETH.</>}
          {smart && <> Your wallet is a smart account: if it covers fees for you, you can go ahead.</>}
        </div>
      )}
      <ol>
        <li>
          <b>Buy it with a card or bank account</b>:{' '}
          <a {...ext} href={onrampUrl(address, ONRAMP_APP_ID, asset)} data-testid="fund-onramp" onClick={() => track('funding_link_clicked', { to: ONRAMP_APP_ID ? 'onramp' : 'coinbase-guide', action: purpose })}>
            {ONRAMP_APP_ID ? `Coinbase Onramp (${asset} on Base)` : `how to buy ${asset} on Coinbase`} ↗
          </a>
          . Pick the Base network.
        </li>
        <li>
          <b>Bridge from another network</b>:{' '}
          <a {...ext} href={BASE_BRIDGE_URL} data-testid="fund-bridge" onClick={() => track('funding_link_clicked', { to: 'bridge', action: purpose })}>Base's list of bridges to Base ↗</a>
          {' · '}<a {...ext} href={BASE_GET_FUNDS_URL} onClick={() => track('funding_link_clicked', { to: 'base-guide', action: purpose })}>Getting funds onto Base (Base docs) ↗</a>
        </li>
        <li>
          <b>Send from an exchange</b>: withdraw {what} to your address below and choose the <b>Base</b> network. Sending on
          another network can lose the funds.
          <CopyAddress address={address} />
        </li>
      </ol>
      <div className="note" style={{ fontSize: 13, marginTop: 8 }}>
        Third-party services, listed for convenience; Inphinity isn't affiliated with them and doesn't recommend any
        exchange or bridge. Balances refresh every 30 seconds.
      </div>
    </div>
  )
}

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return <li className={ok ? 'up' : 'down'}>{ok ? '✓' : '✗'} {children}</li>
}

/** The address with a Copy button. `track` (Profile only) names where it sits, for `profile_address_copied`. */
export function CopyAddress({ address, track: where }: { address: Address; track?: 'account' | 'receive' }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="addr">
      <code title={address}>{address}</code>
      <button className="btn sm" data-testid="copy-address" onClick={() => {
        if (where) track('profile_address_copied', { where })
        navigator.clipboard?.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) },
          () => toast.error('Could not copy. Select the address and copy it by hand.'))
      }}>{copied ? 'Copied ✓' : 'Copy address'}</button>
    </div>
  )
}

