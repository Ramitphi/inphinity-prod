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

## 4. Leveraging Bankr (brainstorm, 12 Nov 2026; proposal, not decided)

**Prompt (Ramit):** go through Bankr's docs and think about how Inphinity can use them. Bankr is a named partner for
the Programmable Stock Markets track. Source: Bankr's official agent docs (`BankrBot/skills`, `bankr/SKILL.md` and
`references/`, updated 9 Nov 2026). The specific X post Ramit shared could not be read from the session (x.com
blocked), so this does not reflect anything in that post.

**What Bankr is:** an AI agent with its own custodial wallets, used by people through X, Telegram, Farcaster, its
console, a CLI and a REST API (`api.bankr.bot`). Relevant pieces:
- **Trades Coinbase B20 stocks on Base** by prompt ("buy $100 of NVDA on base"). It lists 13 names: AAPL, AMZN,
  COIN, CRCL, GOOGL, INTC, META, MSFT, MSTR, NVDA, SNDK, SPCX and TSLA. A one-time location check blocks the US, the
  UK and sanctioned regions. Holding and transferring are not gated; only Bankr-routed stock *trades* are.
- **Skills:** anyone can install a skill into their Bankr agent by pasting a GitHub link to a `SKILL.md`. This is
  distribution to Bankr's users.
- **Arbitrary contract calls** (`/wallet/submit`, the agent's contract tools) are allowed only on accounts with MFA.
  Every account has spend limits ($500 per day and per transaction by default).
- **Automations:** DCA, TWAP and limit orders on swaps, plus scheduled agent prompts (Bankr Club, minimum interval
  10 minutes).
- **x402 Cloud:** host a paid API endpoint (pay per request in USDC on Base). The first 1,000 requests a month carry
  no platform fee; after that Bankr takes 5%.
- **Projects page** (bankr.bot/projects): description, team, products and an update timeline. Linking a token is
  optional.
- **Token launches** (Doppler on Base) can pair a new token with a Coinbase B20 stock as the quote asset. The creator
  earns 0.665% of volume, and 15% of supply vests to the creator over a year.
- Bankr works on mainnets only (Base, not Base Sepolia).
- Separately, Bankr runs agent-managed Aerodrome liquidity for Coinbase stocks (launched Aug 2026).

**Ideas, ranked:**

| # | Idea | What it gives Inphinity | Cost | Verdict |
|---|---|---|---|---|
| 1 | **An Inphinity skill for Bankr agents** (`skills/inphinity/SKILL.md` in this repo, also offered to `BankrBot/skills`): "invest $50 in the AI-chips index", "create an index of NVDA 40 / MSFT 30 / GOOGL 30, fee 1%", "what's my Inphinity NAV?". The skill gives the agent the factory and fund addresses, ABIs and call order (approve USDC → `invest(usdc, minShares)`), plus read calls for NAV | Real onchain usage from Bankr's users and agents (judging is 50% traction); a natural fit for Bankr's partner prize; puts agent-driven fund creation into a Programmable Stock Markets entry without switching tracks | Low: a markdown skill and maybe a tiny read API. Needs our **mainnet** deployment first. Users need MFA on for contract calls | **Do it** once mainnet funds exist |
| 2 | **Bankr project page + update timeline** for Inphinity | Build-in-public surface (25%) in front of Bankr's audience; no token needed | Very low | **Do it** now |
| 3 | **SIPs through Bankr scheduled prompts** ("every Monday, invest $20 in BCHIP") | Recurring onchain invests without running our own keeper; revives the SIP idea | Free once #1 exists; users need Bankr Club | Document it in the skill |
| 4 | **x402 endpoints** for index data (NAV, holdings, basket quotes) | Agents can pay to use Inphinity data; a small "agentic" angle | Low–medium | Optional, later |
| 5 | **Bankr as the fund's trading venue** | — | — | **No:** Bankr swaps always pay out to the caller's own Bankr wallet, so a fund contract can't use them. The venue stays a DEX adapter (DECISIONS §3) |
| 6 | **Launch an Inphinity token on Bankr** (for example paired with a B20 stock) | Fee revenue and attention | Speculation and regulatory risk; distracts from the product; launching a token is optional in the campaign | **Not now** |

**Compliance:** Bankr's location check covers only trades Bankr routes. A Bankr wallet calling our fund contract
directly would not pass through it, so Inphinity still needs its own non-US gate (§3), and the skill must state the
non-US restriction.

**Open:** read the post Ramit shared; ask in Bankr's Stocks Maxxing Telegram group what the partner prize rewards
and whether they want skills submitted to `BankrBot/skills`.
