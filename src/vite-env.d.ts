/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base Builder Code (bc_…) from dashboard.base.org; appended to every transaction as an ERC-8021 suffix. */
  readonly VITE_BUILDER_CODE?: string
  /** WalletConnect (Reown) project id from cloud.reown.com. Public, not a secret. Enables the WalletConnect option. */
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string
  /** Coinbase Developer Platform Onramp app id. Optional: without it the funding panel links to Coinbase's guide. */
  readonly VITE_ONRAMP_APP_ID?: string
  /** Properties per custom analytics event: 2 on Vercel Pro (default), 8 with Web Analytics Plus. */
  readonly VITE_ANALYTICS_PROPS?: string
  /** PostHog project API key (phc_…, public by design). Unset: PostHog is off. */
  readonly VITE_POSTHOG_KEY?: string
  /** Privy app id (public client id) from dashboard.privy.io. Unset: email login is off and Privy never loads. */
  readonly VITE_PRIVY_APP_ID?: string
}
