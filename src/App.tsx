import { useEffect, useRef } from 'react'
import { useAccountEffect } from 'wagmi'
import { getBytecode } from 'wagmi/actions'
import { config } from './config'
import { track } from './lib/analytics'
import { useRelayWake } from './lib/tx'
import { pageTitle } from './lib/og'
import { Header, Footer } from './components/Header'
import { MobileNotice } from './components/MobileNotice'
import { PageBoundary } from './components/ErrorBoundary'
import { redirect, usePath, Link } from './lib/router'
import { Indices, IndexPage } from './pages/Indices'
import { Create } from './pages/Create'
import { Portfolio } from './pages/Portfolio'
import { Profile } from './pages/Profile'
import { Stocks } from './pages/Stocks'
import { Disclosures } from './pages/Disclosures'
import { Feed } from './pages/Feed'
import { Analytics, isAnalyticsHost } from './pages/Analytics'

function Redirect({ to }: { to: string }) {
  useEffect(() => redirect(to), [to])
  return null
}

function Route({ path }: { path: string }) {
  // `/` is the static landing page (DECISIONS §51); the app's home is /indexes. `/` stays here only for a dev server
  // or host that serves the app shell at the root (analytics.inphinity.trade overrides the path above).
  if (path === '/indexes' || path === '/indices' || path === '/' || path === '') return <Indices />
  const m = /^\/index\/(0x[0-9a-fA-F]{40})\/?$/.exec(path)
  if (m) return <IndexPage key={m[1]} address={m[1]} />
  if (path === '/create') return <Create />
  if (path === '/portfolio') return <Portfolio />
  if (path === '/profile') return <Profile />
  if (path === '/stocks') return <Stocks />
  if (path === '/disclosures' || path === '/terms' || path === '/risks') return <Disclosures />
  if (path === '/feed') return <Feed />
  if (path === '/analytics') return <Analytics />
  if (path === '/prices' || path === '/markets') return <Redirect to="/stocks" />
  return <div className="empty">Page not found. <Link to="/indexes">Back to indexes</Link></div>
}

export default function App() {
  // analytics.inphinity.trade shows only the analytics page, whatever the path (DECISIONS §44).
  const real = usePath()
  const path = isAnalyticsHost() ? '/analytics' : real
  useRelayWake()
  // Which wallets people connect with, and whether they are smart accounts (contract code) or plain ones. Fresh
  // connections only, not the silent reconnect on page load. Never the address.
  useAccountEffect({
    onConnect({ address, connector, isReconnected }) {
      if (isReconnected) return
      void getBytecode(config, { address }).then((code) => !!code && code !== '0x').catch(() => null)
        .then((smart) => track('wallet_connected', { connector: connector.name, kind: smart === null ? null : smart ? 'smart' : 'plain' }))
    },
    onDisconnect() { track('wallet_disconnected') },
  })
  // In the app shell the window does not scroll; the page area does. Give it focus on each page so the keyboard
  // (space, arrows, Page Up/Down) scrolls it without a click first.
  const main = useRef<HTMLElement>(null)
  useEffect(() => { main.current?.focus({ preventScroll: true }) }, [path])
  // A title per page, so tabs, history and bookmarks say where you are (index pages add their symbol).
  useEffect(() => { document.title = pageTitle(path) }, [path])
  return (
    <div className="sheet">
      <Header />
      <main className="body" ref={main} tabIndex={-1}><PageBoundary key={path}><Route path={path} /></PageBoundary></main>
      <Footer />
      <MobileNotice />
    </div>
  )
}
