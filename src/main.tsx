import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { WagmiProvider } from 'wagmi'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConnectKitProvider } from 'connectkit'
import { Toaster } from 'sonner'
import { Analytics, track as vercelTrack } from '@vercel/analytics/react'
import { cleanUrl, setSender } from './lib/analytics'
import { capture, startPosthog } from './lib/posthog'
import { ConsentBar } from './components/Consent'
import { config } from './config'
import App from './App'
import './index.css'

const queryClient = new QueryClient()
// Custom events (src/lib/analytics.ts) go to Vercel Web Analytics; page views come from <Analytics />.
// The same events also go to PostHog (src/lib/posthog.ts) for per-person funnels and paths.
startPosthog()
setSender((name, props) => { vercelTrack(name, props); capture(name, props) })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <ConnectKitProvider>
          <App />
          <Toaster position="top-center" />
          {/* Page views without query strings (amounts, share tags); see cleanUrl. */}
          <Analytics beforeSend={(e) => ({ ...e, url: cleanUrl(e.url) })} />
          <ConsentBar />
        </ConnectKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>,
)
