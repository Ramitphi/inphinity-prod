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

### Tuesday 17 November

| IST (UTC) | What happened | Proof |
|---|---|---|
| ~03:50 (22:20, 16 Nov) | **Finding + fix: small buys showed a raw revert.** A 1 USDC buy of MAG7 showed `quoteExactInputSingle reverted … 0x6190b2b0`. Decoded: V4Quoter `UnexpectedRevertBytes` → PoolManager `WrappedError(IndexHook, beforeSwap, …)` → **`IndexHook.BuyTooSmall()`** (`0xf6cdef70`); sells have `SellTooSmall()`. Neither the docs nor a view function state the floor. Probing the quoter on all 11 Base indexes: min buy ≈ max($1, $0.25 × basket size) after the index fee (MAG7 / CSUITE / BASE7 $1.76, AI12 / B12 $3.01, SPACE $1.01); MAG7 min sell ≈ 0.0199 shares. The trade box now shows the minimum buy (estimate checked against the quoter), blocks smaller buys with "Try at least $1.76", and turns every Bankr hook error into plain text. No transactions sent | branch `fix/small-buy-quote-error` |
| ~04:05 (22:35, 16 Nov) | **Fix: a full sell left dust, shown on Portfolio as "0 held · $0.00"** (Ramit, CSUITE). The Sell "Balance" button filled the amount from a JS float (`Number(formatUnits(…)).toString()`, ~16 significant digits), so an 18-decimal balance lost its tail: over 1,000 random balances 513 left dust and 481 went over the balance (field turns red). Portfolio listed any balance > 0. Now the button fills `formatUnits(balance)` exactly, the share input accepts 18 decimals so that amount stays editable, and Portfolio hides balances under 0.000001 token. Playwright with a mock wallet (CSUITE balance patched at the RPC, the rest live Base) at 1280/390 px: 300 wei dust → no row; 4.912345678901234567 → row shows, Sell max fills the exact amount, not red; no app console errors. No transactions sent | branch `fix/ui-bug-bash` |

## Open items

- [x] Ramit decides the direction: build on Bankr indexes (DECISIONS §5 A)
- [ ] Confirm whether MAG7 (`0x4a2f…591f`, creator `0xf762…0abb`) is Ramit's
- [ ] Deploy to Vercel (www.inphinity.trade) with VITE_BUILDER_CODE and VITE_RPC_URL
- [ ] First real trade from Ramit's wallet (small buy)
- [ ] ENS names (DECISIONS §6): deferred by Ramit until the Base app ships
- [ ] Register a Builder Code on dashboard.base.org
- [ ] Start build-in-public posts on X (tag @buildonbase)
- [ ] Bankr: create the Inphinity project page; write the Inphinity skill after the mainnet deploy (DECISIONS §4)
- [x] Inherited lint errors: gone with the fund-specific modules; `oxlint` is clean
