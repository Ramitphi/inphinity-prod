import { ConnectKitButton } from 'connectkit'
import { useAccount, useSwitchChain } from 'wagmi'
import { appChain } from '../config'
import { Link, usePath } from '../lib/router'
import { marketLine, marketShort, nyseStatus } from '../lib/market'
import { short, units } from '../lib/format'
import { useIndexes, useUsdcBalance } from '../hooks/bankr'
import { useNow } from './ui'
import { LoginButton } from './EmailLogin'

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
      {isConnected ? (
        <>
          {/* Profile (DECISIONS §59): add funds, send out, export or log out. */}
          <Link to="/profile" className="wallet" data-testid="profile-link">Profile</Link>
          <ConnectKitButton.Custom>
            {({ show, address, ensName }) => (
              <button className="wallet" onClick={show}>{ensName ?? short(address)} · {units(bal.data, 6)} USDC</button>
            )}
          </ConnectKitButton.Custom>
        </>
      ) : <LoginButton className="wallet solid" testId="login" />}
    </>
  )
}

const NAV = [['/indexes', 'Indexes'], ['/feed', 'Feed'], ['/create', 'Create'], ['/portfolio', 'Portfolio'], ['/stocks', 'Stocks']] as const

export function Header() {
  const path = usePath()
  const now = useNow(30_000)
  const nyse = nyseStatus(new Date(now))
  const { data: list } = useIndexes()
  const paused = list ? { paused: list.filter((i) => i.tradingPaused).length, total: list.length } : undefined
  const active = (to: string) => (to === '/indexes' ? path === '/indexes' || path === '/' || path === '/indices' || path.startsWith('/index/') : path.startsWith(to))
  return (
    <>
      <header className="mast">
        <Link to="/indexes" className="brand" aria-label="Inphinity, indexes">Inphinity<i aria-hidden="true" /></Link>
        <div className="right">
          <span className="status" data-testid="market-status" title={`${marketLine(nyse.open, paused)} · Base`}>
            <i className={`dot ${nyse.open ? 'on' : ''}`} aria-hidden="true" />
            <span className="hide-sm">{marketLine(nyse.open, paused)} · Base</span>
            <span className="show-sm">{marketShort(nyse.open, paused)}</span>
          </span>
          <Wallet />
        </div>
      </header>
      <nav className="nav" aria-label="Main">
        {NAV.map(([to, label], i) => (
          <Link key={to} to={to} className={active(to) ? 'on' : ''}><span className="idx">0{i + 1}</span>{label}</Link>
        ))}
      </nav>
    </>
  )
}

export function Footer() {
  return (
    <footer className="foot">
      <span>
        Not available to US persons · Not an offer or advice · No rights in the listed companies · Not affiliated with or
        endorsed by Coinbase, Base, Bankr or the companies · <Link to="/disclosures">Disclosures</Link>
      </span>
      {/* The marketing site's pages are static files outside the app (DECISIONS §51): plain links, full page loads. */}
      <span className="foot-links"><a href="/">About Inphinity</a> · <a href="/learn">Learn</a> · <a href="/#faq">FAQ</a></span>
    </footer>
  )
}
