/**
 * Profile (DECISIONS §59): the connected wallet, how to add funds to it, and how to send funds out. Made for the email
 * wallet, which has no wallet app of its own (Receive, Withdraw, Export wallet, Log out), and useful for any wallet
 * (Receive and Withdraw work the same; a MetaMask user pays the gas, an email user doesn't).
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useAccount, useDisconnect } from 'wagmi'
import { erc20Abi, getAddress, isAddress, zeroAddress, type Address } from 'viem'
import QRCode from 'qrcode'
import { toast } from 'sonner'
import { BANKR } from '../lib/bankr'
import { units, parse, short } from '../lib/format'
import { track, usdBucket } from '../lib/analytics'
import { emailBridge, isEmailConnector, onEmailBridge } from '../lib/email-wallet'
import { BASE_BRIDGE_URL, onrampUrl } from '../lib/funding'
import { useFlow, useTx } from '../lib/tx'
import { useEthBalance, useIndexList, usePositions, useUsdcBalance } from '../hooks/bankr'
import { AmountInput, ConnectButton, KV, TxButton } from '../components/ui'
import { CopyAddress } from '../components/Funding'
import { Stepper } from '../components/Flow'
import { Link } from '../lib/router'

const ONRAMP_APP_ID = import.meta.env.VITE_ONRAMP_APP_ID
const ext = { target: '_blank', rel: 'noopener noreferrer' } as const

export function Profile() {
  const { address, connector, isConnected } = useAccount()
  if (!isConnected || !address) return (
    <>
      <div className="page-top"><h2 className="title">Profile</h2></div>
      <div className="empty cta" data-testid="profile-connect">
        <div>Log in to see your wallet, add funds or send them out.</div>
        <ConnectButton className="solid" testId="profile-login" />
      </div>
    </>
  )
  const email = isEmailConnector(connector)
  return (
    <>
      <div className="page-top"><h2 className="title">Profile</h2></div>
      <div className="profile" data-testid="profile">
        <Account address={address} email={email} wallet={connector?.name ?? 'Wallet'} />
        <Receive address={address} />
        <Withdraw address={address} email={email} />
      </div>
    </>
  )
}

function Account({ address, email, wallet }: { address: Address; email: boolean; wallet: string }) {
  const login = useSyncExternalStore(onEmailBridge, () => emailBridge().email)
  const exportWallet = useSyncExternalStore(onEmailBridge, () => emailBridge().exportWallet)
  const usdc = useUsdcBalance()
  const eth = useEthBalance()
  const { disconnect } = useDisconnect()
  return (
    <section className="box" data-testid="profile-account">
      <h3>Your wallet</h3>
      <div className="in">
        <KV k="Logged in with">{email ? <>Email{login ? <> · {login}</> : null}</> : wallet}</KV>
        <KV k="Network fees">{email ? 'Paid by Inphinity' : 'Paid by you, in ETH'}</KV>
        <KV k="USDC on Base">{usdc.data === undefined ? '…' : units(usdc.data, 6)}</KV>
        {!email && <KV k="ETH on Base">{eth.data === undefined ? '…' : units(eth.data, 18)}</KV>}
        <KV k="Index tokens"><Link to="/portfolio">See Portfolio →</Link></KV>
        <CopyAddress address={address} track="account" />
        {email && (
          <div className="note">
            This wallet was made for you when you logged in with email. Only you can use it: Inphinity can't move your
            funds. You can take it to another wallet app at any time with <b>Export wallet</b>.
          </div>
        )}
        <div className="profile-actions">
          {email && exportWallet && (
            <button type="button" className="btn" data-testid="profile-export" onClick={() => {
              track('wallet_exported')
              exportWallet().catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not open the export window.'))
            }}>Export wallet</button>
          )}
          <button type="button" className="btn" data-testid="profile-logout" onClick={() => { track('profile_logout_clicked', { wallet: email ? 'email' : 'other' }); disconnect() }}>{email ? 'Log out' : 'Disconnect'}</button>
        </div>
      </div>
    </section>
  )
}

/** Receive: the address as text and QR code, and where to get USDC on Base. */
function Receive({ address }: { address: Address }) {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let live = true
    QRCode.toString(address, { type: 'svg', margin: 1, color: { dark: '#0a0a0a', light: '#ffffff' } })
      .then((s) => { if (live) setSvg(s) }, () => undefined)
    return () => { live = false }
  }, [address])
  return (
    <section className="box" data-testid="profile-receive">
      <h3>Add funds</h3>
      <div className="in">
        <p className="muted" style={{ margin: 0 }}>
          Send <b>USDC on Base</b> to this address. Trades are paid in USDC. Sending on another network, or another
          token, can lose the funds.
        </p>
        {/* Generated from the address by the qrcode library: no user input reaches this markup. */}
        {svg && <div className="qr" role="img" aria-label={`QR code of ${address}`} dangerouslySetInnerHTML={{ __html: svg }} />}
        <CopyAddress address={address} track="receive" />
        <ul className="profile-ways">
          <li>
            <b>With a card or bank account:</b>{' '}
            <a {...ext} href={onrampUrl(address, ONRAMP_APP_ID, 'USDC')} onClick={() => track('funding_link_clicked', { to: ONRAMP_APP_ID ? 'onramp' : 'coinbase-guide', action: 'profile' })}>
              {ONRAMP_APP_ID ? 'Coinbase Onramp (USDC on Base)' : 'how to buy USDC on Coinbase'} ↗
            </a>
          </li>
          <li><b>From an exchange:</b> withdraw USDC to the address above and choose the <b>Base</b> network.</li>
          <li><b>From another network:</b> <a {...ext} href={BASE_BRIDGE_URL}>Base's list of bridges ↗</a></li>
        </ul>
        <div className="note" style={{ fontSize: 13 }}>Third-party services, listed for convenience; Inphinity isn't affiliated with them. Balances refresh every 30 seconds.</div>
      </div>
    </section>
  )
}

type Asset = { key: string; token: Address; symbol: string; decimals: number; balance: bigint }

/** Withdraw: send USDC or index tokens from this wallet to another address on Base, one transaction. */
function Withdraw({ address, email }: { address: Address; email: boolean }) {
  const tx = useTx()
  const flow = useFlow()
  const usdc = useUsdcBalance()
  const { list } = useIndexList()
  const { positions } = usePositions(list)
  const assets: Asset[] = useMemo(() => [
    { key: 'usdc', token: BANKR.usdc, symbol: 'USDC', decimals: 6, balance: usdc.data ?? 0n },
    ...positions.map((p) => ({ key: p.index.address, token: p.index.address, symbol: p.index.symbol, decimals: 18, balance: p.shares })),
  ], [usdc.data, positions])
  const [key, setKey] = useState('usdc')
  const [amount, setAmount] = useState('')
  const [to, setTo] = useState('')
  const asset = assets.find((a) => a.key === key) ?? assets[0]
  const amt = parse(amount, asset.decimals)
  const dest = to.trim()
  const destOk = isAddress(dest, { strict: false })
  const destErr = !dest ? null
    : !destOk ? 'Not a valid address.'
    : getAddress(dest) === zeroAddress ? 'That address burns the funds.'
    : getAddress(dest) === getAddress(address) ? 'That is this wallet.'
    : assets.some((a) => getAddress(a.token) === getAddress(dest)) ? 'That is a token contract, not a wallet: the funds would be lost.'
    : null
  const tooMuch = amt > asset.balance
  const ready = amt > 0n && !tooMuch && destOk && !destErr

  const submit = () => {
    if (!ready) return
    const recipient = getAddress(dest)
    const a = amt
    const usd = asset.key === 'usdc' ? Number(a) / 1e6 : undefined
    void flow.go(() => Promise.resolve([{
      id: 'withdraw', title: `Send ${units(a, asset.decimals)} ${asset.symbol} to ${short(recipient)}`,
      pending: 'Sending', why: `Moves ${asset.symbol} from this wallet to ${recipient} on Base. It can't be undone.`,
      run: (phase) => tx.write({ address: asset.token, abi: erc20Abi, functionName: 'transfer', args: [recipient, a] }, phase),
    }]), () => {
      setAmount(''); void usdc.refetch()
      toast.success(`Sent ${units(a, asset.decimals)} ${asset.symbol} to ${short(recipient)}.`)
    }, {}, { flow: 'withdraw', props: { asset: asset.key === 'usdc' ? 'usdc' : 'index' }, completed: () => ({ usd: usd === undefined ? null : usdBucket(usd) }) })
  }

  return (
    <section className="box" data-testid="profile-withdraw">
      <h3>Send out</h3>
      <div className="in">
        <div className="lbl"><label htmlFor="wd-asset">Token</label></div>
        <div className="field">
          <select id="wd-asset" className="txt" data-testid="withdraw-asset" value={asset.key} onChange={(e) => { setKey(e.target.value); setAmount(''); track('withdraw_asset_selected', { asset: e.target.value === 'usdc' ? 'usdc' : 'index' }) }}>
            {assets.map((a) => <option key={a.key} value={a.key}>{a.symbol} · {units(a.balance, a.decimals)}</option>)}
          </select>
        </div>
        <div className="lbl"><label htmlFor="wd-amount">Amount</label> <button type="button" className="link" data-testid="withdraw-max" onClick={() => { track('withdraw_max_used', { asset: asset.key === 'usdc' ? 'usdc' : 'index' }); setAmount(units(asset.balance, asset.decimals).replace(/,/g, '')) }}>Max</button></div>
        <AmountInput id="wd-amount" value={amount} onChange={setAmount} unit={asset.symbol} decimals={asset.decimals} bad={tooMuch} />
        {tooMuch && <div className="hint bad">More than this wallet holds.</div>}
        <div className="lbl"><label htmlFor="wd-to">To address on Base</label></div>
        <div className={`field ${destErr ? 'bad' : ''}`}>
          <input id="wd-to" className="txt mono" data-testid="withdraw-to" placeholder="0x…" spellCheck={false} autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        {destErr && <div className="hint bad" data-testid="withdraw-to-error">{destErr}</div>}
        <div className="note" style={{ fontSize: 13 }}>
          Base network only. If you send to an exchange, check it accepts {asset.symbol} on Base; otherwise the funds can be lost.
          {email ? ' Network fee paid by Inphinity.' : ' Your wallet pays a small network fee in ETH.'}
        </div>
        <Stepper steps={flow.steps} busy={flow.busy} onRetry={() => void flow.retry()} onCancel={flow.reset} />
        {!flow.failed && (
          <TxButton phase={flow.phase} testId="withdraw-submit" disabled={!ready} onClick={submit}
            label={amt > 0n && destOk ? `Send ${units(amt, asset.decimals)} ${asset.symbol}` : 'Send'} />
        )}
      </div>
    </section>
  )
}
