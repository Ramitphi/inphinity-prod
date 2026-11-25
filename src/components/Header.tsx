import { ConnectKitButton } from 'connectkit'
import { useAccount, useSwitchChain } from 'wagmi'
import { appChain } from '../config'
import { Link, usePath } from '../lib/router'
import { marketLine, masthead, nyseStatus } from '../lib/market'
import { pct, short, units } from '../lib/format'
import { useIndexes, useUsdcBalance } from '../hooks/bankr'
import { useNow } from './ui'

function Tape() {
  const { data, error } = useIndexes()
  const items = data ?? []
  if (!items.length) return <div className="tape"><div className="tape-inner" style={{ animation: 'none', paddingLeft: 24 }}>{data ? 'NO STOCK INDEXES YET · BUILD THE FIRST ONE' : error ? 'COULDN’T LOAD INDEXES FROM BANKR · RETRYING' : 'LOADING INDEXES FROM BASE…'}</div></div>
  const row = items.map((i) => (
    <span className="tape-item" key={i.address}>
      <b>{i.symbol}</b>
      {i.change24hPct === null ? <span className="flat">—</span> : i.change24hPct > -0.005
        ? <span className="up">▲{pct(Math.abs(i.change24hPct)).slice(1)}</span>
        : <span className="down">▼{pct(i.change24hPct).slice(1)}</span>}
    </span>
  ))
  return (
    <div className="tape" aria-label="Ticker">
      <div className="tape-inner" style={{ animationDuration: `${Math.max(20, items.length * 6)}s` }}>{row}{row}</div>
    </div>
  )
}

function Wallet() {
  const { chainId, isConnected } = useAccount()
  const { switchChain, isPending } = useSwitchChain()
  const bal = useUsdcBalance()
  const wrong = isConnected && chainId !== appChain.id
  return (
    <>
      {wrong && (
        <button className="wallet warn" disabled={isPending} onClick={() => switchChain({ chainId: appChain.id })}>
          {isPending ? 'Switching…' : 'Switch to Base'}
        </button>
      )}
      <ConnectKitButton.Custom>
        {({ show, isConnected, address, ensName }) => (
          <button className={`wallet ${isConnected ? '' : 'solid'}`} onClick={show}>
            {isConnected ? <>{ensName ?? short(address)} · {units(bal.data, 6)} USDC</> : 'Connect wallet'}
          </button>
        )}
      </ConnectKitButton.Custom>
    </>
  )
}

const NAV = [['/', 'Indexes'], ['/feed', 'Feed'], ['/create', 'Create'], ['/portfolio', 'Portfolio'], ['/stocks', 'Stocks']] as const

export function Header() {
  const path = usePath()
  const now = useNow(30_000)
  const nyse = nyseStatus(new Date(now))
  const { data: list } = useIndexes()
  const paused = list ? { paused: list.filter((i) => i.tradingPaused).length, total: list.length } : undefined
  const active = (to: string) => (to === '/' ? path === '/' || path === '/indices' || path.startsWith('/index/') : path.startsWith(to))
  return (
    <header>
      <Tape />
      <div className="mast">
        <div className="side">Build your own index<br />of tokenized stocks</div>
        <h1><Link to="/">INPHINITY</Link></h1>
        <div className="right"><Wallet /></div>
      </div>
      <div className="dateline">
        <span className="hide-sm">{masthead(new Date(now))}</span>
        <span data-testid="market-status"><span className={`dot ${nyse.open ? 'open' : ''}`} />{marketLine(nyse.open, paused)}</span>
        <span>Base</span>
      </div>
      <nav className="nav">
        {NAV.map(([to, label]) => <Link key={to} to={to} className={active(to) ? 'on' : ''}>{label}</Link>)}
      </nav>
    </header>
  )
}

export function Footer() {
  return (
    <footer className="foot">
      <span>
        Not available to US persons · Not an offer or advice · No rights in the listed companies · Not affiliated with or
        endorsed by Coinbase, Base, Bankr or the companies · <Link to="/disclosures">Disclosures</Link>
      </span>
      <span>Runs on Bankr index tokens on Base</span>
    </footer>
  )
}
