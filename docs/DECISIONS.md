# Inphinity on Base: product and design decisions

Decisions for the Base version of Inphinity (Base "Stocks Maxxing Season", 5 Nov – 5 Dec 2026). Each entry gives the
decision, the options weighed and why. The ETHGlobal decisions (CCTP vs wrapping, inventory exchange vs AMM, NAV
shares, index-only, "since inception") are in the hackathon repo:
[Ramitphi/inphinity `docs/DECISIONS.md`](https://github.com/Ramitphi/inphinity/blob/main/docs/DECISIONS.md).
Timeline: [`BUILD_LOG.md`](BUILD_LOG.md). Platform research: [`research/BASE_DOCS_MAP.md`](research/BASE_DOCS_MAP.md).

> Pitch: **index funds from any tokenized stock: US today, Indian next.**

---

## 1. A fresh repo from the hackathon core, not a fork with history (12 Nov 2026)

**Ramit:** "I don't want to bring all the commit history; create an initial Base boilerplate based on my hackathon
build."

**Decision:** `inphinity-prod` starts from one initial commit containing the parts of the ETHGlobal build that carry
over to Base. The hackathon repo stays the record of 5–7 Nov.

| Kept | Dropped (still in the hackathon repo) | Why dropped |
|---|---|---|
| `IndexFund`, `IndexFactory` (with its optional naming hook), `IStockVenue`, `StockExchange` + `ReceiverTemplate`, 134 Foundry tests | Circle CCTP issuer scripts and Bridge Kit issuer console | Moved stocks Base → Arc. On Base the stocks are already native. |
| Web app: Indices, Create, Portfolio, Prices | Chainlink CCIP naming + ENSv2 registry on Sepolia, fallback relayer, ENS profile pages | Named funds from Arc to Ethereum Sepolia. Naming on Base is an open item (§3). |
| `docs/NAV.md`, `docs/HANDOFF_BASE.md` | Chainlink CRE workflow and laptop loop | Base has native Chainlink feeds for Coinbase stocks; CRE stays the option for uncovered or Indian stocks. |
| The 16 mock stocks' Base Sepolia addresses (they already exist there) | `SIPManager` (no UI), Durin `IndexRegistrar` (superseded), Arc Studio scaffolding, nine unused Circle SDK packages | Not used by the Base product. |

## 2. Base Sepolia first, using the existing 18-decimal mocks (12 Nov 2026)

**Facts (verified onchain, 11 Nov):** the 16 hackathon mock stocks exist on Base Sepolia (18 decimals; the team
wallet holds and can mint them), and Circle USDC is at `0x036C…CF7e`. A no-key simulation of
`DeployBaseSepolia.s.sol` against Base Sepolia succeeds: the exchange, factory, wiring and 16 listings use about
14.3M gas (about 0.00016 ETH).

**Decision:** the boilerplate defaults to Base Sepolia, with the unchanged `StockExchange` as the venue and admin-set
prices. This gives a working end-to-end testnet product quickly. It is a starting point, not the final design: real
Coinbase stocks differ (§3).

## 3. Proposed plan for the campaign (awaiting Ramit's decision)

### What changes the plan
- **Judging is 50% traction (real usage, verified onchain), 25% product (utility, creativity, execution) and 25%
  build in public** (dated progress posts, community growth), per Base's announcement on X. The rules say testnet
  entries are not judged less favorably, but traction counts real onchain usage.
- **Projects that enable trading for US users are not eligible** (quest page FAQ).
- **Submission:** a Loom demo posted on X tagging @buildonbase, plus the form, by 11:59 PM UTC on 5 Dec. There is a
  separate $6,000 community-voted build-in-public award.
- **Coinbase stocks are on Base mainnet only:** 338 B20 tokens, 72 minted, **8 decimals**, UI multipliers for
  dividends. Only **10 have documented Chainlink feeds** (AAPL, AMZN, GOOGL, META, MSFT, MSTR, NVDA, SNDK, SPCX,
  TSLA). There are none on Base Sepolia.
- **A fund contract can hold them.** Every Coinbase stock gates sender, receiver and executor with one shared
  blocklist (policy 5) and no allowlists (read onchain for all 338 tokens). Risk: the issuer can blocklist an
  address.
- **NAV is raw balance × feed price.** The feed already includes the multiplier; `balanceOfUI × feed` would count
  it twice. A registry pause flag (`getOracleParams`) freezes prices during corporate actions.
- **The B20 factory is permissionless on Base Sepolia**, so we can issue 8-decimal B20 mock stocks there that behave
  like the real ones.
- The current `StockExchange` lists **18-decimal tokens only**, and the fund's pricing assumes 18-decimal stocks.

### Recommendation
1. **Track:** Programmable Stock Markets ("custom portfolios, indexes").
2. **Contracts: support any stock decimals.** Price per whole token and value holdings with each token's
   `decimals()`, with tests for 8-decimal stocks. This is the main contract change.
3. **Base Sepolia v2:** 8-decimal B20 mock stocks (via `createB20`) plus mock 8-decimal Chainlink-style feeds and a
   mock pause registry, so testnet mirrors mainnet.
4. **Mainnet venue (`IStockVenue` adapter):** prices from the Chainlink feeds; execution on a DEX with slippage bounded
   against the feed. Hard stops: registry paused, stale feed, blocklisted fund or router. Constituents are limited to
   the feed-backed tickers. Route choice (open): the 0x Swap API (the only route in the docs; needs an API key and a
   keeper) vs direct Aerodrome pools (where most volume trades; pools still to be checked onchain).
5. **Mainnet launch for traction** (if Ramit agrees): small, capped funds on real Coinbase stocks in the last week
   of November, with the non-US gate in place.
6. **Builder Codes** on every write (`dataSuffix`), so usage is attributed to Inphinity. Ramit registers the code on
   dashboard.base.org.
7. **US gate:** a jurisdiction check before invest, at least an attestation screen. To be decided.
8. **Build in public:** dated X posts tagging @buildonbase from this week.
9. **Later or optional:** fund names as Basenames subnames (`<fund>.inphinity.base.eth`; the registry supports
   `setSubnodeRecord`, not documented by Base), corporate-action history from `UIMultiplierUpdated`, Tokenized Stocks
   API metadata on the Prices board.
10. **Not now:** the agentic track (a project can win only one track), CRE, SIPs.

### Open questions for Ramit
- Go for a Base mainnet launch with real funds, or stay testnet-only?
- Mainnet route: 0x API, Aerodrome pools, or a partner venue (Bankr, BaseStonk)?
- How to gate US users?
