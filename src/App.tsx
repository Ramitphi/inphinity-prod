import { useEffect } from 'react'
import { Header, Footer } from './components/Header'
import { redirect, usePath } from './lib/router'
import { Prices } from './pages/Markets'
import { Indices, IndexDetail } from './pages/Indices'
import { Create } from './pages/Create'
import { Portfolio } from './pages/Portfolio'
import { Link } from './lib/router'
import { DEPLOYED } from './lib/contracts'
import { appChain } from './config'

function Redirect({ to }: { to: string }) {
  useEffect(() => redirect(to), [to])
  return null
}

function Route({ path }: { path: string }) {
  // Index-only: funds are the home page. /indices stays as an alias; the old Markets board is now /prices.
  if (path === '/' || path === '' || path === '/indices') return <Indices />
  if (path === '/prices') return <Prices />
  if (path === '/markets' || path === '/board') return <Redirect to="/prices" />
  const m = /^\/index\/([^/]+)\/?$/.exec(path)
  if (m) return <IndexDetail key={m[1]} address={m[1]} />
  if (path === '/create') return <Create />
  if (path === '/portfolio') return <Portfolio />
  return <div className="empty">Page not found. <Link to="/">Back to index funds</Link></div>
}

export default function App() {
  const path = usePath()
  return (
    <div className="sheet">
      <Header />
      <main className="body">
        {!DEPLOYED && (
          <div className="alert">
            Inphinity's contracts are not deployed on {appChain.name} yet. Deploy them (README, "Deploy") and set
            VITE_EXCHANGE and VITE_FACTORY.
          </div>
        )}
        <Route path={path} />
      </main>
      <Footer />
    </div>
  )
}
