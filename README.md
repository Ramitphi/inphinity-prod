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
| **Indexes** (`/`) | Live stock-only indexes on Base (every basket token is a tokenized stock) with NAV, 24h change, volume and Strength (liquidity) | Bankr public API (`kind=stocks`) |
| **Index** (`/index/<address>`) | Basket with target vs current weights, prices and values; fees; rebalancing; your position | Bankr API + `IndexLens` / vault reads |
| **Community** (on each index page) | Every stock-only index gets a room automatically: run by the index's creator, holders post (at least $1 at NAV, 1–500 characters, one post per 30 s), anyone reads; the owner or an Inphinity admin can hide posts; posting is off in restricted locations. In-app only: no Telegram, XMTP or Farcaster groups (DECISIONS §12) | `api/rooms.ts` (Vercel Function) → `src/lib/rooms-server.ts`: room built from Bankr's API (owner = `creator`), EIP-191 signatures checked with viem `verifyMessage` on Base, holding = `balanceOf` × `IndexLens.navUsdE18`, posts in Vercel Blob |
| **Community coin** (in the Community box) | The index's creator can launch one coin for the room from their own wallet, priced in the index (every buy of it is paid in the index): name, symbol, description, opening value (default $10,000 at NAV), the fee split in words and a confirmation before launch. Everyone sees the coin card with a Basescan link and an index ↔ coin trade box. Off ("being set up") until Inphinity's launchpad is registered (DECISIONS §13) | Bankr Launch SDK (`@bankr/launch-sdk`) on Inphinity's launchpad: the browser runs `client.plan` / `client.launch` with `remoteAuthorizer`; `api/community/authorize.ts` approves only the creator's launch, one per room, for an index that passes Bankr's pairing checks; the rooms API's `coin` action checks `launchInfo` before attaching. Trades: V4Quoter + Universal Router through the coin's pool |
| **Buy / Sell** | USDC → index or index → USDC in one transaction | Quote with Uniswap `V4Quoter` (runs Bankr's hook), then the Universal Router `V4_SWAP` (SETTLE → SWAP_EXACT_IN_SINGLE → TAKE_ALL), with input approved through Permit2; 1% slippage floor; trades costing more than the fee + 1.5% are refused |
| **Redeem** | Index tokens → your slice of every stock, free, works even when trading is paused | `IndexLens.previewRedeem` then `IndexVault.redeem` |
| **Create** (`/create`) | Build an index from the eligible stocks: weights, ticker, rebalancing mode, fee, holder share, first buy (≥ $100). Presets: **Mag 7 at live market-cap weights**, Mag 7 equal, equal weights | Bankr `quote-create` (live blockers), then `build-create` (unsigned transactions), signed in your wallet. Live weights = Chainlink price on Base × shares outstanding from SEC filings (`src/lib/mag7.ts`) |
| **Portfolio** (`/portfolio`) | Your index tokens at NAV, and USDC | `balanceOf` + `IndexLens.navUsdE18` |
| **Stocks** (`/stocks`) | The tokenized stocks an index can hold, their price source and pool depth | Bankr component registry |

Every transaction carries the Inphinity **Builder Code** as an ERC-8021 suffix when `VITE_BUILDER_CODE` is set, so
the activity is attributed to Inphinity onchain.

**Eligibility, in two layers.** On Vercel, `middleware.ts` tags each visitor's country from IP geolocation; in the US
(and its territories), the UK or a sanctioned country or region, trading and creating are turned off and the pages stay
readable (`src/lib/geo.ts`). Everyone else confirms, before their first transaction, that they are 18+, not a US person
and not in a restricted place (a self-attestation, stored per browser). Full text: `/disclosures`.

## Run locally

Requires [bun](https://bun.sh) (npm fails on a peer-range conflict).

```bash
bun install
```

```bash
bun run dev
```

Optional settings go in `.env.local` (see `.env.example`): `VITE_RPC_URL` (a Base RPC; the public one rate-limits)
and `VITE_BUILDER_CODE` (from dashboard.base.org).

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

## Deploy (www.inphinity.trade)

The app is a static Vite build with an SPA rewrite (`vercel.json`). On Vercel:

1. Import `Ramitphi/inphinity-prod` as a project (or point the existing inphinity project at it). Framework: Vite.
   Install command `bun install`, build command `bun run build`, output directory `dist`.
2. Environment variables (Production): `VITE_BUILDER_CODE` (from dashboard.base.org) and `VITE_RPC_URL` (a Base
   mainnet RPC; the public one rate-limits). Neither is secret: Vite puts them in the browser bundle.
3. Move the `www.inphinity.trade` domain from the old (Arc) project to this one.
4. Index rooms (`/api/rooms`) reuse the Feed's Blob store (`BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN`). Optional:
   `ROOM_ADMINS` (comma-separated addresses that can hide posts in any room), `ROOM_MIN_USD` (smallest holding that
   may post, default 1) and `RPC_URL` (a Base RPC for the server's signature and balance checks). Server-side only.
5. Community coins (DECISIONS §13) stay off until the launchpad exists: register it with
   `bun scripts/community-launchpad.ts` (simulates; `--send --account <keystore>` sends, 0.01 ETH bond), then set
   `COMMUNITY_LAUNCHPAD_ID` and `COMMUNITY_SIGNER_KEY` (server-only; the signer's private key) and
   `VITE_COMMUNITY_LAUNCHPAD_ID` (the same id, for the browser).
6. Check the location block on the deployment: the response to `/` sets an `inphinity_geo` cookie (Vercel picks up
   `middleware.ts` at the project root). Locally there is no middleware, so only the self-attestation applies.

## Repo map

| Path | What's there |
|---|---|
| `src/lib/bankr.ts` | Bankr and Uniswap addresses on Base, ABI fragments, the Bankr API client, swap encoding |
| `src/lib/tx.tsx` | Sends transactions: chain switch, simulation, Builder Code suffix, Permit2 approvals |
| `src/lib/compliance.tsx`, `src/lib/geo.ts`, `middleware.ts` | The eligibility gate: restricted countries and regions, the Vercel middleware that tags the visitor's country, the self-attestation |
| `src/pages/Disclosures.tsx` | Who can use it, what the tokens are and are not, risks, no affiliation (`/disclosures`) |
| `src/hooks/bankr.ts` | Data hooks (indexes, index, components, balances, positions) |
| `src/lib/rooms.ts`, `src/lib/rooms-server.ts`, `api/rooms.ts`, `src/components/Room.tsx` | Index rooms: types, signed messages and Blob key layout; the server rules; the Vercel Function; the Community box |
| `src/lib/community.ts`, `src/lib/community-server.ts`, `api/community/authorize.ts`, `api/coin-metadata.ts`, `src/components/CommunityCoin.tsx`, `scripts/community-launchpad.ts` | Community coins: shared rules (opening value, metadata, pairing checks, pool key); the approval rules and routes; the launch panel and coin card; the launchpad setup script |
| `src/pages/`, `src/components/` | The app |
| `scripts/` | The no-send smoke and simulation checks |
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
