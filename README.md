# Inphinity on Base

**Build your own index of tokenized stocks on Base.**

Inphinity is the app for building and holding **stock indexes on Base**. Pick tokenized stocks and weights, and one
transaction deploys an index token that holds Coinbase-issued tokenized stocks. Anyone eligible can buy it with USDC, sell
it, or redeem it for the tokenized stocks it holds at any time.

Under the hood every index is a **Bankr index token** ([docs](https://docs.bankr.bot/token-launching/index-tokens)):
an ERC-20 vault holding a basket of 2–20 tokens, traded through Uniswap v4 pools with Bankr's hook, priced by
Chainlink feeds (or Bankr-signed prices), and rebalanced by public auctions. Inphinity adds the stock-index product on
top: the index explorer, the builder, trading from your own wallet, the eligibility gate and onchain attribution.

Built for Base's [Stocks Maxxing Season](https://www.base.org/stocksmaxxing) (5 Nov – 5 Dec 2026, track:
Programmable Stock Markets). It started from the ETHGlobal Mumbai build
([Ramitphi/inphinity](https://github.com/Ramitphi/inphinity), 5–7 Nov 2026). Why it moved onto Bankr's index tokens:
[`docs/DECISIONS.md`](docs/DECISIONS.md) §5. Dated timeline: [`docs/BUILD_LOG.md`](docs/BUILD_LOG.md).

> **Base mainnet, real money.** Every transaction is signed by the user's own wallet; the app holds no keys and
> deploys no contracts. Not available to US persons.

## What you can do

| Page | What it does | How |
|---|---|---|
| **Feed** (`/feed`) | Mock-up: news on the interests you follow, each story ending in one action that respects your rules (interests, never-hold list, cap per company): buy a live index that fits, create one, or a refusal naming the rule with one-click fixes. Sample stories for now | `src/lib/mandate.ts` (plain-code weights, overlap, refusals) against live Bankr baskets; tagging via Bankr LLM Gateway decision models (`src/lib/news.ts`, `scripts/news-tag.ts`) |
| **Landing** (`/`) and **Learn** (`/learn`) | What Inphinity is and how it works, plus guides for search; static HTML in English, Spanish (`/es`), Brazilian Portuguese (`/pt-br`) and Indonesian (`/id`), plus `llms.txt` | `src/site/` written by `vite build` (DECISIONS §51, §52) |
| **Stock and index pages** (`/tokenized-stocks`, `/stock-indexes`) | A page per tokenized stock and per live stock index, in all four languages, for search | `api/market.ts` renders `src/site/market.ts` from Bankr data, cached at the edge (DECISIONS §53) |
| **Indexes** (`/indexes`) | Live stock-only indexes on Base (every basket token is a tokenized stock) with NAV, 24h change, volume and Strength (liquidity) | Bankr public API (`kind=stocks`) |
| **Index** (`/index/<address>`) | Basket with target vs current weights, prices and values; fees; rebalancing; your position | Bankr API + `IndexLens` / vault reads |
| **Buy / Sell** | USDC → index or index → USDC in one transaction | Quote with Uniswap `V4Quoter` (runs Bankr's hook), then the Universal Router `V4_SWAP` (SETTLE → SWAP_EXACT_IN_SINGLE → TAKE_ALL), with input approved through Permit2; 1% slippage floor; trades costing more than the fee + 1.5% are refused |
| **Redeem** | Index tokens → your slice of every stock, free, works even when trading is paused | `IndexLens.previewRedeem` then `IndexVault.redeem` |
| **Create** (`/create`) | Build an index from the eligible stocks: weights, ticker, rebalancing mode, fee, holder share, first buy (≥ $100). Presets: **Mag 7 at live market-cap weights**, Mag 7 equal, equal weights | Bankr `quote-create` (live blockers), then `build-create` (unsigned transactions), signed in your wallet. Live weights = Chainlink price on Base × shares outstanding from SEC filings (`src/lib/mag7.ts`) |
| **Recurring buy** (index page) | Buy a stock index daily, weekly or monthly. Every wallet the same way (MetaMask, Rabby, Coinbase Wallet, Coinbase Smart Wallet): approve USDC for the plan's buys and save it. Cancel any time from Portfolio, or revoke the approval | `contracts/RecurringBuy.sol` (no owner; NAV price floor) and `contracts/KeeperRelay.sol`, run by `/api/cron/recurring` every 15 minutes for plans made in the app (DECISIONS §50) |
| **Portfolio** (`/portfolio`) | Your index tokens at NAV, USDC and your recurring buys; cost basis, unrealised and realised P&L (average cost) | `balanceOf` + `IndexLens.navUsdE18`; P&L from `/api/pnl`, built from onchain receipts into Postgres (DECISIONS §27) |
| **Stocks** (`/stocks`) | The tokenized stocks an index can hold, their price source and pool depth | Bankr component registry |

Every transaction carries the Inphinity **Builder Code** as an ERC-8021 suffix when `VITE_BUILDER_CODE` is set, so
the activity is attributed to Inphinity onchain.

**Eligibility, in two layers.** On Vercel, `middleware.ts` tags each visitor's country from IP geolocation; in the US
(and its territories), the UK or a sanctioned country or region, trading and creating are turned off and the pages stay
readable (`src/lib/geo.ts`). Everyone else confirms, before their first transaction, that they are 18+, not a US person
and not in a restricted place (a self-attestation, stored per browser). Full text: `/disclosures`.

**Product analytics.** Vercel Web Analytics and PostHog get page views and the custom events in `src/lib/analytics.ts`
(wallet, eligibility, funding, trades, Create, fee claims, shares, Feed), with no addresses or exact amounts. PostHog
adds funnels, paths and heatmaps. Both are cookieless: nothing is stored in the browser and there is no consent popup
(DECISIONS §35).

## Run locally

Requires [bun](https://bun.sh) (npm fails on a peer-range conflict).

```bash
bun install
```

```bash
bun run dev
```

Optional settings go in `.env.local` (see `.env.example`): `VITE_BUILDER_CODE` (from dashboard.base.org),
`VITE_WALLETCONNECT_PROJECT_ID` (a public project id from cloud.reown.com; when set, the connect modal also offers
WalletConnect for phone wallets) and `VITE_ONRAMP_APP_ID` (a Coinbase Developer Platform Onramp app id for the "Before
your first trade" panel; without it the panel links to Coinbase's general how-to-buy page). Browser wallets and Coinbase
Wallet / Smart Wallet work without any setting. `bun run dev` has no API routes, so the app's reads fall back from
`/api/rpc` to the public Base RPC.

### Checks that send nothing

```bash
bun scripts/bankr-smoke.ts
```

Lists the live indexes and quotes a 100 USDC buy and the matching sell through the real hook.

```bash
bun scripts/bankr-simulate.ts
```

Runs the app's buy, sell and redeem calldata through `eth_call` on Base mainnet from a fresh address, using state
overrides for its balances and approvals (no key, no funds), and checks that a too-high minimum output reverts.

```bash
forge build && bun scripts/recurring-simulate.ts
```

Runs one recurring buy through `RecurringBuy` against live Base state (`eth_call` with state overrides) and checks
its price floor and index check. The schedule, cap and spend-permission rules are in `forge test --match-contract
RecurringBuyTest`.

```bash
bun scripts/mag7-weights.ts
```

Prints the Magnificent 7's live market-cap weights from the Chainlink feeds on Base (and checks each feed is the
right stock). Update the share counts in `src/lib/mag7.ts` after each quarter's filings.

```bash
bun scripts/mandate-check.ts
```

Checks the Feed's rules (weights sum to 100% within the cap, refusals instead of bending it) and runs the sample
stories against the live indexes. `bun scripts/news-tag.ts` prints the Bankr decision-model request (it sends only
when `BANKR_LLM_KEY` is set).

## Deploy (production: inphinity.trade · staging: base.inphinity.trade)

Both domains belong to the inphinity-prod Vercel project:
- **Production: `inphinity.trade`.** It redirects to `www.inphinity.trade`, which serves the app.
- **Staging: `base.inphinity.trade`.** Check changes there first.

The app is a static Vite build with an SPA rewrite (`vercel.json`). On Vercel:

1. Import `Ramitphi/inphinity-prod` as a project (or point the existing inphinity project at it). Framework: Vite.
   Install command `bun install`, build command `bun run build`, output directory `dist`.
2. Environment variables, per environment (Production for inphinity.trade, and the staging environment for
   base.inphinity.trade):
   - `VITE_BUILDER_CODE` (from dashboard.base.org). Not secret: Vite puts `VITE_*` values in the browser bundle. Give
     staging its own (or none), so test trades don't count as production traction.
   - `VITE_WALLETCONNECT_PROJECT_ID` (optional, cloud.reown.com; allowlist inphinity.trade, www.inphinity.trade and
     base.inphinity.trade there) and `VITE_ONRAMP_APP_ID` (optional, CDP Onramp app id). Not secret.
   - `RPC_URL` as a **Secret** (Production + Preview): a private Base mainnet RPC URL with its key
     (`https://base-mainnet.infura.io/v3/<API_KEY>`). Only the `/api/rpc` function reads it; the browser never sees
     it (DECISIONS §18). Never set an RPC URL as a `VITE_` variable. Unset, `/api/rpc` uses the public Base RPC, which
     rate-limits.
   - `RPC_SECRET` as a **Secret** (optional): the provider's API key secret, sent upstream as Basic auth.
   - `RPC_ORIGIN` (optional, not secret): the `Origin` header sent upstream for a key with an Origins allowlist;
     default `https://inphinity.trade`.
   - Any new host the browser calls must be added to the Content-Security-Policy in `vercel.json` (DECISIONS §12).
3. Domains (done 23 Nov): `inphinity.trade` and `www.inphinity.trade` point at this project for production, and
   `base.inphinity.trade` for staging. To keep staging separate, attach `base.inphinity.trade` to a staging branch or
   environment in Vercel (Settings → Domains).
4. Check the location block on the deployment: the response to `/` sets an `inphinity_geo` cookie (Vercel picks up
   `middleware.ts` at the project root). Locally there is no middleware, so only the self-attestation applies.

## Repo map

| Path | What's there |
|---|---|
| `src/lib/bankr.ts` | Bankr and Uniswap addresses on Base, ABI fragments, the Bankr API client, swap encoding |
| `api/rpc.ts`, `src/lib/rpc-proxy.ts`, `src/lib/rpc-methods.ts` | The browser's Base RPC: a read-only proxy to the private `RPC_URL` |
| `src/lib/tx.tsx`, `src/lib/txlock.ts` | Sends transactions: chain switch, simulation, Builder Code suffix, Permit2 approvals, batching; `useFlow` runs an action's wallet steps under a one-click lock |
| `src/lib/create-check.ts` | Checks Bankr's `build-create` transactions against the request before the wallet sees them |
| `src/lib/funding.ts`, `src/components/Funding.tsx`, `src/components/Flow.tsx` | What a wallet is missing on Base and how to get it; the step list and the success screen |
| `src/lib/portfolio.ts` | Known indexes and NAV fallbacks for the Portfolio when prices are stale or Bankr's API is down |
| `src/lib/compliance.tsx`, `src/lib/geo.ts`, `middleware.ts` | The eligibility gate for buying and creating (selling and redeeming stay open everywhere): restricted countries and regions, the Vercel middleware that tags the visitor's country, the self-attestation |
| `src/pages/Disclosures.tsx` | Who can use it, what the tokens are and are not, risks, no affiliation (`/disclosures`) |
| `src/hooks/bankr.ts` | Data hooks (indexes, index, components, balances, positions) |
| `src/pages/`, `src/components/` | The app |
| `server/`, `api/pnl.ts`, `api/stats.ts`, `api/sync.ts` | The P&L indexer: Bankr swap feed → receipts → Postgres, the average-cost ledger, P&L and traction stats |
| `scripts/` | The no-send smoke and simulation checks; `pnl-wallet.ts` (one wallet's P&L from the chain, no database) and `pnl-sync.ts` (fills a Postgres and checks every wallet) |
| `contracts/` | The ETHGlobal fund contracts (`IndexFund`, `IndexFactory`, `StockExchange`) with 134 Foundry tests, kept as a testnet demo; not used by the app |
| `docs/` | Decisions, build log, the Base handoff and Base docs research |

## Limits

- **Not securities advice, not an offer.** Index tokens and tokenized stocks give no ownership, voting or other rights
  in the companies. Inphinity is not affiliated with or endorsed by Coinbase, Base, Bankr or any listed company.
- **Not for US persons.** The location check uses IP geolocation (a VPN gets around it) and the rest is a
  self-attestation; neither is identity verification.
- **Bankr dependency.** Indexes run on Bankr's contracts, prices and API; Bankr can pause buys or sells (redeeming for
  the basket always works). Creating an index needs a first buy of at least $100, locks the creator's own tokens for 24
  hours, and the fee can never be changed.
