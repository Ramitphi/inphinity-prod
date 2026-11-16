# Inphinity on Base

**Index tokens from any tokenized stock: US today, Indian next.**

Inphinity is the app for building and holding **stock indexes on Base**. Pick tokenized stocks and weights, and one
transaction deploys an index token that holds the real Coinbase tokenized stocks. Anyone can buy it with USDC, sell it,
or redeem it for the stocks themselves at any time.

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
| **Indexes** (`/`) | Live stock-only indexes on Base (every basket token is a tokenized stock) with NAV, 24h change, volume and Strength (liquidity) | Bankr public API (`kind=stocks`) |
| **Index** (`/index/<address>`) | Basket with target vs current weights, prices and values; fees; rebalancing; your position | Bankr API + `IndexLens` / vault reads |
| **Buy / Sell** | USDC → index or index → USDC in one transaction | Quote with Uniswap `V4Quoter` (runs Bankr's hook), then the Universal Router `V4_SWAP` (SETTLE → SWAP_EXACT_IN_SINGLE → TAKE_ALL), with input approved through Permit2; 1% slippage floor; trades costing more than the fee + 1.5% are refused |
| **Redeem** | Index tokens → your slice of every stock, free, works even when trading is paused | `IndexLens.previewRedeem` then `IndexVault.redeem` |
| **Create** (`/create`) | Build an index from the eligible stocks: weights, ticker, rebalancing mode, fee, holder share, first buy (≥ $100). Presets: **Mag 7 at live market-cap weights**, Mag 7 equal, equal weights | Bankr `quote-create` (live blockers), then `build-create` (unsigned transactions), signed in your wallet. Live weights = Chainlink price on Base × shares outstanding from SEC filings (`src/lib/mag7.ts`) |
| **Portfolio** (`/portfolio`) | Your index tokens at NAV, and USDC; cost basis, unrealised and realised P&L (average cost) | `balanceOf` + `IndexLens.navUsdE18`; P&L from `/api/pnl`, built from onchain receipts ([DECISIONS §8](docs/DECISIONS.md)) |
| **Stocks** (`/stocks`) | The tokenized stocks an index can hold, their price source and pool depth | Bankr component registry |

Every transaction carries the Inphinity **Builder Code** as an ERC-8021 suffix when `VITE_BUILDER_CODE` is set, so
the activity is attributed to Inphinity onchain. Before the first transaction, each browser confirms it is not a US
person and not in the US, the UK or a sanctioned region (a self-attestation).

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

### P&L indexer (Postgres)

```bash
bun test
```

Unit tests for the receipt decoder and the average-cost ledger.

```bash
DATABASE_URL=postgres://… bun scripts/pnl-sync.ts
```

Syncs every stock-index trade from Bankr's swap feed into the database (receipts and NAV read from Base; nothing
sent), then checks each wallet's ledger against `balanceOf` onchain and prints its P&L and the traction stats.

```bash
bun run build && DATABASE_URL=postgres://… bun scripts/serve-local.ts
```

Serves the build and the `/api` functions together on http://localhost:4173, as Vercel does (`bun run dev` has no
`/api`, so Portfolio shows no P&L columns there).

## Deploy (www.inphinity.trade)

The app is a static Vite build with an SPA rewrite (`vercel.json`). On Vercel:

1. Import `Ramitphi/inphinity-prod` as a project (or point the existing inphinity project at it). Framework: Vite.
   Install command `bun install`, build command `bun run build`, output directory `dist`.
2. Environment variables (Production): `VITE_BUILDER_CODE` (from dashboard.base.org) and `VITE_RPC_URL` (a Base
   mainnet RPC; the public one rate-limits). Neither is secret: Vite puts them in the browser bundle.
3. **Storage → Postgres** (Vercel's Postgres, run by Neon): create a database and connect it to the project. This sets
   `POSTGRES_URL`. The tables are created on the first request.
4. Set `CRON_SECRET` (any long random string) so only Vercel's daily cron can call `/api/sync`. Optional:
   `INDEXER_RPC_URL`, a Base RPC for the server (otherwise `VITE_RPC_URL`, then the public RPC).
5. Move the `www.inphinity.trade` domain from the old (Arc) project to this one.

`/api/pnl?wallet=0x…` and `/api/stats` are read-only. They catch the indexer up when its data is more than a minute
old, and the daily cron in `vercel.json` (Hobby plans allow one a day) is the backstop.

## Repo map

| Path | What's there |
|---|---|
| `src/lib/bankr.ts` | Bankr and Uniswap addresses on Base, ABI fragments, the Bankr API client, swap encoding |
| `src/lib/tx.tsx` | Sends transactions: chain switch, simulation, Builder Code suffix, Permit2 approvals |
| `src/lib/compliance.tsx` | The eligibility gate |
| `src/hooks/bankr.ts` | Data hooks (indexes, index, components, balances, positions) |
| `src/pages/`, `src/components/` | The app |
| `api/`, `server/` | Vercel functions: the P&L indexer (Bankr swap feed → receipts → Postgres), `/api/pnl`, `/api/stats` |
| `scripts/` | The no-send smoke and simulation checks, the indexer check (`pnl-sync.ts`) and a local server (`serve-local.ts`) |
| `contracts/` | The ETHGlobal fund contracts (`IndexFund`, `IndexFactory`, `StockExchange`) with 134 Foundry tests, kept as a testnet demo; not used by the app |
| `docs/` | Decisions, build log, the Base handoff and Base docs research |

## Limits

- **Not securities advice, not an offer.** Index tokens and tokenized stocks give no ownership, voting or other rights
  in the companies. Inphinity is not affiliated with or endorsed by Coinbase, Base, Bankr or any listed company.
- **Not for US persons.** The gate is a self-attestation, not a verification.
- **Bankr dependency.** Indexes run on Bankr's contracts, prices and API; Bankr can pause buys or sells (redeeming for
  the basket always works). Creating an index needs a first buy of at least $100, locks the creator's own tokens for 24
  hours, and the fee can never be changed.
