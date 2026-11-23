import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react'
import { Header, Footer } from './components/Header'
import { redirect, usePath, Link } from './lib/router'
import { Indices, IndexPage } from './pages/Indices'
import { Create } from './pages/Create'
import { Portfolio } from './pages/Portfolio'
import { Stocks } from './pages/Stocks'
import { Disclosures } from './pages/Disclosures'
import { Feed } from './pages/Feed'

function Redirect({ to }: { to: string }) {
  useEffect(() => redirect(to), [to])
  return null
}

/** Catches a render error in the routed page so one bad field shows a message instead of a white screen. */
class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Page crashed', error, info.componentStack) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="alert" data-testid="page-error">
        This page hit an error and could not be shown. Try reloading. <Link to="/">Back to indexes</Link>
      </div>
    )
  }
}

function Route({ path }: { path: string }) {
  if (path === '/' || path === '' || path === '/indices') return <Indices />
  const m = /^\/index\/(0x[0-9a-fA-F]{40})\/?$/.exec(path)
  if (m) return <IndexPage key={m[1]} address={m[1]} />
  if (path === '/create') return <Create />
  if (path === '/portfolio') return <Portfolio />
  if (path === '/stocks') return <Stocks />
  if (path === '/disclosures' || path === '/terms' || path === '/risks') return <Disclosures />
  if (path === '/feed') return <Feed />
  if (path === '/prices' || path === '/markets') return <Redirect to="/stocks" />
  return <div className="empty">Page not found. <Link to="/">Back to indexes</Link></div>
}

export default function App() {
  const path = usePath()
  return (
    <div className="sheet">
      <Header />
      <main className="body"><PageBoundary key={path}><Route path={path} /></PageBoundary></main>
      <Footer />
    </div>
  )
}
