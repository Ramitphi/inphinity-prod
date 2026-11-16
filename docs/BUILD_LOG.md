# Inphinity on Base: build log

Timestamped record of the Base version of Inphinity, built during Base's Stocks Maxxing Season (Quest Period
5 Nov – 5 Dec 2026). Times are **IST (UTC+5:30)** with UTC in brackets. Every entry links to a commit or an onchain
transaction where one exists. Testnet unless stated.

**Before this repo:** Inphinity was built at ETHGlobal Mumbai, 5–7 Nov 2026 (first commit 5 Nov 2026, 21:09 UTC, also
inside the Quest Period), on Arc Testnet with Base Sepolia stock issuance. That timeline is in
[Ramitphi/inphinity `docs/BUILD_LOG.md`](https://github.com/Ramitphi/inphinity/blob/main/docs/BUILD_LOG.md).

## Timeline

### Thursday 12 November

| IST (UTC) | What happened | Proof |
|---|---|---|
| ~03:45 (Wed 22:15) | Grounding session: read the hackathon repo and the Base handoff. Session network opened to Base docs, base.org, the Coinbase Tokenized Stocks API and the Base/Arc RPCs; Base docs MCP added (`.mcp.json`) | — |
| ~03:55 (Wed 22:25) | Finding: judging is 50% traction (verified onchain), 25% product, 25% build in public; projects enabling trading for US users are ineligible; submission is a Loom demo on X tagging @buildonbase by 5 Dec 23:59 UTC | [DECISIONS §3](DECISIONS.md) |
| ~04:05 (Wed 22:35) | Base docs research (agent): Coinbase B20 stocks are mainnet-only, 8 decimals, 10 with Chainlink feeds; one shared blocklist and no allowlists, so a fund contract can hold them; B20 factory permissionless on Base Sepolia | [`research/BASE_DOCS_MAP.md`](research/BASE_DOCS_MAP.md) |
| ~04:10 (Wed 22:40) | Verified onchain: the 16 hackathon mock stocks and Circle USDC exist on Base Sepolia; `DeployBaseSepolia.s.sol` simulates cleanly against Base Sepolia (≈14.3M gas, no broadcast) | `contracts/script/DeployBaseSepolia.s.sol` |
| ~04:20 (Wed 22:50) | **Initial Base boilerplate** (this repo's first commit): core contracts and the web app on Base Sepolia; Arc-only parts dropped (CCTP issuer, Bridge Kit, CCIP/ENS naming, CRE loop, Arc Studio scaffolding, SIPManager). `forge test` 134/134, `bun run build` and `tsc` pass | first commit |
| ~04:45 (Wed 23:15) | Bankr brainstorm from Bankr's official agent docs: lead idea is an Inphinity skill for Bankr agents (invest in or create funds by prompt) once mainnet funds exist; plus a Bankr project page. Bankr can't be the fund's venue (swaps pay the caller's own wallet) | [DECISIONS §4](DECISIONS.md) |
| ~05:05 (Wed 23:35) | **Finding:** Bankr already runs user-created index tokens on Base mainnet (stocks and crypto, mint and redeem against the basket, Chainlink and Bankr-signed prices, auction rebalancing), with an API that builds transactions for any wallet. Onchain: `IndexFactory` `0x49a3…46eB` creation open, $100 seed floor, 4 indexes. Proposal: build Inphinity's mainnet product on top of it | [DECISIONS §5](DECISIONS.md), [factory](https://basescan.org/address/0x49a3A6D33110425099A9f070d22f576f592b46eB) |
| ~05:15 (Wed 23:45) | **Decision (Ramit): build Inphinity on Bankr indexes** (DECISIONS §5 A). `api.bankr.bot` and `docs.bankr.bot` allowed in the session network | [DECISIONS §5](DECISIONS.md) |
| ~05:30 (Thu 00:00) | Bankr integration de-risked: live quote AI12 100 USDC → 30.66 shares (1.44% cost); buy, sell and redeem calldata pass `eth_call` simulation on Base mainnet with state overrides (no key, nothing sent) | `scripts/bankr-smoke.ts`, `scripts/bankr-simulate.ts` |
| ~05:40 (Thu 00:10) | Separate session started to prepare a market-cap-weighted MAG7 index for Ramit to create in Bankr's app (live weights, ticker check, free quote) | Claude session "MAG7 index on Bankr" |
| ~06:30 (Thu 01:00) | **App rebuilt on Bankr index tokens (Base mainnet):** Indexes, Index (basket, NAV, fees, rebalancing, Buy/Sell/Redeem), Create (`quote-create` → `build-create`, signed in the user's wallet), Portfolio, Stocks. Builder Code suffix (ERC-8021) on every transaction; non-US eligibility gate before any write. Playwright on live mainnet data: AI12 buy quote 100 USDC → 30.86 AI12, sell and redeem previews, 12 stocks, Mag 7 preset at 100%; no console errors at 1280/390px | this commit |
| ~07:00 (Thu 01:30) | ENSv2 brainstorm: ENSv2 is live on Ethereum mainnet (27 Oct 2026) from the same contract set the hackathon used on Sepolia; proposal to name Inphinity-created Bankr indexes `<ticker>.inphinity.eth` (Base coin type record, creator owns the name with renew-only rights, relayer writes records from onchain data) | [DECISIONS §6](DECISIONS.md) |
| ~16:45 (11:15) | **Decision (Ramit): ship the web app, stock-only.** Finding: the first stock-only Bankr indexes are live (MAG7 `0x4a2f…591f` created 11 Nov 23:24 UTC by `0xf762…0abb`, SPACE, COMPUTE). App lists stock-only indexes; Create gains a "Mag 7, live market cap" preset (Chainlink price × SEC shares outstanding; 12 Nov: AAPL 22.90%, NVDA 17.40%, MSFT 17.08%, GOOGL 15.97%, AMZN 12.75%, META 7.10%, TSLA 6.80%). Playwright on live data at 1280/390 px: list shows SPACE, MAG7, COMPUTE; preset picks 7 at 100% and sets Manual; no console errors | [DECISIONS §7](DECISIONS.md) |
| ~17:45 (12:15) | Repo: `main` created from `e5a9893` (all work so far) and set as the default branch by Ramit; from now on every change lands on `main` through a PR | [main](https://github.com/Ramitphi/inphinity-prod/tree/main) |
| ~18:30 (13:00) | **Create is back in the hackathon tile style** (Ramit): 3 steps (Name → Stocks & weights → Settings & review); selectable stock tiles, a slider and % box per picked stock, TOTAL check, Split equally, Mag 7 presets, Preview box. Playwright on live data at 1280/390 px: 12 tiles, live MAG7 preset → 7 tiles at 100.00%, totals update from typing and sliders, review shows 7 stocks, no console errors | this commit |

### Monday 16 November

| IST (UTC) | What happened | Proof |
|---|---|---|
| ~20:30 (15:00) | **Launch teaser video** (Ramit: Wall Street vibes, paper clips, charts, the product screens): 52 s, 1920×1080, 30 fps, rendered deterministically from `marketing/launch-video/launch.html` with Playwright + ffmpeg, using screens captured from the production build on live data. Scenes: ticker tape and "Wall Street meets onchain" → illustrative NAV chart, seven stock tickets clipped into one token → Indexes → Create (tiles, live cap weights) → Buy / Redeem → the stack (Coinbase, Chainlink, Bankr, Base) → closer with compliance lines. No audio. MP4 delivered to Ramit; sources in the repo, outputs git-ignored | `marketing/launch-video/` |
| ~21:30 (16:00) | **Launch video v2, in the product's own design** (Ramit: the dark cut felt off; make it immersive and on-theme): the real stylesheet and live data; the sheet comes alive (tape prints, masthead stamps, board fills, cursor taps tiles, sliders glide to live cap weights, real 250 USDC buy quote and 25-token redeem), with a camera moving through the page. 58 s, 1920x1080, 30 fps. `data.ts` bakes the data read-only | `marketing/launch-video/` |
| ~22:15 (16:45) | **Launch video: original score added** (Ramit: aspirational, settled, no rush). `score.py` synthesises the music from scratch (72 bpm, D major pad progression, plucked arpeggio, sub bass, swell into the closer, shimmer) plus on-cue UI sounds (tape ticks, masthead stamps, tile taps, rubber stamps, redeem click). Mix revised after a spectrogram check (whoosh tamed, pad and arpeggio opened up, bigger swell): -14.9 LUFS, LRA 5.8 LU, peak -0.9 dBFS; muxed as AAC 192 kbps. No licensed material | `marketing/launch-video/score.py` |
| ~23:00 (17:30) | **Launch video: lofi score** (Ramit: lofi, a bit upbeat, more engaging, same music). Same four chords at 88 bpm with swung 8ths: Rhodes comping with tape wow, warm sidechained bass, a soft boom-bap kit, a bell hook from 30 s, vinyl crackle; intro build, a breakdown under "the stack", a closer and a ring-out. Rebalanced once after a spectrogram check (softer, darker drums; fuller keys). -13.0 LUFS, peak -1.0 dBFS | `marketing/launch-video/score.py` |
| ~23:30 (18:00) | **Launch video: aspirational, upbeat score replaces the lofi one** (Ramit: drift away from lofi; aspirational and a bit upbeat). 96 bpm so bars land on the scene cuts; D–A/C#–Bm–G; bright saw pads, 16th pluck arpeggio, octave bass, piano, four-on-the-floor kick with claps and shaker, crashes and snare-roll builds, a lead melody from 30 s doubled in the closer. Rebalanced once after a spectrogram check (kick, claps and crashes down; pads, arpeggio and lead up). -14.6 LUFS, peak -0.9 dBFS | `marketing/launch-video/score.py` |

### Tuesday 17 November

| IST (UTC) | What happened | Proof |
|---|---|---|
| ~03:50 (22:20, 16 Nov) | **Finding + fix: small buys showed a raw revert.** A 1 USDC buy of MAG7 showed `quoteExactInputSingle reverted … 0x6190b2b0`. Decoded: V4Quoter `UnexpectedRevertBytes` → PoolManager `WrappedError(IndexHook, beforeSwap, …)` → **`IndexHook.BuyTooSmall()`** (`0xf6cdef70`); sells have `SellTooSmall()`. Neither the docs nor a view function state the floor. Probing the quoter on all 11 Base indexes: min buy ≈ max($1, $0.25 × basket size) after the index fee (MAG7 / CSUITE / BASE7 $1.76, AI12 / B12 $3.01, SPACE $1.01); MAG7 min sell ≈ 0.0199 shares. The trade box now shows the minimum buy (estimate checked against the quoter), blocks smaller buys with "Try at least $1.76", and turns every Bankr hook error into plain text. No transactions sent | branch `fix/small-buy-quote-error` |

### Tuesday 17 November

| IST (UTC) | What happened | Proof |
|---|---|---|
| ~03:30 (Mon 22:00) | Finding: Bankr prices the stocks with its own signed prices while the NYSE is closed (all seven MAG7 stocks showed `priceSource: "signed"`); the app showed value at NAV but no cost basis or P&L | [DECISIONS §8](DECISIONS.md) |
| ~04:00 (Mon 22:30) | **Decision (Ramit): P&L from onchain data in Vercel Postgres** (DECISIONS §8 B), not a log of the app's own trades, which would drift (trades elsewhere, redeems, reverted transactions, forged writes) | [DECISIONS §8](DECISIONS.md) |
| ~04:05 (Mon 22:35) | Findings: the public Base RPC refuses `eth_getLogs`; Bankr's DEX-Screener feed lists every index swap without a key; Base now makes ~5 blocks a second; 14 of 39 stock-index moves come from a wallet other than the transaction sender (ERC-4337 smart wallets), so wallets must come from receipts | [DECISIONS §8](DECISIONS.md) |
| ~04:10 (Mon 22:40) | **Finding: stock indexes barely trade.** 11–16 Nov: 36 transactions, 17 wallets, ~$3K across MAG7, SPACE, COMPUTE and CSUITE (MAG7: only its creation buy), against ~$21.6K on the BBULL crypto index alone. No transaction carries Inphinity's Builder Code yet | `bun scripts/pnl-sync.ts` |
| ~04:30 (Mon 23:00) | **P&L indexer + Portfolio P&L:** `server/` (receipt decoder, average-cost ledger, sync, queries), `api/pnl`, `api/stats`, `api/sync` (daily cron; sync on read otherwise), Portfolio cost and unrealised/realised P&L with a balance reconciliation. Local Postgres on live Base data: 36 transactions, **21/21 positions match `balanceOf`**, re-run idempotent; 9 unit tests pass; Playwright at 1280/390 px with two real holders (SPACE −$3.35 on $101.23; CSUITE + COMPUTE), no layout overflow. Nothing sent onchain | this commit |

## Open items

- [x] Ramit decides the direction: build on Bankr indexes (DECISIONS §5 A)
- [ ] Confirm whether MAG7 (`0x4a2f…591f`, creator `0xf762…0abb`) is Ramit's
- [ ] Deploy to Vercel (www.inphinity.trade) with VITE_BUILDER_CODE and VITE_RPC_URL
- [ ] First real trade from Ramit's wallet (small buy)
- [ ] ENS names (DECISIONS §6): deferred by Ramit until the Base app ships
- [ ] Register a Builder Code on dashboard.base.org (no trade carries it yet; `/api/stats` counts them once it is set)
- [ ] Vercel: add Postgres (Storage tab) to the project and set `CRON_SECRET`; then check `/api/stats` on the deployment
- [ ] Indexer: read vault `Transfer`/`Redeemed` logs when an RPC with `eth_getLogs` is set (`INDEXER_RPC_URL`), so redeems and transfers count (DECISIONS §8)
- [ ] Start build-in-public posts on X (tag @buildonbase)
- [ ] Bankr: create the Inphinity project page; write the Inphinity skill after the mainnet deploy (DECISIONS §4)
- [x] Inherited lint errors: gone with the fund-specific modules; `oxlint` is clean
