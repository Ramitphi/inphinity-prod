import { useQuery } from '@tanstack/react-query'
import { useAccount, useReadContracts } from 'wagmi'
import type { Address } from 'viem'
import { appChain } from '../config'
import { BANKR, WETH, bankrApi, feeSplitterAbi } from '../lib/bankr'
import { bps, units, usdN } from '../lib/format'
import { SHARE_ORIGIN, shareIntent, shareLink } from '../lib/funding'
import { useFlow, useTx, type StepDef } from '../lib/tx'
import { Stepper } from './Flow'
import { TxButton } from './ui'
import { track, usdBucket } from '../lib/analytics'

/**
 * Creator fees: every buy and sell of an index pays its fee; Bankr keeps 40% and the creator's part collects in
 * Bankr's FeeSplitter, in the currency the trader paid (USDC, or WETH through the WETH pool), until claimed.
 *
 * What can be claimed is read onchain (`claimable`) and the claim always goes to `BANKR.feeSplitter`, a fixed address,
 * never one from the API (the same rule as the Create check, review finding H-1). Bankr's `/indexes/fees` only adds
 * what each index has earned so far and the creator's share of the fee, for display.
 */
export function useCreatorFees(address: Address | undefined) {
  const onchain = useReadContracts({
    allowFailure: false,
    contracts: [BANKR.usdc, WETH].map((token) => ({
      chainId: appChain.id, address: BANKR.feeSplitter, abi: feeSplitterAbi, functionName: 'claimable', args: [address!, token],
    }) as const),
    query: { enabled: !!address, refetchInterval: 60_000 },
  })
  const api = useQuery({
    queryKey: ['bankr', 'creator-fees', address?.toLowerCase()],
    enabled: !!address,
    staleTime: 60_000,
    retry: 1,
    queryFn: () => bankrApi.creatorFees(address!),
  })
  const [usdc, weth] = onchain.data ?? [undefined, undefined]
  return { usdc, weth, byIndex: api.data?.byIndex ?? [], isLoading: onchain.isLoading, refetch: () => { void onchain.refetch(); void api.refetch() } }
}

type Created = { address: Address; symbol: string; componentCount?: number }

/**
 * The "Earned as a creator" card on Portfolio (design canvas B4): what's ready to claim, what each index you created
 * has earned, your share of every buy and sell, a one-step claim, and a share link. Shown when the wallet created an
 * index or has fees to claim.
 */
export function CreatorFeesCard({ created, onClaimed }: { created: Created[]; onClaimed?: () => void }) {
  const { address } = useAccount()
  const fees = useCreatorFees(address)
  const tx = useTx()
  const flow = useFlow()
  const usdc = fees.usdc ?? 0n
  const weth = fees.weth ?? 0n
  const hasFees = usdc > 0n || weth > 0n
  if (!address || (created.length === 0 && !hasFees && fees.byIndex.length === 0)) return null

  const ready = [usdc > 0n && `${units(usdc, 6)} USDC`, weth > 0n && `${units(weth, 18)} WETH`].filter(Boolean).join(' + ')
  const earned = fees.byIndex.map((i) => ({ ...i, usdc: BigInt(i.lifetimeStableRaw || '0'), weth: BigInt(i.lifetimeWethRaw || '0') }))
  const lead = created[0] ?? (earned[0] ? { address: earned[0].address as Address, symbol: earned[0].symbol } : undefined)

  /** One wallet step: `claim(token)` for one currency, `claimMany(you, tokens)` for both. Simulated first by tx.write. */
  const plan = (): Promise<StepDef[]> => Promise.resolve([{
    id: 'claim', title: `Claim ${ready}`, pending: 'Claiming',
    why: 'Sends the creator fees your indexes have earned from Bankr\'s fee contract to this wallet. One transaction; only network fees.',
    run: (phase) => {
      const tokens = [usdc > 0n && BANKR.usdc, weth > 0n && WETH].filter((t): t is Address => !!t)
      return tokens.length === 1
        ? tx.write({ address: BANKR.feeSplitter, abi: feeSplitterAbi, functionName: 'claim', args: [tokens[0]] }, phase)
        : tx.write({ address: BANKR.feeSplitter, abi: feeSplitterAbi, functionName: 'claimMany', args: [address, tokens] }, phase)
    },
  }])
  const claim = () => void flow.go(plan, () => { fees.refetch(); onClaimed?.() }, {}, { flow: 'fees_claim', props: { usd: usdBucket(Number(usdc) / 1e6) } })

  return (
    <article className="icard fees" data-testid="creator-fees">
      <div className="pf-k">Earned as a creator</div>
      <div>
        <span className="num fees-big" data-testid="fees-claimable">{fees.isLoading ? '…' : usdc > 0n || weth === 0n ? usdN(Number(usdc) / 1e6) : `${units(weth, 18)} WETH`}</span>
        <div className="icard-sub">{hasFees ? `ready to claim${weth > 0n && usdc > 0n ? ` (+ ${units(weth, 18)} WETH)` : ''}` : 'nothing to claim yet'}</div>
      </div>
      {earned.length > 0 && (
        <ul className="fees-list" data-testid="fees-by-index">
          {earned.map((i) => (
            <li key={i.address}>
              <span>{i.symbol}</span>
              <span>{usdN(Number(i.usdc) / 1e6)}{i.weth > 0n ? ` + ${units(i.weth, 18)} WETH` : ''} earned · you keep {bps(i.creatorBps)} of every buy and sell</span>
            </li>
          ))}
        </ul>
      )}
      {earned.length === 0 && created.length > 0 && (
        <div className="icard-sub">You keep part of the fee on every buy and sell of {created.map((c) => c.symbol).join(', ')}.</div>
      )}
      <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={() => flow.reset()} />
      <div className="icard-foot">
        {lead
          ? <a href={shareIntent('x', `I created ${lead.symbol}, an index of tokenized stocks on Base, on Inphinity. Not available in the US or the UK.`, shareLink(SHARE_ORIGIN, lead.address, 'x', 'fees'))} target="_blank" rel="noopener noreferrer" data-testid="fees-share" onClick={() => track('share_clicked', { channel: 'x', kind: 'creator' })}>Share {lead.symbol} →</a>
          : <span />}
        {!flow.failed && (
          <TxButton
            phase={flow.phase}
            className="solid"
            testId="fees-claim"
            disabled={!hasFees}
            onClick={claim}
            label={hasFees ? `Claim ${usdc > 0n ? usdN(Number(usdc) / 1e6) : `${units(weth, 18)} WETH`}` : 'Nothing to claim'}
          />
        )}
      </div>
      <div className="icard-sub" style={{ fontSize: 12 }}>A claim costs a few cents of network fee; fees can build up first.</div>
    </article>
  )
}
