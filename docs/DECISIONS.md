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

## 5. Bankr already runs index tokens on Base: build on them? (12 Nov 2026; **decided: A**)

**Prompt (Ramit):** read https://docs.bankr.bot/token-launching/index-tokens-quickstart/ and think about how to use
it. Sources: Bankr's index-token docs (overview, quickstart, developers, contracts, auctions for fillers,
index-paired launches), read 12 Nov, plus onchain reads on Base mainnet.

**What Bankr built** (live on Base mainnet and Robinhood Chain):
- **An index is an ERC-20 vault** (`IndexVault`, 18 decimals) that holds a basket of 2–20 tokens: Coinbase B20
  stocks, crypto, or a mix. Anyone can create one.
- **Trading.** Each index trades on two Uniswap v4 pools (against USDC and against WETH) through one `IndexHook`.
  A buy purchases every basket token on its own venue and mints shares; a sell does the reverse. Any v4 router can
  trade it.
- **Redeem for the basket:** free, at any time, on the vault itself, and no role can pause it.
- **Prices:** Chainlink feeds where they exist, otherwise prices signed by Bankr. Stocks trade 24/7, using
  24-hour-market quotes and weekend pool averages.
- **Rebalancing:** off, manual (the creator proposes) or auto (monthly or on drift). Every rebalance has a 48 h
  notice, then public Dutch auctions with a 1% loss budget and 5% of value per day at most.
- **Fees:** the index fee is 0.25–1% per trade. Bankr keeps 40%; the creator splits the rest between themselves
  and the holders.
- **Creation:** a first buy of at least $100, the creator's own tokens locked for 24 h, and a basket "Strength"
  (liquidity) of at least $5,000.
- **No Bankr account needed.** A public read API covers indexes, NAV, components and auctions. `build-create`,
  `plan/build-propose` and `mode/build` return unsigned transactions for the user's own wallet.
- **No onchain location check.** A Bankr-signed buy pass is off by default per index; only Bankr's own app refuses
  stock-index buys from sanctioned countries. An app built on Bankr indexes must therefore gate the US itself.
- **Verified onchain, 12 Nov:** `IndexFactory` `0x49a3…46eB` has `creationOpen = true`, a $100 seed floor and
  **`vaultCount = 4`**. The product is new.

**What it means:** this is Inphinity's core product (user-created stock indexes, NAV, mint and redeem, Chainlink
prices), already live on mainnet, run by a campaign partner. It adds things we don't have: rebalancing, 24/7
pricing, real liquidity routing and a pause-proof redeem. Building our own mainnet venue (§3, items 2–5) would mean
competing head-on with it, with three weeks left.

**Options:**

| | A. Build on Bankr indexes (recommended) | B. Own contracts on mainnet (§3 as written) | C. Hybrid |
|---|---|---|---|
| Mainnet engine | Bankr `IndexFactory` / `IndexVault` | Our `IndexFund` plus a new DEX venue adapter, 8-decimal support, pause and staleness checks | Bankr for real stocks; our contracts only on testnet |
| Contract risk with real money | Bankr's audited, live contracts; we deploy none | New contracts holding user funds | As A |
| Work to Dec 5 | App and integration | Contracts, venue, security and app | A plus keeping the testnet stack alive |
| Differentiation | The product layer (below) | Our own design, but similar to Bankr's | As A |
| Partner fit | Strong: drives Bankr index volume | Competes with a partner | Medium |

**If A, what Inphinity adds on top of Bankr's engine:**
1. **The app for stock indexes:** theme baskets of the feed-backed stocks, an index explorer with NAV and
   since-inception performance against a benchmark (e.g. SPY or an equal-weight basket), holdings and drift, and
   rebalance notices in plain language.
2. **Create from your own wallet:** `quote-create`, then `build-create`, signed in our UI. We surface the $100
   minimum, the 24 h lock and the Strength rule before signing.
3. **Buy, sell and redeem** through the Uniswap Universal Router (quote with `V4Quoter`, which runs the hook), plus
   redeem-for-basket.
4. **Builder Code on every transaction,** so creations and buys are attributed to Inphinity onchain (traction is 50%
   of judging).
5. **An agent rebalancer:** an AI proposes baskets and rebalances and publishes its reasoning with each 48 h
   proposal, as Bankr's own guide recommends. This keeps the entry in Programmable Stock Markets.
6. **SIPs:** recurring buys of an index (our hackathon `SIPManager` idea, rebuilt as a keeper or small contract
   around the router). Check first whether Bankr already offers this.
7. **The non-US gate** in the app, with compliance wording.
8. **"Indian next":** still the story. When Indian tokenized stocks exist on Base, they become components.

**What changes elsewhere if A is chosen:**
- §3 items 2–4: the mainnet venue adapter and 8-decimal support are replaced by the Bankr integration. Our
  contracts stay as the testnet demo, with no new work.
- §4 idea 1: the Bankr-agent skill weakens, because Bankr's own agent can already create and trade indexes. The
  project page (§4 idea 2) still applies.

**Open questions for Ramit:**
- A, B or C?
- If A, is a $100 first buy per created index acceptable (the creator's own money, locked 24 h)?
- Should Inphinity-created indexes send part of the creator fee to holders (`holderShareBps`)?

**Decision (Ramit, 12 Nov):** **A. Build Inphinity on Bankr indexes.** Our own contracts stay in the repo as the
testnet demo, with no new work on them.

**Build plan:**
1. **Data:** `src/lib/bankr.ts` holds Bankr's public API (CORS-enabled, so the browser calls it directly), the
   Base addresses, the trimmed ABIs and the Universal Router encoding.
2. **Read pages:** an index list (stock-bearing first), an index page (basket, NAV, fees, rebalancing), Stocks (the
   eligible B20 stocks) and Portfolio (the user's index holdings at NAV).
3. **Write flows, all from the user's own wallet:**
   - create: `quote-create`, then `build-create`, then sign the returned transactions in order;
   - buy and sell: quote with `V4Quoter`, then USDC or share approval to Permit2, then Permit2 to the router,
     then `execute`;
   - redeem: `previewRedeem`, then `vault.redeem`.
4. **Builder Code** suffix on every write (`VITE_BUILDER_CODE`), and a non-US attestation before any write.

**Verified before building (no key, nothing sent):**
- `scripts/bankr-smoke.ts` quotes against live Base: AI12 100 USDC buy → 30.66 shares, 1.44% cost; round trip
  −2.12%.
- `scripts/bankr-simulate.ts` runs the real buy, sell and redeem calls through `eth_call` with state overrides; all
  three pass, and a too-high minimum output reverts.

**Opening:** on 12 Nov there was no stock-only index on Bankr (AI12 is mixed; the other three are crypto). The first
Inphinity index will be a market-cap-weighted **MAG7**, prepared in a separate session.

## 6. Bringing the ENSv2 fund registry to Bankr indexes (brainstorm, 12 Nov 2026; proposal, not decided)

**Ramit:** how can we bring the ENSv2 piece into the Bankr-based app?

**What the hackathon had** (`Ramitphi/inphinity` `ens/DESIGN.md`):
- `inphinity.eth` on Sepolia with its own ENSv2 `UserRegistry` and one `PermissionedResolver`, deployed through ENS's
  `VerifiableFactory` from the `deploy/mainnet-v2-20261002` contract set.
- Each fund got `<label>.inphinity.eth`: an address under the Arc ENSIP-11 coin type (deliberately no coin type 60)
  and text records for weights, fee, creator and chain.
- **The anti-phishing role design:**
  - the creator owns the name token but holds only `ROLE_RENEW`;
  - so the creator cannot repoint the resolver, cannot create sub-names and cannot transfer the name;
  - only the operator writes records, and only from onchain data;
  - the names `www`, `app`, `official` and similar are reserved.
- Names were written over Chainlink CCIP from Arc, with a relayer as fallback. The profile page checked the records
  against the chain.

**What changed:**
- ENSv2 has been **live on Ethereum mainnet since 27 Oct 2026**, built from the same contract set we already used. The
  scripts (`register-parent`, `setup-registry`, `verify`, the relayer) mostly need new addresses.
- Indexes are now Bankr vaults on **Base**, created from the user's wallet through Bankr's factory. There is no
  Inphinity contract in the creation path, so naming can't happen in the same transaction (the hackathon factory did
  that). It becomes a step after creation.
- CCIP is no longer needed: there's no Arc. A relayer writes to L1 directly.

**Why names matter more now:** Bankr tickers are first-come and anyone can create an index, so look-alike indexes
("MAG7" vs "MAG7X") are easy to make. A verifiable registry (`mag7.inphinity.eth` → the real vault, with records
that match the chain and a name the creator can't repoint) is the defence. It also gives every index a shareable
name.

**Options:**

| | A. ENSv2 on Ethereum mainnet (recommended) | B. Basenames sub-names on Base | C. Wildcard CCIP-Read resolver (ENSIP-10) |
|---|---|---|---|
| Name | `mag7.inphinity.eth` | `mag7.inphinity.base.eth` | `mag7.inphinity.eth` (any index, automatically) |
| Reuses the hackathon work | Yes: same contracts, roles and scripts; new addresses | No (Basenames is an ENSv1 fork) | Partly (records format) |
| Anti-phishing roles (creator can't repoint) | Yes: ENSv2 Enhanced Access Control | No: a sub-name owner can set its own resolver | Not needed: no owner, the gateway answers |
| Name owned onchain by the creator | Yes (ERC-1155, `ROLE_RENEW` only) | Yes | No |
| Live data (NAV) in ENS | No (identity only; NAV stays in the app, as decided in hackathon §6a) | No | Yes, answered at query time |
| Cost | One-time: register `inphinity.eth` (USDC accepted by the ENSv2 registrar) and deploy two proxies. Then one L1 write per named index (the hackathon measured 4–7M gas on Sepolia; to re-measure on a mainnet fork and slim the record set) | Small (Base gas) | One-time resolver set-up, plus a hosted gateway with a signing key |
| Base-native story | Indirect (the address record is Base's coin type `0x80000000 \| 8453 = 2147492101`) | Strong | Indirect |

**Recommendation: A.** ENSv2 on mainnet, as Inphinity's verifiable registry of indexes created through Inphinity.
1. **Records per index:**
   - an address under **Base's coin type** pointing at the Bankr vault (no coin type 60);
   - texts `inphinity.weights` (Bankr target weights), `inphinity.fee`, `inphinity.creator`, `inphinity.chain` =
     `base:8453` and `url` = `inphinity.trade/index/<vault>`;
   - `avatar` from Bankr's index image;
   - all written from Bankr and onchain data only.
2. **Who gets a name:** only indexes created through Inphinity. The relayer checks the creation transaction onchain:
   it is a Bankr `IndexCreated` whose calldata ends with Inphinity's Builder Code suffix. Indexes made elsewhere can
   be added later by hand.
3. **Who writes:** a relayer key with only the registrar and resolver-setter roles (the hackathon fallback design),
   run as a scheduled job. The creator gets the name token with `ROLE_RENEW` only, as before.
4. **App:** the index page shows its `…inphinity.eth` name, and the ENS profile route `/<label>.inphinity.eth` comes
   back with its "verified against Base" panel (records vs the vault and Bankr data). Create shows the name the
   index will get.
5. **Order of work:**
   1. Port `ens/` into this repo with the mainnet ENSv2 addresses.
   2. Simulate everything on a mainnet fork and measure gas per name.
   3. Ramit signs the one-time mainnet set-up from his own keystore.
   4. Run the relayer.
   5. Ship the UI.
   This needs an Ethereum mainnet RPC host in the session network.

**Open questions for Ramit:**
- A, B or C?
- Is `inphinity.eth` free on mainnet, or already yours?
- What's the budget per named index once the gas is measured?
- Name only Inphinity-created indexes, or every stock index on Bankr?

## 7. Ship the web app for Base tokenized stocks: stock-only, live MAG7 weights (12 Nov 2026; decided)

**Ramit:** ENS later. First, make it for Base tokenized stocks via Bankr. Answers to two questions:
- **"Ship the web app"** (not a Bankr-bot skill for now).
- **"Stocks only"**: list only indexes whose whole basket is tokenized stocks.

**What changed:**
- **The list is stock-only** (`kind=stocks` from Bankr's API). A mixed index opened by direct link still works,
  with a note.
- **On 12 Nov the first stock-only indexes appeared on Bankr:** MAG7 (`0x4a2f…591f`, created 11 Nov 23:24 UTC by
  `0xf762…0abb`, cap-like weights, auto-monthly rebalance), SPACE ("Space & AI") and COMPUTE ("Compute Buildout").
  The MAG7 ticker is taken.
- **A "Mag 7, live market cap" preset on Create:**
  - weights = each stock's Chainlink feed price on Base × shares outstanding from its latest SEC filing (Oct 2026;
    NVIDIA Aug 2026);
  - integer bps with largest-remainder rounding and Bankr's 1% floor;
  - live on 12 Nov: AAPL 22.90, NVDA 17.40, MSFT 17.08, GOOGL 15.97, AMZN 12.75, META 7.10, TSLA 6.80;
  - the token price already includes the B20 multiplier, so splits and stock dividends (e.g. Meta's pending Class C
    dividend) don't break the cap maths;
  - `scripts/mag7-weights.ts` prints the same numbers from the command line.
- **Rebalancing for cap-weighted baskets defaults to Manual.** Bankr's Auto mode restores the *starting* targets,
  which works against a cap-weighted index as prices move. A creator keeps it cap-weighted by proposing fresh weights
  (48 h notice).

**Next:**
- A "Propose live cap weights" button on the index page for a manual-mode index's rebalancer
  (`plan/build-propose`).
- Deploy to Vercel with the Builder Code.
- A first real trade from Ramit's wallet.

## 8. Compliance pass for the live product: location block, disclosures, wording (17 Nov 2026; built, awaiting Ramit's review)

**Why:** an audit of the Stocks Maxxing rules (Ramit asked, 16 Nov) found that the only US control was a checkbox,
against the FAQ's *"projects that enable trading for US users are not eligible"*. It also found wording that could
imply endorsement or shareholder rights, against Rules §6: *"not misrepresent any relationship with, or endorsement by,
Sponsor, any Partner, any issuer… Submissions must not claim to give rights in an underlying public company"*.

**US and restricted locations: options weighed**

| Option | For | Against |
|---|---|---|
| Checkbox only (before) | No infrastructure | Weakest; a judge could read it as "enables trading for US users" |
| Block the whole site by IP | Strongest | Base's judges are likely US-based and couldn't open the live product |
| **Block writes by IP, keep pages readable** (chosen) | Judges can browse; no US trading; checkbox stays as layer 2 | VPNs get around it; needs Vercel middleware (checked only on a deploy) |
| Coinbase Verified Country attestation | Onchain proof | Coinbase says not for compliance use; adds friction |

Restricted: the US and territories, the UK, Cuba, Iran, North Korea, Syria (kept conservatively), and Crimea,
Sevastopol, Donetsk and Luhansk (`src/lib/geo.ts`). Ramit should review the list, ideally with counsel.

**Wording**

| Before | After | Why |
|---|---|---|
| Masthead: "Index tokens from any tokenized stock" | "Build your own index of tokenized stocks" | "Any" overclaims (Bankr allows about 12) |
| Page title: "Index funds… Testnet" | "Build your own index of tokenized stocks" | "Fund" suggests a collective investment scheme; not testnet |
| "real Coinbase tokenized stocks", "redeemed for the stocks themselves" | "Coinbase-issued tokenized stocks", "the tokenized stocks it holds" | Not shares |
| Footer: "Not affiliated with Coinbase, Bankr or the companies" | Adds Base and "or endorsed by", plus a Disclosures link | Base is the sponsor |
| Video: "Real stocks. Real prices." | "Tokenized stocks. Live prices." | No implied ownership |
| Video: "US today. Indian next." | "US stocks today. More markets as they come onchain." | Read as "available in the US"; Indian tokenized stocks don't exist on Base |
| Video: "Built on Base · Stocks Maxxing Season" | "Built on Base · An entry in Base's Stocks Maxxing Season" | States participation, not affiliation (Rules §11) |
| Creator descriptions shown as page copy | Labelled "From the index's creator, not Inphinity" | Third-party claims aren't ours |

Also: a `/disclosures` page (eligibility, what Inphinity is, what the tokens are and are not, risks, not an offer, no
affiliation, data), and an original ∞ favicon (no Base or Coinbase marks).

## 9. A news Feed that ends in an action, tagged by Bankr's LLM Gateway (17 Nov 2026; brainstorm, bare bones built)

**Prompt (Ramit):** about ten other projects build custom indexes; how do we stand out? Considered a research agent
for the Agentic Stock Finance brief ("turn a user's preferences into a researched stock portfolio … including a
constraint the agent refuses to break"). Then: an Inshorts-style feed. The user sets interests; each story on them
proposes investing in an existing index that fits, or creating one that doesn't exist yet. Asked whether Bankr's
inference makes this easier.

**Options weighed for the product:**

| Option | For | Against |
|---|---|---|
| A. Builder only (today) | Shipped, simple | Same as the other index builders |
| B. Research agent: brief → sourced proposal → approve | Matches the Agentic brief word for word | A blank prompt box; users must know what to ask |
| **C. News Feed with B's rules behind each card** | A reason to come back daily; every story ends in one action; the refusal is visible on real stories | Needs a news source and a server job; only 12 stocks on Base, so many stories end in "nothing to buy" |

**Chosen for the bare bones: C**, keeping B's pieces: a mandate (interests, never-hold list, cap per company,
amount per bet), Fact/Opinion labels, and plain-code weights and refusals.

**Rules that make it honest:**
- Order of actions: buy an existing index that fits (≥ 50% shared weight with the story's stocks, and it breaks
  none of the user's rules) → create one (weights by relevance, water-filled under the cap, 1% floor, 2–20 names) →
  refuse with the rule that blocks it and one-click fixes. An index that overlaps but breaks a rule is shown as
  "not offered" with the reason.
- A model tags; code decides. The model can explain a refusal, never override it.
- A story that names no stock on Base says "nothing to buy" instead of stretching to related names. Related names
  are shown only as a labelled assumption.

**Bankr LLM Gateway (`llm.bankr.bot`):** OpenAI- and Anthropic-compatible, many models, paid from LLM credits
topped up in USDC on Base, with a daily spend budget. Its **decision models** (`/v1/systemone`, e.g.
`gemini-decision-1` at $0.10 per 1M input tokens, output free) answer typed yes/no, choice and score questions with
probabilities, which fits tagging stories by theme and stock. It does **not** fetch news or search the web, and the
`bk_` key must stay server-side (an LLM-only key with a daily budget, never a `VITE_` variable). Using it alongside
Bankr indexes makes Inphinity a Bankr-stack entry. The Notion page Bankr shared for the campaign could not be read
from the session (host not allowed), so partner prize terms or credits are unknown.

**Built (bare bones):** `src/lib/mandate.ts`, `src/lib/news.ts`, the `/feed` page with sample stories marked as not
real news, Create and Trade pre-fill from the Feed, `scripts/mandate-check.ts`, `scripts/news-tag.ts` (dry run until
a key exists).

**Open for Ramit:**
- Track: switch to Agentic Stock Finance (recommended: the Feed plus refusals matches its brief), or keep
  Programmable Stock Markets with the Feed as a feature. A project can win only one track.
- News sources: SEC 8-K filings and company newsroom RSS (free, primary) first; a paid company-news API optional.
  Store summaries and links only.
- A server job (Vercel cron + a small store) to fetch, tag and serve real stories.
- Create the LLM-only Bankr key and top up a few dollars of credits.

**Revised 17 Nov (§11): the AI now picks the move** among options that keep the rules; code still enforces them.

**Decided (Ramit, 17 Nov): the key lives only in Vercel's environment** (`BANKR_LLM_KEY`, server-only). The code
reads it from `process.env` in `api/feed.ts`; it is not given to the agent session. Trade-off accepted: the real
gateway is first exercised on the Vercel deploy, not in the session.

## 10. Make the Feed real: free primary sources, a 15-minute ingest job, Blob storage, eval metrics (17 Nov 2026; built, awaiting Ramit's env vars)

**Prompt (Ramit):** replace the five sample stories with real ones from free sources (SEC filings first, company
newsrooms where they exist), deduped, tagged by the decision model and summarised, served from storage instead of
calling the model per request, and instrumented so an eval plan can measure freshness, latency and cost.

**Sources (free only):**

| Option | For | Against |
|---|---|---|
| **SEC EDGAR submissions JSON** (`data.sec.gov/submissions/CIK….json`), one request per company | Primary, free, covers every material event (8-K items), every company in the universe has a CIK (SpaceX too: CIK 1181412) | Filings arrive minutes to hours after a press release; legal language |
| EDGAR "latest filings" Atom feed (one request for all filers) | One request per run | Only the last ~100 filings across all of EDGAR; busy hours could push ours out |
| **Company newsroom RSS/Atom** | Often first; plain language | Only 5 of 12 have a working public feed; mostly product posts, not results |
| Paid news API | Breadth, wire stories | Cost; licensing; not "free" |

**Chosen:** EDGAR submissions JSON for 8-K, 10-Q and 10-K (≈26 KB gzipped each, 12 per run) plus the newsrooms
whose feeds were fetched from the session and returned current items on 17 Nov: NVIDIA (`nvidianews.nvidia.com/releases.xml`),
Microsoft (`news.microsoft.com/source/feed/`; the older `/feed/` stopped in 2025), Apple (Atom), Meta (`about.fb.com/feed/`)
and Google (`blog.google/rss/`). Amazon's guessed URL returned 404 and Micron/Palantir's IR sites refused (403), so
those, Tesla, Strategy, Sandisk and SpaceX rely on their 8-Ks. The universe is loaded live from Bankr
(`/indexes/components?kind=stocks`, eligible stocks), with `UNIVERSE` as fallback; tickers map to CIKs through SEC's
`company_tickers.json` (cached a week in state), with a checked table as fallback.

**SEC fair access:** `User-Agent: Inphinity feed (<SEC_CONTACT>)` from an env var (never hardcoded), at most
8 requests/second (limit 10), CIK map cached, and an 8-K is read at most 3 requests deep (primary document, index,
EX-99.1). 8-Ks with only Item 9.01 (exhibits) are skipped. 10-Q/10-K cards are written from metadata alone: their
numbers are already in the 8-K (Item 2.02), and reading a 10-K would cost tokens for little.

**Pipeline (`src/lib/ingest.ts`, run by `api/cron/ingest.ts` every 15 min):**
1. Fetch everything published in the last 72 h; skip ids already seen (`sec:<accession>`, `rss:<canonical URL>`), so the
   overlap between runs is free and a missed run is caught up.
2. Exact dedupe (same id twice in one batch), then up to 20 new items, newest first, processed oldest first so an
   original beats its re-post.
3. Newsroom titles are checked for near-duplicates **before** any model call (Jaccard ≥ 0.6 on content words, same
   company, within 72 h). SEC titles are generic until summarised, so they are checked on the written headline.
4. Tag with `gemini-decision-1` (one call, every theme and every live stock), on the title and the first 2,000
   characters of the source. **If no theme reaches 0.6, the story is dropped as irrelevant** (no mandate could act on
   it) and nothing more is spent.
5. Summarise with `claude-haiku-5.5` on `/v1/messages` (cheap, Anthropic-compatible; the source is fenced as data, not
   instructions). Plain code then checks the output: every Fact must carry a quote found word for word in the
   source (else dropped; a card with none is rejected), the summary is cut to 60 words, opinions that read as advice
   ("you should", "will rise", "price target") are dropped. The source text is never stored, only summaries, quotes
   of at most 40 words and links.
6. Store the story; failures are retried on the next two runs, then given up.

**Storage:**

| Option | For | Against |
|---|---|---|
| **Vercel Blob, three JSON documents** | One click to connect; no schema; reads are one request; fits a 300-story window | Whole-document rewrites; no transactions (two overlapping runs could double-process; maxDuration 300 s < 15 min makes that unlikely) |
| Vercel KV / Upstash Redis | Atomic updates | Another integration; more than needed for ~100 writes a day |
| Postgres (Neon) | Queries for evals | Schema and migrations for a hackathon feed |

**Chosen: Blob**, `feed/stories.json` (last 7 days, at most 300), `feed/state.json` (seen ids for 14 days, retry
counts, CIK map) and `feed/metrics.json` (last 3,000 items and 1,000 runs). Vercel connected the store
(`inphinity-prod-blob`, private, iad1) with `BLOB_STORE_ID` and OIDC rather than a `BLOB_READ_WRITE_TOKEN`, so the
code accepts either: the store id plus the request's `x-vercel-oidc-token` (no long-lived secret), or the token. Access defaults to **private**
(`BLOB_ACCESS=public` only if the store was created public), so state and metrics are not world-readable.
`/api/feed` serves the stored window (CDN 5 min) and falls back to the samples with a `note`; it no longer calls a model.

**Instrumentation (for the eval plan):** per item: source and kind, form, published and ingested time, freshness,
each call's model, endpoint, latency (rate-limit waits excluded), tokens in/out and estimated cost, the decision
model's probabilities, the outcome (stored / duplicate / irrelevant / rejected / failed) and the proposal kind under
`DEFAULT_MANDATE` with the live indexes (an eval label only; each user's card still comes from `propose()`). Per run:
counts, dedupe, cost, errors. **Cost is estimated from list prices** in `GET /v1/models`, since the gateway returns
no per-call cost; discounts are not reflected and `GET /v1/usage` stays the billed truth. `/api/metrics?days=7`
(CRON_SECRET) returns freshness p50/p95 (all, SEC, newsroom), latency p50/p95 per endpoint, tokens, cost per stored
story and per day, counts by outcome and proposal kind, and the dedupe rate.

**Card logic:** the Create card pre-fills the first buy as the bet, or, when the bet is below Bankr's first-buy
minimum for a new index (`seedFloorUsd.stocks`, $100), the minimum plus 5% ($105, Create's own default) and says
why. The never-hold chips use the live stock list.

**Thresholds chosen (to revisit with the metrics):** relevance 0.6 (same as THEME_THRESHOLD), near-duplicate 0.6
within 72 h, 20 items per run, 1 gateway call per second (limit 60/min), 7-day window.

**Finding after the first live run (17 Nov, ~06:57 IST): Strategy tagged on everything.** All 9 stored stories
(Meta's messaging app, Google Maps, NVIDIA benchmarks) had MSTRc at 0.74–0.97: the question named the company only
as "Strategy" (Bankr's name, cleaned), which the decision model read as the ordinary word. Options: (a) drop MSTRc from
tagging (loses the bitcoin theme's only stock); (b) raise STOCK_THRESHOLD (hurts every stock); (c) **name every
company with its ticker and spell out ambiguous ones** ("Strategy Inc. (ticker MSTR, formerly MicroStrategy …), not
the word 'strategy'") and ask for yes only when the story names the company or its products. Chosen: (c), as tag
version 2 (`TAG_VERSION`); the ingest job re-tags stored stories from older versions (up to 15 per run, on headline
and summary). To check in the metrics: MSTRc's rate of ≥ 0.5 across stories should fall to near zero outside bitcoin
news.

**Not done:** the stretch release cadence (digest Mon/Wed/Fri, "major" score question, 7-day no-repeat, one card per
theme per batch). It needs per-user state the app doesn't have yet; the metrics above are the input for choosing it.

## 11. The AI picks the move, within the user's rules (17 Nov 2026; decided by Ramit, built)

**Prompt (Ramit):** "The recommendation should also come from a model, based on user settings and preferences and the
information available." This revises §9's "a model tags; code decides".

**Options weighed (asked in the session):**

| Option | For | Against |
|---|---|---|
| **A. Model chooses, rules guard** | Personal choice among real options; hard rules (never-hold list, cap, Bankr limits) still enforced by code; keeps the "agent refuses to break a constraint" story | Two layers to explain |
| B. Model decides everything | Most flexible | Could break the cap or hold an excluded stock; a refusal story becomes "the model usually behaves" |
| C. Model only explains | Cheapest | The choice stays rule-based, which is what Ramit wanted to change |

| When it runs | For | Against |
|---|---|---|
| **On open, decision model, cached per rule set** | Personal; ~$0.0002 per story; CDN shares answers between people with the same rules | 1–2 s on a cold cache |
| On open, chat model each time | Richer reasons | ~10–25× the cost, 3–6 s |
| In the 15-min job, default rules only | Instant, cheapest | Not personal |

**Chosen (Ramit): A, on open, cached per rule set.** How it works (`src/lib/recommend.ts`, `api/recommend.ts`):
1. Code lists the options that keep the rules: every compliant existing index that holds at least one of the story's
   companies (up to 4, best overlap first: so a one-company story can now be offered an index that holds it), a new
   basket when two or more companies fit, and "skip". Off-interest and no-stock stories never reach the model.
2. `gemini-decision-1` gets the story, the companies with their relevance, the person's interests, never-hold list,
   cap and usual bet, and each option in plain words; it returns a `choice` with probabilities and, when a new basket is
   possible, a yes/no per company ("should it be in it?").
3. Code applies the pick: the option must be one it listed (else the rules' proposal stands); new-basket weights are
   relevance × the model's per-company score, re-run through `allocate()` so the cap, the 1% floor and 2–20 names hold
   (else the rules' basket); excluded stocks can't appear because they were never options.
4. The card says it's an AI pick, how sure the AI was (in words), and the runner-up.

**Cost guard:** the CDN caches `/api/recommend?m=<rule set>&v=<stories version>` for 15 min; a daily cap
(`RECOMMEND_DAILY_USD`, default $1, tracked in Blob per UTC day) stops calls after it's spent and the cards fall back to
the rules; Bankr's own per-key daily budget is the outer limit. Bankr allows 60 requests/minute per key: a burst of
distinct rule sets can hit it; failed picks fall back to the rules for that story. **Hardened on 23 Nov: see §17.**

**Still decided by code:** which stories you see (your interests), which stocks a story concerns (tagger ≥ 0.5),
never-hold, the cap, Bankr's limits, the $100 first-buy minimum. The eval label in `/api/metrics` (proposal kind under
the default rules) stays rules-based; AI-pick metrics are a follow-up.

## 12. Security headers and an enforced Content-Security-Policy (23 Nov 2026; built, awaiting Ramit's review)

**Finding (review M-1, checked live 23 Nov):** base.inphinity.trade sent only `strict-transport-security`. With no
`frame-ancestors`/`X-Frame-Options`, any site could frame the app and trick a click on Buy or Confirm (clickjacking).
With no CSP, any injected script could load more code or send data anywhere, including rewritten transaction data.

**Built (`vercel.json` `headers`, source `/(.*)`, so pages and `/api/*` alike):**

| Header | Value |
|---|---|
| `X-Frame-Options` | `DENY` (older browsers; `frame-ancestors` below is the modern control) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` |
| `Content-Security-Policy` | see below |

CSP directives and why each host is there:

- `default-src 'self'`; `object-src 'none'`; `base-uri 'none'`; `form-action 'none'`; `frame-ancestors 'none'`;
  `frame-src` only WalletConnect's verify hosts (below); `worker-src 'self'`; `manifest-src 'self'`; `upgrade-insecure-requests`.
- `script-src 'self'`: no `unsafe-inline`, no `unsafe-eval`. The built bundle has no `eval`/`new Function`, and
  `index.html` has only an external module script. Playwright showed zero `script-src` violations.
- `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`: ConnectKit (styled-components) injects `<style>`
  tags and React sets `style=` attributes; the Google Fonts stylesheet comes from `index.html`. Inline styles cannot
  run code, so this is a small concession.
- `font-src https://fonts.gstatic.com` (Doto, VT323).
- `img-src 'self' data: blob:`: the app shows no remote images (wallet and stock icons are inline SVG or data URIs).
  Not `https:`, so an injected `<img>` cannot carry data to an arbitrary host.
- `connect-src`, from the code and the built bundle (`grep` of `dist/assets/*.js`, then the requests Playwright saw):
  - `'self'`: `/api/feed`, `/api/recommend`, and (since §18) `/api/rpc`, the read-only RPC proxy the browser uses.
  - `https://api.bankr.bot`: indexes, quotes, quote-create (`src/lib/bankr.ts`).
  - `https://mainnet.base.org`: viem's default Base RPC, used because `VITE_RPC_URL` is unset in production (the
    production bundle hash matched a local build with no env on 23 Nov). **Update (23 Nov release):** §18 removed
    `VITE_RPC_URL`; the browser reads through `/api/rpc` (`'self'`) and falls back to this host, so it stays.
  - `https://ethereum.reth.rs`: ConnectKit 1.9.2 looks up the connected address's ENS name on Ethereum mainnet
    through its own fallback config, which uses viem's default mainnet RPC (this host in viem 2.57.5). Without it
    the header button still works but every page logs blocked requests. It already happens in production today;
    see follow-ups for dropping it.
  - Not listed, because nothing in the app calls them: Family, Infura, Alchemy, `api.web3modal.org` and
    `secure.walletconnect.org` (Reown AppKit's modal, unused: ConnectKit draws its own QR, `showQrModal: false`).

**Wallet connectors (added 23 Nov, ahead of the parallel wallet PR).** The parent session said a parallel PR adds
wagmi's `coinbaseWallet` and an optional `walletConnect` to `src/config.ts`. Options were (a) list their hosts now,
enforced, or (b) ship Report-Only until that PR merges. **Chosen: (a).** The hosts come from the SDKs in
`node_modules` (`@coinbase/wallet-sdk` 4.3.6, `@walletconnect/*` 2.21.1), checked with a throwaway local build that
had both connectors (not committed). Clicking Coinbase Wallet and Other Wallets under this CSP gave **zero
violations**. With the first list, the only violations were the WalletConnect relay and the Coinbase inline script.

| Host | Directive | Used by |
|---|---|---|
| `https://rpc.wallet.coinbase.com` | connect-src | Coinbase Smart Wallet RPC (`CB_WALLET_RPC_URL`, SCW signer) |
| `https://www.walletlink.org`, `wss://www.walletlink.org` | connect-src | Coinbase Wallet app link (WalletLink signer) |
| `wss://relay.walletconnect.org`, `wss://relay.walletconnect.com` | connect-src | WalletConnect relay (opened on page load once the connector exists; `.com` is the fallback) |
| `https://rpc.walletconnect.org` | connect-src | WalletConnect universal provider RPC |
| `https://pulse.walletconnect.org` | connect-src | WalletConnect events |
| `https://verify.walletconnect.org`, `https://verify.walletconnect.com` | connect-src, frame-src | WalletConnect Verify (fetch, plus a hidden iframe) |

- `keys.coinbase.com` needs nothing: the Smart Wallet opens it as a **popup** (`window.open`), which the page CSP
  does not govern, and talks to it with `postMessage`.
- **The wallet PR must pass `preference: { options: 'all', telemetry: false }` to `coinbaseWallet`.** Otherwise the
  SDK injects an inline `<script>` (its analytics) that `script-src 'self'` blocks. The connector still works, but
  every page logs a CSP error. Allowing it would need `'unsafe-inline'` or a hash that changes with every SDK version,
  and would send analytics to `cca-lite.coinbase.com`.
- **Checked against the wallet PR's real build (PR #22 at `034a323`, 23 Nov), which the parent session asked for.**
  That PR uses `telemetry: false`. Its bundle, built with a dummy WalletConnect project ID and served with this
  PR's headers, gave **0 violations** in three runs: Coinbase Wallet (popup opened, `window.opener` reachable), Other
  Wallets (ConnectKit QR shown, relay socket opened), and a connected mock wallet (22 ENS lookups to
  `ethereum.reth.rs`, none blocked). The other session had flagged four more hosts, none of which needs adding:
  - `keys.coinbase.com`: appears only as the popup URL and as a WebAuthn `origin` string; it is never fetched.
  - `api.wallet.coinbase.com`: a `window.open` link (ConnectKit's "get the extension" button), a navigation.
  - `rpc.walletconnect.com`: not in the bundle.
  - `api.web3modal.org`: a constant in Reown AppKit's chunk, never requested (`showQrModal: false`).

  Add any of them only if a real browser shows a violation.
- **No `Cross-Origin-Opener-Policy`.** Smart Wallet's popup talks back through `window.opener`, which
  `same-origin` would cut. If COOP is ever added it must be `same-origin-allow-popups`; `csp.test.ts` checks this.
- **ENS on Ethereum mainnet stays allowed for now** because production does it today and removing it is a code
  change, not a header change. Recommendation (follow-up 1 below): drop it, since it sends every connected address to
  a third-party RPC for a name Base users rarely have, and then remove `ethereum.reth.rs`.
- Not tested past the first connection: the relay itself (the session's network blocks it, and the project ID was a
  dummy) and a real wallet signing. Confirm in a browser once the wallet PR merges.

**Enforce or Report-Only? Options weighed:**

| Option | For | Against |
|---|---|---|
| **A. Enforce now** | Closes clickjacking and script injection today | A missed host breaks a feature in production |
| B. `Report-Only` first | Zero breakage risk | Protects nothing; there is no report endpoint to read results from |
| C. Enforce frame/headers, Report-Only CSP | Clickjacking fixed now | Script injection stays open |

**Chosen: A, enforce.** The rule we set was "enforce only if Playwright shows zero CSP violations on every page and
flow". With the policy above, serving `dist/` locally with these exact headers, it did: `/`, `/feed`, MAG7's index
page (quote, then Buy up to the wallet rejecting the USDC approval), `/create` through the Mag 7 preset to review
(live quote-create call), `/portfolio`, `/stocks`, `/disclosures`, at 1280 and 390 px, with a mock injected wallet.
Coinbase Wallet and WalletConnect were also checked (above).
`src/lib/csp.test.ts` fails if a dependency upgrade moves the Bankr API, the Base RPC or the ENS RPC host, so a
missed host shows up in `bun test src/lib` rather than in production.

**Follow-ups:** (1) drop the ENS lookup (it sends every connected address to a third-party Ethereum RPC for a name
Base users rarely have), then remove `ethereum.reth.rs`; (2) once the RPC is a paid provider, swap `mainnet.base.org`
for its origin; (3) consider a `report-to` endpoint if we want violation reports from real browsers.
## 13. Index pages only trade stock-only indexes; Redeem never depends on Bankr's API (23 Nov 2026; built from the 23 Nov review, awaiting Ramit's review)

**Why.** Review findings M-3 and M-4. `/index/<any 0x address>` rendered Inphinity's full TradeBox for any Bankr index
(crypto and mixed ones only got a note), traded the API's `d.address` without checking it matched the route, and
`?buy=` pre-filled an amount: a link like `base.inphinity.trade/index/<lookalike>?buy=500` got Inphinity's trusted UI.
And when `api.bankr.bot` failed, holders could not redeem through Inphinity and Portfolio said "No index tokens yet"
even though redeem is fully onchain.

| Non-stock Bankr index on `/index/…` | For | Against |
|---|---|---|
| Full trading with a note (before) | Most flexible | Inphinity's UI vouches for indexes it doesn't list; phishing links work |
| Not-found | Simplest, strictest | Someone who holds it (bought here earlier) loses the exit |
| **Read-only page with Redeem only** | No buy/sell or prefill; holders can still exit for the basket | One more page state |

| When the API fails | For | Against |
|---|---|---|
| Error message (before) | Simple | No exit through Inphinity during an outage |
| **Onchain Redeem view** | Redeem is fully onchain (`IndexLens.previewRedeem` → `IndexVault.redeem`); guarded by `hook.poolsOf`, which reverts for anything that isn't a Bankr vault | No prices or basket weights shown |

**Chosen: read-only with Redeem for non-stock indexes; onchain Redeem when the API fails.** Rules:
- Trading needs `kind === 'stocks'`, every component `isStock`, and the API address equal to the route (`isStockOnly`).
  An API address mismatch drops to the onchain view.
- The onchain view first proves the address is a Bankr vault: `IndexHook.poolsOf(address)` must return a pool on
  Bankr's hook that pairs the vault with USDC (`isBankrPool`); a revert means "Not an index".
- Portfolio, when the API fails, reads balances for a built-in list of stock indexes plus the last API list cached in
  localStorage, and links holdings to the onchain Redeem.
- `IndexLens.navUsdE18` with `complete = false` is "updating", not $0, and stays out of totals.
- API fields that reach the page are normalised in `getIndex` (`buysBlocked`/`sellsBlocked` objects → text), and a
  React error boundary wraps the routed page so one bad field can't blank the app.
- Kept: the eligibility check still gates Redeem, as it already did in the TradeBox (open question for Ramit below).

**Open:** should Redeem skip the eligibility check, since it is an exit rather than a purchase? Unchanged for now.
## 14. One click, one wallet prompt: lock the whole transaction flow (23 Nov 2026; asked by Ramit, built)

**Problem (review finding M-2, verified live):** three fast clicks on "Redeem for the basket" opened three wallet
prompts. The button only disabled once a transaction was being sent; before that the app awaited reads
(`previewRedeem`, ERC-20 and Permit2 allowances, a fresh quote, Bankr's build-create), and between steps
(approve → Permit2 → swap; Create's transactions) it re-enabled for a moment.

**Ramit's ask:** "One click, and then a fading timer line which disables the button until the transaction is confirmed
or rejected."

| Option | For | Against |
|---|---|---|
| Disable via React state only | Simple | State updates are async: two clicks in one tick both get through |
| **Synchronous lock owned by `useTx`, held for the whole flow** | Second click returns at once; one place for every caller; step count and texts come for free | Callers wrap their action in `tx.flow()` |
| Debounce the click handler | One line | Time-based guess; does not cover a 30-second wallet wait |

**Chosen: the lock.** `createTxLock()` (`src/lib/txlock.ts`, pure and unit-tested) is held in `useTx`; `flow()` takes it
before the first await and releases it when the flow ends (after a ~1.4 s success flash). `send`/`sendRaw` called
outside a flow take the lock themselves, so a new caller (e.g. a Redeem fallback box) is safe by default. `<TxButton>`
(`src/components/ui.tsx`) renders the step text, a 3 px line in the text colour (so it contrasts on black, red and
green), reduced-motion pulse, `aria-busy`, `aria-disabled` and a polite live region. The buy/sell/redeem tabs and
Create's Back button are disabled while locked.

## 15. Honest states when prices are stale, the API is down or a pick is weak (23 Nov 2026; built, awaiting Ramit's review)

**What happened (23 Nov, before the US open):** Bankr reported `navStale: true` everywhere; every quote reverted with an
error missing from Bankr's published ABIs (`0x3b36a5b9` = `PriceStale(address)`); `IndexLens.navUsdE18` returned
`complete=false` with zeros; Bankr's API changed `status.buysBlocked` from text to an object and two index pages went
white. The Feed's newest story was 3 days old, 25 of 35 came from one source, and close calls had a solid Buy button.

**Block reasons from the API**

| Option | For | Against |
|---|---|---|
| **Normalise in `bankrApi.getIndex`, accept both shapes, plus an error boundary** | One place; pages only ever see text; the boundary stops the next surprise from blanking the app | Object details beyond component/state are summarised |
| Render the object in the page | Shows everything | Every page that touches status must know the shape |
| Boundary only | Smallest change | Users still see an error instead of the reason |

**Chosen: normalise + boundary.** "SNDK multiplier changed"; unknown shapes become a generic sentence, never an object.

**Stale prices in the trade box:** explain, don't block on the flag alone. `navStale` or a `PriceStale` revert shows
"{stock}'s price hasn't updated yet (the US market is closed). Buying and selling resume when prices refresh; you can
redeem for the basket now" with a "Redeem instead" link. The button is still enabled if a quote succeeds, because the flag
can lag. The minimum buy falls back to the estimate (labelled) when quotes fail. The header's "indexes trade 24/7" was not
true: it now reads from the market clock and Bankr's `tradingPaused` per index ("US market closed · trading resumes when
prices refresh · redeem anytime" when every index is paused).

**Portfolio value when the onchain NAV is incomplete**

| Option | For | Against |
|---|---|---|
| **Lens if complete → API NAV ("last known") → this browser's last good NAV → "updating"** | Never $0 for a holding; says when a figure is an estimate | API NAV may be minutes old |
| Hide the value | Simple | A user can't see what they hold is worth anything |
| Price the basket ourselves from component balances | Independent of Bankr | Duplicates Bankr's pricing, including the stale price we're avoiding |

**Chosen: the fallback chain.** The total says how many values are last known and how many are not counted. When
Bankr's index list fails, balances are read onchain for a known list in code (`KNOWN_STOCK_INDEXES`) plus the last list
this browser loaded (localStorage, guarded), with "Couldn't load indexes from Bankr; showing known ones"; the page never
claims an empty wallet when the list didn't load.

**Wallets and funding:** `coinbaseWallet({ preference: 'all' })` (Smart Wallet works in any phone browser) next to
`injected()`, with the SDK's telemetry off (it injects an inline script that the enforced CSP in #19 blocks, and calls
`cca-lite.coinbase.com` on every load); `walletConnect` only when `VITE_WALLETCONNECT_PROJECT_ID` is set (public id). The Coinbase SDK is loaded
in its own chunks. Low USDC and low ETH are messages with neutral links to Base's docs (getting funds, bridges), not
endorsements. The ETH check **warns, never blocks**: a smart account may have fees sponsored and we can't tell from the
app; the threshold is gas price × a generous gas limit for the step × 1.5 plus an L1-fee allowance (0.00005 ETH when the
gas price is unknown).

**Feed**

| Question | Chosen | Why |
|---|---|---|
| Staleness | "Updated N days ago" from `updatedAt`, an alert over 24 h; `updatedAt` in every `/api/feed` response (null when unknown) | The user can't tell old news from new otherwise |
| Source mix | Newest first, but ≤ 40 % of the first 10 cards from one source or company, no source twice in a row while others remain (`diversify`, ordering only). When too few other sources exist (23 Nov: 16 of 18 cards in the default interests were Google), the extra cards wait behind "N more stories from …" (`capDominant`); nothing is dropped | Ingest is unchanged; one prolific newsroom no longer fills the screen. Cost: on a one-source day the first screen is short (5 cards on 23 Nov). The real fix is more sources in ingest |
| Scores | Theme only, no decimals | "0.74" reads as precision the tagger doesn't have |
| Weak picks | Lead with "Worth knowing" and a small secondary link ("If you still want exposure: COMPUTE") when the AI's confidence is < 0.55 or the index holds < 25 % in the story's companies | A solid green "BUY $50" on a close call reads as advice |
| Repeats | An index gets a solid Buy at most once per 4 consecutive cards; repeats say why they repeat | COMPUTE was the suggestion on most cards |

The stale ingest itself (cron, `SEC_CONTACT`, LLM credits) is an operations check for Ramit, listed in BUILD_LOG open
items; ingest code is untouched here.
## 16. First visit to first trade: funding guidance, wallet steps, success screen (23 Nov 2026; built, awaiting Ramit's review)

**Why:** a user-flow review of production on 23 Nov found that a new user was never told they need a wallet on Base,
USDC to buy and a little ETH for gas; that 0 USDC only turned the amount field red; that nothing checked ETH before the
wallet opened; that a first buy ran up to three wallet prompts (approve USDC → Permit2 allowance for the Uniswap router
→ buy) with nothing on screen saying which was which; and that success was a toast only. Traction is half of the Stocks
Maxxing judging (submission 5 Dec), and first visit → first trade is the bottleneck.

**What was built** (`src/lib/funding.ts`, `src/lib/tx.tsx`, `src/components/Flow.tsx`, `Trade.tsx`, `Create.tsx`):
1. **"Before your first trade" panel** on the trade box and Create, shown only when the connected wallet lacks USDC
   (for a buy or a first buy) or ETH for fees. It names what's missing in plain words, then three ways to fix it:
   Coinbase Onramp (or Coinbase's general how-to-buy page without `VITE_ONRAMP_APP_ID`), Base's own list of bridges,
   and "send from an exchange on the Base network" with a copy-address button. A one-line note says these are third-party
   services Inphinity isn't affiliated with.
2. **Amount field in words:** "Not enough USDC: you have 12.40" replaces the bare red border; the minimum buy shows before
   anything is typed (the probed floor, or "about $X" from `estimateMinBuy` while the probe runs).
3. **Stepper:** the trade's steps are worked out up front (allowances read first, so satisfied steps are skipped), shown
   with status (Next → Confirm in your wallet → Confirming onchain → Done, with a Basescan link) and one plain sentence on
   why each is needed. A rejection or failure stops at that step, shows its error, and "Retry" re-runs only that step.
   Create shows Bankr's build-create transactions the same way (approve USDC, create).
4. **Double submission:** `useFlow().guard` takes a lock on the first click, before any await (allowance reads,
   build-create), so a double click starts one flow. Previously the button stayed enabled during those awaits.
5. **Success screen** after buy, sell, redeem and create: amount received (from the receipt's Transfer logs), the
   position at NAV, Basescan, "View in Portfolio", and Share on X / Farcaster. Redeem says "You now hold N tokenized
   stocks" and where to see them.
6. **EIP-5792 batching:** when `wallet_getCapabilities` reports `atomic: supported` on Base (Coinbase Smart Wallet),
   approve + Permit2 + buy (or approve + create) go as one `wallet_sendCalls` batch, one prompt; otherwise the stepper.

**Options weighed:**

| Question | Options | Chosen |
|---|---|---|
| What counts as "can batch" | `atomic.status` "supported" only · also "ready" | **"supported" only.** "ready" means an EOA that would first upgrade to a smart account (EIP-7702) in a wallet prompt of its own: a bigger ask than a first trade |
| Builder Code in a batch | Append to each call's calldata · the `dataSuffix` capability | **Capability** (`optional: true`), per Base's Builder Codes docs: in a smart account the suffix must end the UserOperation's calldata, which only the wallet can do |
| ETH check | Block on 0 ETH only · estimate | **Estimate:** gas price × rough gas for the trade (grows with basket size and approvals) × 2, at least 0.000001 ETH. Deliberately generous, so it only stops wallets that would surely fail |
| `?ref=` in share links | Wallet address · nothing · random per-browser tag | **`?ref=<x|farcaster>-<random 6 chars>`**, stored in localStorage. Counts shares by channel and by sharer without tying a public post to a wallet |
| Share text | Include amount/price · plain action | **Plain action** ("I just bought SPACE, an index of 4 tokenized stocks on Base, on Inphinity.") plus "Not available in the US or the UK." No prices, returns or endorsements |
| "Base's official bridge" | bridge.base.org · Base docs' bridge page | **Base docs' "Bridge to Base" page** (docs.base.org/base-chain/network-information/ecosystem-bridges): Base doesn't run its own bridge UI; the page lists Coinbase withdrawals, Superbridge/Brid.gg for the standard bridge, and CCTP |

**Open questions for Ramit:**
- Coinbase Onramp: Coinbase has moved Onramp to session tokens (a server call with a CDP secret API key) for new apps.
  If the app-id-only URL is refused, the follow-up is a small `api/onramp-session.ts` with a server-only CDP key. The
  panel works without it (general how-to-buy page).
- The smart-wallet PR (`claude/smart-wallet-walletconnect`) hadn't landed on 23 Nov (no such branch on origin), so
  batching sits behind the capability check and works with any EIP-5792 wallet the injected connector finds.
## 17. Make `/api/recommend` hard to abuse (23 Nov 2026; built, awaiting Ramit's Vercel/Bankr steps)

**Finding (23 Nov review, verified live):** anyone could make the AI picks spend Ramit's money and starve the Feed.
1. `v` was free text that only busted the CDN cache: `?m=<valid>&v=<random>` was `x-vercel-cache: MISS` every time,
   and each miss ran up to 40 decision-model calls.
2. `m` accepted any cap 100–10000, any amount 0–1e6 and any number of tickers, so endless distinct cache keys.
3. The daily cap read the spend once and wrote `spend + cost` once at the end: N parallel requests all saw the same
   spend and overwrote each other (undercounting up to N×).
4. A call whose price was unknown (pricing fetch failed, model not listed) counted $0.
5. Picks and ingest shared `BANKR_LLM_KEY` and its 60 requests/minute; a burst of picks made ingest calls fail with 429,
   and an item failing 3 runs was marked seen and dropped forever: an attacker could make the Feed lose stories.

**Options weighed for the spend counter:**

| Option | For | Against |
|---|---|---|
| **A. Blob only: reserve before calling, settle after, plus a lock-based global throttle and a per-request cap** | No new integration; with the throttle at most one uncached run per 15 s goes, so concurrent overshoot is bounded by one batch | Blob has no compare-and-set: two runs that claim the lock within the same ~300 ms window can both go (rare; each is capped at 12 calls) |
| B. Upstash Redis / Vercel KV `INCRBYFLOAT` | A real atomic counter and an atomic `SET NX PX` lock | A new paid integration and secret Ramit hasn't approved |
| C. Rely on Bankr's per-key daily budget only | Nothing to build | The budget is shared with whatever else uses the key; no protection for ingest |

**Built: A**, with C as the outer limit (a dedicated key with its own Bankr budget). **B is the upgrade path** if logs
ever show two runs in one throttle window: swap the lock and spend documents for `SET recommend:lock <id> NX PX 15000`
and `INCRBYFLOAT recommend:spend:<day>`; the code's shape (reserve → call → settle) stays the same. Ramit decides.

**What changed:**
- **`v` is bound to the stored stories.** The route reads the stories doc anyway (cached 30 s per instance, re-read at
  most every 5 s on a mismatch) and answers only when `v` equals its `updatedAt`. Otherwise: no model call, an empty
  set with a note and `version`, cached 60 s. The Feed asks once more with that version (its own `/api/feed` copy can
  be a few minutes behind).
- **`m` is canonical and small** (`canonicalMandate`, `mandateKey`, `parseMandateKey` in `src/lib/recommend.ts`):
  interests de-duplicated and sorted; never-hold limited to the 12 known Bankr stock symbols (`UNIVERSE`), sorted and
  de-duplicated; the cap snapped to 5% steps in 10–50% (the rule editor offers 20–50%); the bet rounded down to
  $10/25/50/100/250/500/1000/5000 (so a bet under Bankr's $100 seed stays under it). The server accepts a key only when
  re-encoding its canonical form gives the same string (400 otherwise, cached an hour). Snapping changes only what the
  model is told: the browser applies the person's exact rules to every card (applyPick re-checks every option). A
  never-hold stock outside UNIVERSE (a newly listed one) is not sent; if the model picks an option holding it, the
  browser falls back to the rules for that card.
- **Spend is reserved before calling** (`src/lib/recommend-server.ts`): the batch's worst case (4k input + 500 output
  tokens per call at the higher of the list price and a fallback of $1/$5 per million) is written first, then settled
  to the counted cost on a fresh read. A call with unknown price counts at the fallback price; a reply without usage, or
  a timeout, counts the worst case. Never 0.
- **Global throttle and per-request cap:** at most 12 model calls per request (`MAX_ASK`; the rest follow the rules)
  and one uncached run per 15 s across instances (`MIN_INTERVAL_MS`; 12 per 15 s = 48/min, under Bankr's 60), claimed
  through `feed/recommend-lock.json` (write, wait 300 ms, read back; last writer wins). A busy answer carries
  `retryAfterMs` and is cached 5 s; the Feed waits and asks again, twice at most. Test: 10 concurrent runs on one store
  → exactly one runs; spend stays within the cap plus one batch's estimate.
- **Separate key:** the route reads `BANKR_RECOMMEND_KEY` first, then `BANKR_LLM_KEY`. With its own Bankr daily budget
  and rate limit, a burst of picks can no longer starve ingest.
- **Ingest survives 429s** (`src/lib/ingest.ts`, `isTransient` in `gateway.ts`): HTTP 429, 5xx, timeouts, aborts and
  network errors don't count toward `MAX_ATTEMPTS`; the item is retried next run (metric `transient: true`) until it
  leaves the 72 h lookback. Only permanent failures (4xx, bad replies) give up after 3.
- **Per-IP:** a best-effort in-memory limit (30 requests/min per IP per instance, 429). The real limit is a Vercel
  WAF rule (Ramit, below).
- **Error bodies:** upstream error text is logged server-side and no longer returned by `/api/recommend` or
  `/api/feed`.

**Trade-off accepted:** right after new stories land, people with different rule sets are answered one per 15 s; with
many distinct rule sets at once some cards follow the rules until their retry (or the next visit) gets a pick.

**Ramit (Vercel / Bankr):**
1. Bankr: create a key with only the LLM Gateway permission and its own daily budget (e.g. $2) at bankr.bot/api-keys;
   set it as `BANKR_RECOMMEND_KEY` in Vercel (Production + Preview). Keep `BANKR_LLM_KEY` for the ingest job.
2. Vercel → Firewall → add a rate-limit rule: path `/api/recommend`, 30 requests per 60 s per IP, action 429 (or deny).
3. Optional: set `RECOMMEND_DAILY_USD` (default 1) below the new key's Bankr budget.
## 18. Keep the Base RPC key server-side: a read-only `/api/rpc` proxy (23 Nov 2026; built, awaiting Ramit's Vercel step)

**Prompt (Ramit):** use a private Base RPC provider (the public `mainnet.base.org` rate-limits), without its key ever
reaching the browser. Until now `src/config.ts` read `VITE_RPC_URL`, and Vite inlines every `VITE_` value into the
bundle, so a URL like `https://base-mainnet.g.alchemy.com/v2/<key>` would have been public. (Production has been on the
public RPC, so no key has leaked.)

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Public `VITE_` key, locked to our domain on the provider's dashboard | No server code; lowest latency | The key is in the bundle; an Origin allowlist only stops browsers (any script can send our Origin header), so anyone can burn the quota; rotating means a redeploy |
| **B. Proxy in a Vercel Function (`/api/rpc`), key in a server-only Secret** | The key never leaves the server; we choose which methods are allowed; per-IP limit; rotate in Vercel without a rebuild; falls back to the public RPC | One more hop (~tens of ms); function invocations count against Vercel usage; the proxy itself must not become an open relay |
| C. Provider JWTs (short-lived signed tokens minted by a function) | Browser talks to the provider directly | Provider-specific (Alchemy/QuickNode differ); still needs a function to mint; more moving parts for a read-only app |

**Chosen: B.** How it works (`api/rpc.ts` → `src/lib/rpc-proxy.ts`, allowlist in `src/lib/rpc-methods.ts`):
- Forwards JSON-RPC to `RPC_URL` (Secret, no `VITE_` prefix), or the public Base RPC when unset.
- **Read methods only:** `eth_chainId`, `net_version`, `eth_blockNumber`, `eth_call`, `eth_getBalance`, `eth_getCode`,
  `eth_getTransactionCount`, `eth_getTransactionReceipt`, `eth_getTransactionByHash`, `eth_getBlockByNumber`,
  `eth_estimateGas`, `eth_gasPrice`, `eth_maxPriorityFeePerGas`, `eth_feeHistory`. What the app calls today: `eth_call`
  (reads, multicalls, simulations, balances), `eth_chainId`, and `waitForTransactionReceipt`'s
  `eth_blockNumber`/`eth_getTransactionReceipt`/`eth_getTransactionByHash`/`eth_getBlockByNumber`; the fee/nonce/gas
  reads are viem's own and harmless. No `eth_sendRawTransaction` (wallets send transactions themselves), no
  `debug_`/`trace_`/`admin_`, no `eth_getLogs` (unused; it is the expensive one). Other methods get a per-item
  JSON-RPC error without reaching the provider.
- **Batches** up to 50 calls (the browser transport batches at 50), bodies up to 64 KB, fresh ids upstream so answers
  can't mix.
- **Abuse:** Origin (or Referer) must be one of the site's hosts (`https://inphinity.trade`, `https://www.inphinity.trade`,
  `https://base.inphinity.trade`; updated in the 23 Nov release for the domain move in PR #23), the deployment's own
  origin (previews), or one in `RPC_ALLOWED_ORIGINS`; requests with neither header pass, since browsers always send Origin on a cross-site POST,
  so only non-browser clients lack it, and those are rate-limited like everyone else. A best-effort per-instance limit
  of 600 calls per IP per minute (the approach of `api/recommend.ts` on PR #18, copied, not imported). The outer limits
  are the provider's quota and, if needed, a Vercel WAF rule.
- **No leaks:** 10 s timeout; `cache-control: no-store`; an upstream HTTP error or timeout becomes a generic 502; upstream
  error text has the URL, host and any key-length path or query segment replaced by `[redacted]`; revert data (hex)
  passes through so the app still decodes errors.
- **Browser:** `fallback([http('/api/rpc', batch 50, allowlisted methods), http()])`. If `/api/rpc` fails (or under
  `bun run dev`, which has no API routes) reads go to the public RPC, so `https://mainnet.base.org` must stay in the
  CSP's `connect-src` (PR #19 already has it, plus `'self'` for `/api/rpc`).
- **Upstream auth (provider: Infura):** each upstream request carries `Origin: RPC_ORIGIN` (default
  `https://inphinity.trade`, production since PR #23; it was `https://base.inphinity.trade` on the PR branch), because
  the key has an Origins allowlist and a server-side fetch sends no Origin
  of its own (checked: Node 22's fetch sends a manually set Origin). With `RPC_SECRET` set (Infura's "Require API key
  secret"), it also sends `Authorization: Basic base64(':' + RPC_SECRET)`. Credentials embedded in `RPC_URL`
  (`https://:secret@…`) are moved into that header, since Node's fetch refuses URLs with credentials. The secret and
  its Basic value are scrubbed like the key. With the key now server-only, the Origins allowlist is a weak extra (any
  server can send that header); the API key secret is the real lock.
- `VITE_RPC_URL` is **removed**, not kept as a "public override": the easiest way to leak a key is a variable that
  accepts one. Scripts in `scripts/` keep reading `process.env.RPC_URL` directly.

**Ramit's steps:** delete `VITE_RPC_URL` in Vercel if it was ever set (and rotate that key, since it was in a bundle).
In Infura: enable Base Mainnet for the key, turn on "Require API key secret", optionally allowlist only the proxy's
JSON-RPC methods, and set a daily cap. In Vercel: `RPC_URL` (`https://base-mainnet.infura.io/v3/<API_KEY>`) and
`RPC_SECRET` as Secrets for Production and Preview. If Infura rejects proxied calls because of the Origins allowlist,
remove that restriction for this key: it is server-only now.

## 19. Check Bankr's build-create transactions before the wallet sees them (23 Nov 2026; review finding H-1, built)

**Finding (H-1, review of `main` on 23 Nov):** `src/pages/Create.tsx` signed whatever `POST /indexes/build-create`
returned, in order, labelled with the API's own `description`. Anyone able to change that answer (a compromised or
buggy Bankr API, a malicious extension rewriting fetches, a CDN or proxy problem) could have had the user approve their
USDC to any address, send ETH, or create an index whose fees or rebalancing belong to someone else, all under a
friendly label. The wallet would show raw calldata most users can't read.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Trust Bankr's answer (as before) | Simplest; Bankr builds it | One party, one network path, full control of the user's USDC approval |
| B. Build the factory call ourselves from Bankr's ABI | No reliance on the API's calldata | Bankr chooses the salt, dead-mint amount and minimum shares; re-implementing them would drift from Bankr's rules |
| **C. Decode Bankr's answer and compare it with the request (chosen)** | Keeps Bankr's parameters, refuses anything we didn't ask for; plain reason when refused | Must track the factory ABI; a new Bankr step (e.g. a third approval kind) is refused until we allow it |

**What was built** (`src/lib/create-check.ts`, 12 tests in `create-check.test.ts`):
- Accepted, in this order and nothing else: optionally `USDC.approve(factory or Permit2, amount)`, optionally
  `Permit2.approve(USDC, factory, amount, expiration)`, then exactly one `factory.createIndex(params)`, last.
- Every transaction: `to` exactly USDC, Permit2 or `BANKR.factory`; `value` 0; `chainId` 8453; calldata that decodes
  with Bankr's published ABI (docs.bankr.bot/index-tokens/abis/IndexFactory.json) and re-encodes to the same bytes.
- Approvals at most the first buy plus a margin of 2 USDC or 1% (Bankr adds a fixed ~1.2 USDC "dead mint": live
  build-create on 23 Nov approved 106.200172 USDC for a 105 USDC first buy, and 401.200172 for 400).
- The factory call must match the request body: name, symbol, components and weights (as a set), rebalance mode, rule
  and drift (enums confirmed by decoding live answers: off/manual/auto = 0/1/2, none/monthly/drift = 0/1/2), fee and
  holder share, `payToken` USDC, `creatorBuyAmount` equal to the first buy, dead mint within the margin, and a non-zero
  `creatorBuyMinShares` at least 95% of the quoted shares (Bankr uses 1% below).
- `feeRecipient` and `rebalancer` must be the zero address or the user's own address. Live answers use zero, and every
  live index (SPACE, MAG7, CSUITE, COMPUTE) has fee recipient = rebalancer = creator, so zero means "the creator".
- Wallet-step titles are the app's own ("Approve 106.2 USDC for Bankr's index factory", "Create RELCHK"); the API's
  `description` is never shown. The success screen takes the new vault's address from the factory's `IndexCreated`
  event in the receipt, not from the API.
- Refused answers stop before the wallet opens, with a plain sentence on the page ("Inphinity stopped this before your
  wallet: the index fees would go to someone else. Nothing was sent. Try again later.").

**Follow-ups:** if Bankr adds a step or changes the factory, creating an index fails closed with that message: update
the ABI and `create-check.ts`, then re-run its tests against a live build-create.

## 20. Selling and redeeming are open from every location; buying and creating stay gated (23 Nov 2026; review finding M-5, built)

**Finding (M-5, review of `main` on 23 Nov):** `src/components/Trade.tsx` gated all three sides on `elig.ok`, so a
holder whose IP location read as the US or the UK (a trip, a VPN exit, a wrong geolocation) could not sell or redeem
what they already held, and a US visitor could never truthfully tick the attestation to get out. When the country was
unknown, the app said nothing about it. PR #20 raised the same open question for its onchain Redeem.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Gate every side (as before) | One rule | Locks people into positions; an exit is not "enabling trading for US users" in any useful sense |
| B. Exits open, but only after the attestation | Disclosures shown first | A US holder can't truthfully attest, so they are still locked in |
| **C. Exits open everywhere with no gate; entries gated (chosen)** | Nobody is ever locked in; Buy and Create rules unchanged | A restricted visitor can sell through the app (no new exposure is created) |

**What was built:** `gates()` in `src/lib/geo.ts` (pure, tested) returns an `entry` gate (Buy, Create: allowed location
plus the attestation; an unknown location still needs the attestation) and an `exit` gate (Sell, Redeem: always open).
`useEligibility()` exposes both; `gateFor(e, side)` picks one. The trade box, the onchain Redeem box and Create use
them. In a restricted place the Buy tab and Create say "Buying and creating indexes are not available there; you can
still browse, and sell or redeem index tokens you already hold", and Sell/Redeem show a short note that exits stay open.
When the location couldn't be detected, the attestation box starts with "We couldn't detect your location". The
disclosures page says the same. The non-US availability notice is unchanged.

**For Ramit / counsel:** confirm option C. If counsel wants exits gated too, `gates().exit` is the one place to change.

## 21. One-company stories: say why there's no new index, and let the user build one (24 Nov 2026; asked by Ramit, built)

**Prompt (Ramit, manual check on staging):** a Feed card for "Watch Duty Uses Gemini to Speed Up Wildfire Alerts"
(GOOGL only) showed SPACE as a close call. "Why is it not suggesting to create a new index with this weighting?"

**Why:** §11 offers a new basket only when two or more of the story's companies pass the rules, because Bankr indexes
need 2–20 names (`candidates()` in `src/lib/recommend.ts`, `allocate()` in `src/lib/mandate.ts`). The AI card never said
so, and its line "(a close call, out of 5 options). Next best: skip it." was hard to read.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Keep the rule, say why on the card | Honest; keeps §9's "don't stretch" | No create path for one-company news |
| B. The AI proposes the company plus the theme's related names | A create path | Breaks §9 (related names never set weights); weights would be invented; a generic theme basket presented as news-driven; a $100 seed |
| **C. A + an opt-in link: "Or build your own index around Alphabet"** | The user picks the second name; nothing is stretched for them | One more line on the card; not part of the AI pick |

**Chosen: A + C.** The link opens `/create?with=<symbol>` (only that company selected). The theme's related names are
shown on the card as "our assumption, not named in this story", never pre-selected. It appears on buy, AI-skip and
"Only X fits" cards when exactly one of the story's companies passes the never-hold list, and not where entries are
blocked by location.

**Wording:** "The AI chose this index, out of 5 choices that keep your rules. How sure: only just, it was a close call.
Second choice: do nothing." Confidence words: "fairly sure" / "leaning this way, not certain" / "only just, it was a
close call". Runner-up "skip it" became "do nothing".

## 22. Feed tabs: Moves, Maybe, News (24 Nov 2026; asked by Ramit, built)

**Prompt (Ramit, manual check on staging):** cards with no move ("Only Strategy fits", "Worth knowing, not buying") sat
between real Buy and Create cards. "Place those cards up which have any actionable", then "can we have three tabs to
sort them out".

**Options weighed:**

| Option | For | Against |
|---|---|---|
| One list, sorted by group (moves first), a divider before "no move" | Everything on one page | A long scroll before the news; the source mix and "newest first" only hold inside each group |
| **Three tabs (chosen by Ramit)** | The first screen is only moves; each tab says what it holds; counts show what's waiting | One more tap to see the rest; a tab can be empty |

**Built:** `tabOf()` and `openTab()` in `src/lib/feed-order.ts` (pure, tested).
- **Moves:** a Buy or Create with a solid button. That means the AI was sure enough (≥ 0.55), and for a Buy the index
  holds ≥ 25% in the story's companies.
- **Maybe:** a close call or loose fit (the §15 "Worth knowing" cards), or "Blocked by your rules" with a one-click fix.
- **News:** the AI chose to skip, a block that no rule change fixes, or no stock on Base.

The tab never changes what a card proposes, only where it is listed. Within a tab: newest first, the source mix and
the "N more from …" hold-back as before. The repeat rule (§15) runs on the tab's own order, so a repeated index stays in
Moves with its "again" note. The Feed opens on the first tab with cards. Counts are shown on each tab, with a one-line
note on what it holds and an empty-state line.

## 23. Create goes basket-first, Stocks leaves the nav, the fee becomes four choices (25 Nov 2026; decided by Ramit, built as a draft PR)

**Prompt (Ramit):** three product-flow changes approved from the design handoff ("Behaviour changes"), to ship as
their own draft PR, apart from the visual restyle. Decided ~02:35 IST, 25 Nov (21:05 UTC, 24 Nov).

**What this revises:** the Create order recorded in `docs/BUILD_LOG.md` on 12 Nov ("3 steps: Name → Stocks & weights →
Settings & review", the hackathon tile style Ramit asked for then) and §5's read-pages list, which has Stocks as a
page of its own (it was also a nav tab). The tile style itself stays; only the order changes. No earlier entry gave a reason for
name-first, for a fee slider or for the Stocks tab, so nothing recorded here is contradicted beyond those two
descriptions. §5's fee facts (0.25–1%, Bankr keeps 40%) are unchanged.

**A. Wizard order**

| Option | For | Against |
|---|---|---|
| Name first (as built on 12 Nov) | Ticker availability is checked early; nothing to rebuild | Asks for a name before there is anything to name; the interesting part (stocks) is a step away; Feed and Stocks deep links arrived with a basket but opened on the name |
| **Basket first: Basket → Name & rules → Review & create** | Starts with the reason people came; the name follows from the basket (presets and the Feed already suggest one); everything permanent (name, ticker, fee) sits together in step 2; step 3 is one read-only check before signing | A taken ticker is found one step later; Bankr's Strength and first-buy checks still only run on the last step (the quote needs a wallet, a name and a ticker) |

**Chosen (Ramit): basket first.** Validations are the same and each gates its own step: basket (2–20 stocks, total
100%, each at least 1%) on step 1; name, ticker (2–10 letters or digits, not taken) on step 2; Bankr's quote blockers
(Strength, $100 first buy), USDC balance, wallet and eligibility on step 3. Pre-fills are read as before and open on
step 1 with the basket applied: `?basket=…&name=…&symbol=…&firstBuy=…` from the Feed (name and ticker are waiting in
step 2, the first buy in step 3), `?with=NVDAc` from the Stocks page, and the Mag 7 presets (the cap preset still
names an unnamed index "Magnificent 7" and sets rebalancing to Manual).

**B. Stocks: a nav tab or part of the picker**

| Option | For | Against |
|---|---|---|
| Keep Stocks as the fifth tab | Full table (price source, depth, "in indexes", explorer links) one click away | A reference page gets the same weight as the four things people do; the one figure needed while building (depth) is on another page |
| **Fold it into the picker; keep the route** | Depth sits on each tile where the choice is made; nav is four tabs; `/stocks` keeps working for direct links, and the picker links to it ("All eligible stocks") | Price source, "in indexes" and the not-eligible reasons are a click further away; the Create link is the page's only in-app entrance |
| Remove the page | Least to maintain | Loses the not-eligible list and explorer links; breaks shared links |

**Chosen (Ramit): fold into the picker, keep the route.** The tile's depth uses the same `useStockComponents()` data
(`depth2PctUsd`) and `usdK()` formatting as the Stocks page; no new request.

**C. Index fee: slider or fixed choices**

| Option | For | Against |
|---|---|---|
| Slider, 0.25–1% in 0.05% steps (as built) | Every value Bankr allows | 16 stops for a setting that can never be changed; hard to hit a value on a phone; no sense of what is typical |
| **Four choices: 0.25 / 0.50 / 0.75 / 1.00%** | One tap; easy to compare; the split can be shown per choice | In-between fees (for example 0.40%) can't be picked in Inphinity |
| Free text field | Any value | Needs validation and invites typos on a permanent setting |

**Chosen (Ramit): four choices, default 0.50%** (the default the slider had). The buttons set the same `feeBps`
value in basis points (25, 50, 75, 100) that the slider sent, so the create request is the same for the same
percentage; a choice outside Bankr's live bounds (`create-config`) is disabled. Under the holders'-share control
(unchanged), three lines show the split: Bankr 40% of the fee, the creator, holders. The 40% was only a sentence in
the UI; it is now a constant in `src/pages/Create.tsx` (there was no existing constant for it). The Preview box still
shows the split from Bankr's quote once a wallet is connected, and that figure is the one that counts if the two ever
differ (for example if Bankr rounds to whole basis points).

**Not changed:** eligibility and attestation, the location block, legal wording, `src/lib/bankr.ts`, transaction
building, `api/`, `middleware.ts`, `contracts/`, CSS and class names (the restyle is a separate PR).

**Open:** the three changes were written in a session that could not install packages, so they were not compiled or
run there; see the draft PR's "How tested". Possible follow-ups: show Bankr's Strength check on the basket step (needs
a quote that doesn't depend on the name), and decide whether the Stocks page should get a footer link.

**Revised 26 Nov (Ramit):** the Stocks tab stays in the top nav. Only the nav change is reverted; depth on the picker tiles and the link to `/stocks` stay. Restored with the visual restyle (PR #31), since PR #30 merged before the revert.

## 24. Visual direction: the ledger look (25 Nov 2026; decided by Ramit, built as a draft PR)

**Prompt (Ramit):** approved the design canvas "custom index — mood board" (mood board plus seven flow screens) and
asked for it as a draft PR, with the nav tabs kept prominent like the current build. The spec is
[`design/DESIGN.md`](../design/DESIGN.md); the screens are in `design/screens/` (reference markup, they do not run on
their own).

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Keep the VT323 newspaper look (ticker tape, double rules, pixel text everywhere) | Distinct; already live and in the launch video | VT323 is hard to read at body sizes (needed a system-font patch for Feed text); the tape moves constantly; red/green carries meaning by colour alone; no clear "next action" on a screen |
| **B. Ledger look: white paper, black ink, one signal colour** | Readable prose and numbers; one obvious action per screen; direction shown by chip style and arrow, not colour; the dot-matrix face is kept for the one hero number | A full restyle to review; the launch video shows the old look |

**Chosen (Ramit): B.** The rules, as built in `src/index.css`:
1. White paper, black ink, 1px ink rules; zero radius, zero shadow (scoped to the app sheet, so the wallet modal and
   toasts keep their own look).
2. One signal colour (`--signal`, default `#1A1AFF`, with `--on-signal`). It is a fill, never text, and marks the single
   next action on a screen: Build your own, the Buy/Sell/Redeem submit, Next / Create onchain, the suggested move on a
   Feed card. Portfolio has none.
3. Selected and current states are ink, never the signal colour (nav tab, Buy/Sell/Redeem tab, picked stock tile, chip).
4. No red or green. A fall is an ink chip with ▼; a rise is an outlined chip with ▲. Warnings and blocked states are
   ink (a heavy left rule); price flashes are ink in both directions.
5. Passive fills (weight bars, tracks) are black dot dither with a solid ink fill for the value.
6. Numbers are mono and tabular (JetBrains Mono); Doto is for the one hero number per screen; Space Grotesk for
   headings and prose.
7. Rows are numbered like a ledger; spec lists are dashed-rule rows, label left, value right.
8. Anything irreversible gets a full-width ink bar with a ■ prefix (today: "The fee can never be changed later").

**Header:** the ticker tape is removed. Row 1: INPHINITY as an inverted label, market status and wallet. Row 2: a
full-width tab bar of 56px cells, mono 15px bold uppercase, with a small 01–0N index before each name (Ramit: keep the
tabs prominent).

**Split into two PRs:** this entry covers the visual restyle (`design/visual-restyle`). The behaviour changes in
DESIGN.md (wizard order Basket → Name & rules → Review, Stocks out of the nav, four fixed fee choices) were a separate
PR (`design/flow-changes`, §23, merged first), so each could be reviewed on its own.

**Left as it was on purpose:** the eligibility attestation (stored once per browser), its key, the location block and
all legal wording. The only additions are styling and a one-line "eligibility confirmed in this browser" status on the
trade ticket once it is confirmed.

**Not built from the design (needs data or behaviour the app does not have yet):** the Feed's Moves / Maybe / News
tabs, Portfolio's creator block and ledger, the 24h column and Buy / Sell / Redeem row buttons on Portfolio, quick
amounts ($25 / $50 / $100 / Max) on the ticket, option cards for rebalancing, depth on the stock tiles (it moves there
with the flow PR), the Create term sheet.

**Open (Ramit):** the final signal colour (alternates `#C8F031`, `#FF5A1F`, both with black text); a one-line
definition of "Strength"; states not designed yet (wallet connect, signing, failed transaction, created receipt, Sell
and Redeem tabs).

## 25. App shell: a fixed frame, with regions that scroll (26 Nov 2026; asked by Ramit, built as a draft PR)

**Prompt (Ramit, from a screen recording of staging):** the app "feels loose": everything needs a page scroll, the
nav bar scrolls away, and it reads as a web page that keeps moving rather than a confined product. Some parts should
stay put and some should move; Feed and Create in particular should scroll less, or at least not move the whole page.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Keep the document scroll, make the header sticky | Smallest change | The page still moves as one sheet; the side panel (ticket, "your index, so far") still scrolls away; the main action in Create is still below the fold |
| **B. App shell on desktop: fixed frame, scrolling regions** | Brand row, tab bar and the legal line never move; the ticket and the Create preview are always in view; each column scrolls on its own; the action row can be pinned | Nested scroll areas need care (scroll resets, keyboard scrolling starts after a click inside a region); less room on short windows |
| C. Fit every screen to the window with no scroll at all | Tightest feel | Not possible with real content (a 20-stock basket, 18 stories, the disclosures) without hiding things behind more clicks |

**Chosen (Ramit asked for the behaviour; B is how it is built).** On a window at least 961px wide and 600px tall:

1. **Frame:** the brand row, the tab bar and the legal line are fixed. The legal line is one compact row at the bottom,
   so the non-US notice is in view on every screen instead of only after scrolling. Its wording is unchanged.
2. **One-column pages** (Indexes, Portfolio, Stocks, Feed, Disclosures): only the page area scrolls. Table headers
   stay in view while their rows scroll.
3. **Two-column pages** (an index page, Create): the page does not scroll at all. The left column scrolls; the side
   panel (trade ticket and position, or "your index, so far") has its own column from the tab bar to the legal line.
   On the index page the title, NAV and stat strip moved into the left column so the ticket starts at the top.
4. **Create:** the title and the three step tabs stay at the top of the left column, and the Back / Next / Create row
   stays at its bottom, so the next action is always on screen. The title is one compact line; the intro sentence shows
   on step 1 only. Changing step starts the column at its top.
5. **Feed:** your rules and the Moves / Maybe / News tabs stay in view; stories scroll under them. An open rules editor
   scrolls inside itself rather than pushing the stories off screen.
6. Headings are smaller inside the shell (the Indexes headline stays the largest), and the brand row and tabs are a
   little shorter (48px tabs), to give the content the height.

**Phones and short windows:** unchanged document scroll, with one addition: the tab bar stays in view. The two columns
stack as before.

**Built as:** CSS (`src/index.css`, "APP SHELL") plus wrappers: `.panes` / `.pane` on the index page and Create,
`.pane-head` and `.row-actions.pin` in Create, `.stick` in the Feed; the tab bar is now a sibling of the header so it
can stay in view on its own; `navigate()` and Create's step change reset the scrolling region. Scrolling regions carry
no top or bottom padding (a sticky child would otherwise stop short of the edge); the first child's margin and an
`::after` spacer give the breathing room.

**Open:** keyboard scrolling (space, arrows) only works after a click or Tab into a region, since the window itself
no longer scrolls; a focus rule on navigation would fix it. Safari and Firefox were not checked.

**Polish pass (26 Nov, same PR; Ramit asked for the unchecked states and a finished UI).** Checked on the PR's
preview build at 1440×800, 1024×700 and 390×844, then fixed:

- **A dead end removed:** where the next action needs a wallet (trade ticket, onchain redeem, Create step 3,
  Portfolio), the disabled "Connect wallet" button is now a button that opens the wallet picker.
- **Phones:** brand and wallet share a row with the market status under them; all five tabs fit without scrolling
  (no index numbers at that size); the step action row stays at the bottom of the view; an index page has a
  "Buy or sell" bar that stays in view and jumps to the ticket, since the ticket sits below the holdings.
- **Rules that line up:** table row rules are drawn on the row so dashes run unbroken across columns; the stat strip
  and the Feed rules strip keep a single-weight grid however they wrap; the stock picker is a closed grid, six across
  on a desktop column (two rows for today's twelve stocks).
- **Controls in the theme:** checkbox (ink square, ■ when checked) and range slider (dither track, ink handle).
- **Less above the content:** Feed, Stocks and Portfolio put the title and its one line of description on one row
  and drop the eyebrow that repeated the tab name; the Indexes headline is one line where there is room;
  Disclosures has a readable line length. The Feed rules editor does not stick while it is open.
- **Keyboard:** the page area takes focus on each page, so space and the arrow keys scroll it without a click first
  (one-column pages; on the two-column pages a click or Tab into a column is still needed).

**Still open:** a connected wallet and a real transaction were not walked (the agent does not sign transactions);
Safari and Firefox were not checked.

## 26. Indexes as cards: the first screen of the visual direction (27 Nov 2026; chosen by Ramit from the design canvas, built as a draft PR)

**Prompt (Ramit, after the ledger restyle and the app shell were on staging):** the UI is text-heavy; move to a
visual, finance-product UI where it is easy to take the action. A second direction ("B") was drawn on the design
canvas for five screens. Ramit approved **B1, the Indexes list**, for building; the other four are not approved yet.

**Options weighed for the list:**

| Option | For | Against |
|---|---|---|
| A. Keep the table | Dense; compares numbers down a column | Reads as a ledger; the basket is a string of tickers; the action is a small button at the end of a row |
| **B. Cards with the basket drawn as a bar** | Each index is one block: name, dollars held, direction, and the basket itself as a picture; Buy sits on every card | Fewer indexes per screen; comparing one figure across indexes is slower; needs each index's weights |

**Chosen: B.** What changed, and the decisions inside it:

1. **One card per index:** ticker, name and stock count, the 24h chip, the dollars held in the basket as the large
   figure, 24h volume and Strength as two small figures, the basket bar, then "What's inside" and **Buy**.
2. **The basket bar** has a segment per stock, as wide as its target weight, largest first, in three fills (ink,
   paper, grey) so neighbours stay apart without colour. A ticker is printed on segments of 9% or more. Weights come
   from each index's detail call (`useIndexWeights`, first 12 cards, shared cache with the index page). Until a card's
   weights arrive it shows the list's ticker preview as equal dashed segments, which reads as "not to scale".
3. **Buy on every card** takes the signal colour. This relaxes rule 2 of `design/DESIGN.md`: the signal colour now
   means "this spends money or commits", and a list may repeat it. It still never marks a selected state.
4. **Sort:** Most held (default), Biggest move, Newest. The list used to arrive strongest-first; "most held" is the
   order a buyer expects, and Strength is still on each card.
5. **Build your own is the last card,** drawn as an empty basket, with two ways in: Start with Mag 7 (a Create link
   with the seven stocks at equal weight) and Start blank. The signal button in the page head is gone.
6. **Words:** the headline is one line and the intro paragraph is gone; its one fact not already in the note under
   the list (an index can always be redeemed for its stocks) moved into that note. Card labels are sentence case in
   the text face; mono is kept for tickers and figures.

**Left out on purpose:** the small price line on each card in the design. The app has no per-index price history to
draw it from (the P&L index of §27 is per wallet), and a made-up line would be a false figure. It returns when there
is a source.

**Not changed:** the header and tab bar (the design draws a one-row header; that is an app-wide change and waits for
the other screens), button type (still mono capitals, as on every other page), and the index page itself.

## 27. Profit and loss from onchain data, indexed into Vercel Postgres (17 Nov 2026; decided. Rebuilt on `staging` 26 Nov)

**Ramit:** how are prices fed, and how is P&L measured? What if I keep each trade in a DB and calculate from that, or
will it drift from the onchain data? Then: "Vercel Postgres for now".

**Before this:** prices come from Bankr (its API and `IndexLens`), which uses Chainlink where a feed exists and its own
signed prices otherwise. On 16 Nov, with the NYSE closed, every MAG7 stock showed `priceSource: "signed"`. The app
showed value at NAV but no cost basis, so no P&L.

**Options weighed:**

| | A. Log the app's own trades in a DB | B. Fill the DB from the chain (chosen) | C. No DB: read history in the browser |
|---|---|---|---|
| Trades made elsewhere (Bankr's app or bot, other front ends) | Missed: cost basis wrong | Seen | Seen |
| Redeems, transfers between wallets | Missed | Seen if they are in the swap feed; otherwise flagged | Seen |
| Reverted, replaced or abandoned transactions | Phantom or lost rows | Only mined, successful receipts count | — |
| Forged writes to the API | Possible | Impossible: the server reads the chain itself | — |
| Works with the public Base RPC | Yes | Yes (see below) | **No:** `mainnet.base.org` refuses `eth_getLogs` |
| Traction numbers (Builder Code volume, wallets) | Partial | Yes, verifiable onchain | No |

**Decision: B, on Vercel Postgres** (Ramit). The database is a cache of the chain, so it can't drift from it.

**How it works** (`server/`, `api/`):
1. **Discovery:** Bankr's public DEX-Screener feed (`GET /indexes/dex/base/events`) lists every swap on every index
   pool with its transaction hash, with no key and no `eth_getLogs`. Only the stock indexes (`kind=stocks`) are kept.
2. **Truth:** for each new transaction, the receipt's ERC-20 `Transfer` logs give each wallet's net change in index
   shares and in USDC. Wallets are **never** taken from `tx.from` or the feed's `maker`: on 16 Nov, **14 of 39
   moves** had a wallet different from the transaction sender (ERC-4337 smart wallets, relayers). MAG7's creator
   `0xf762…0abb` is a smart wallet.
3. **Valuation:** a USDC-pool buy or sell is valued at the USDC that actually moved. Anything else (WETH or ETH
   trades, several indexes in one transaction, transfers) is valued at onchain NAV in that block
   (`IndexLens.navUsdE18` at the block, which the public RPC serves) and marked *estimated*. Pool, hook, router,
   factory, zero and `0x…dead` (the $1 every index burns at creation) are not wallets.
4. **P&L:** average cost (`server/ledger.ts`, unit-tested). Realised = proceeds − average cost of the shares sold.
   Unrealised = shares × live NAV − remaining cost. Before exit costs.
5. **Attribution:** a transaction counts as "via Inphinity" when its calldata contains Inphinity's ERC-8021 suffix
   anywhere (this also works inside ERC-4337 bundles). This gives the traction numbers in `/api/stats`.
6. **Reconciliation:** the Portfolio page compares the ledger's shares with `balanceOf`. If they differ, a move is
   missing (a redeem or transfer outside a swap transaction) and the row says "history incomplete" instead of showing
   a wrong P&L.
7. **Freshness:** Vercel Hobby crons run at most daily, so `/api/sync` runs daily and `/api/pnl` and `/api/stats`
   catch up on read when the data is more than a minute old (a lease row stops concurrent syncs). Rows are keyed by
   transaction, so a re-run never duplicates.

**Verified (17 Nov, local Postgres, live Base data):** a sync from scratch read 36 stock-index transactions; **all 21
wallet positions matched `balanceOf` exactly**; a second run added nothing.

**Finding: stock indexes barely trade.** From 11 to 16 Nov, Bankr's feed shows ~1,300 swaps on all indexes, almost
all on crypto indexes (BBULL alone 1,017 swaps, ~$21.6K). The four stock indexes together: 36 transactions, 17
wallets, about $3K (COMPUTE 12, SPACE 18, CSUITE 5, MAG7 1, its creation buy). Nothing yet carries Inphinity's
Builder Code (it isn't registered). The traction category is wide open.

**Limits and follow-ups:**
- Redeems and plain transfers aren't in the swap feed. With an RPC that serves `eth_getLogs` (`INDEXER_RPC_URL`), the
  sync could also read vault `Transfer` and `Redeemed` logs. Not built yet; the reconciliation flags the gap.
- WETH-pool trades are valued at NAV, not at the ETH paid (within the fee and slippage, ~1–2%).
- `/api/pnl` and `/api/stats` are public and read-only. Wallet balances are public onchain anyway.

**Rebuilt on `staging` (26 Nov, asked by Ramit).** PR #6 was written against the 16 Nov `main`. Merged into `staging`:
the indexer reads Base through the server-side `RPC_URL` Secret (with `RPC_SECRET`, DECISIONS §18) instead of
`VITE_RPC_URL`/`INDEXER_RPC_URL`; `/api/sync` uses the shared `CRON_SECRET` check and runs every 15 minutes; the P&L
columns sit in the ledger-style Portfolio (`src/lib/pnl.ts` joins live positions with the ledger); a fall is an ink
chip with ▼, a rise an outlined chip with ▲ (no red or green). `VITE_API_URL` is gone: the API is same-origin.
`scripts/pnl-wallet.ts` computes one wallet's P&L straight from the chain without a database, to check the numbers.

**Catch-up fix (26 Nov; found on staging by Ramit).** With a fresh Neon database, Ramit's Portfolio on
base.inphinity.trade showed MAG7 and 3M as "history incomplete". Cause: a fresh database needs several sync rounds
(replayed locally: 2, 22, 25, then 6 of the 55 stock-index transactions, ~7 s each). `/api/pnl` ran one round per
request and stamped `synced_at` even after a partial round, so the next round waited a minute; Vercel Cron does not
run on Preview deployments, so on staging nothing else syncs. The newest trades (Ramit's) are indexed last. The data
filled after enough page views; by 12:09 UTC the API matched `scripts/pnl-wallet.ts` exactly. Options weighed:
1. **Keep syncing until caught up, inline and then in the background with `waitUntil` (chosen).** One request fills a
   fresh database (replayed: all 55 transactions in 5.8 s). Works on Preview, needs no secret or manual step.
2. Ask Ramit to call `/api/sync` once after connecting a database. A manual step on every new database, and staging
   still has no cron to keep up.
3. A daily or 15-minute cron only. Doesn't run on Preview.
Also: `idx_state.pending` records what the last round left; `/api/pnl` and `/api/stats` return `caughtUp`, answer
`no-store` while it is false, and the Portfolio shows "syncing…" (no cost, P&L or realised) until it is true, so a
part-read history (a prefix that happens to match the balance) can never show wrong numbers. Rounds read six
transactions in parallel and write them in block order; a round that fails stops the catch-up and the next request
waits a minute (no request pays for a broken RPC each time). The lease now stores its expiry (60 s), renewed every
round. `api/pnl.ts` and `api/stats.ts` get `maxDuration: 60`.
Known gap, not fixed: a transaction indexed before a new stock index was listed by Bankr is never re-read for that
index (it is keyed by hash). Not seen so far (3M's trades only touch 3M); the balance check would flag it.

## 28. Feed cards: less to read, one number, one bar, one button (27 Nov 2026; asked by Ramit, built as a draft PR)

**Why.** Ramit: the Feed "is very text heavy… many of that is just redundant text which can be avoided. Make it
actionable, only the necessary information." A Maybe card carried eight blocks of text on the move side alone.
Designed first on the canvas (boards C1–C5), approved by Ramit, then built.

**What a card shows now.**

- **Story side:** theme, source and age on one line; the headline; the tickers; then two lines that need no click:
  *Source says* (the first fact, else the summary) and *Our read · AI* (the first opinion), each cut at two lines;
  a *Source ↗* link. Ramit asked for these two to be visible without a click, so the "Facts & our read" toggle is gone.
- **Move side:** a short label (An index fits / No index fits yet / Loose fit / Close call / Blocked by your rules /
  Nothing to do), the AI's confidence as three squares with one word, the index or basket name, **one figure**
  (how much of the index is the story's companies, or how many stocks at what maximum), **one bar** with the story's
  stocks in ink, and **one button**.
- **Blocked by the cap:** two bars, the basket at today's cap and at the fix, with the percentage each reaches.
  Any other block keeps its one-sentence reason, because there is nothing to draw.

**Removed from the card** (all of it was derivable from what remains, or restated the rules):
the summary paragraph; "Why this index / Why these stocks"; the close-call explanation; the AI's sentence about how
sure it was and its second choice (the second choice is now the squares' tooltip); the overlap bar; "N indexes not
offered"; "One signature · no $100 creation minimum"; and "Or build your own index around X" with its related-names
note. The last one is a real loss of a path: a one-company story no longer offers a head start in Create. Ramit was
told and can ask for it back as a chip.

**Kept, deliberately.** The legal block under the feed, word for word. The "$100 minimum first buy" line on a
create card when the bet is smaller, because the button then charges more than the user's stated bet. The
"not available where you are" line in place of the button. The never-hold strike-through on a story's tickers.

**New behaviour, not only a restyle.**

- A rule changed from a card (the fix button) shows a bar with **Undo**, flashes the changed rule in the strip, and
  opens the first tab that has stories (Moves, when the fix worked). Undo restores the previous rules and tab.
- A skipped story leaves a one-line row with **Undo** (the latest one; "Show all N" brings every skipped story back).
- The bet has three quick amounts ($25 / $50 / $100) next to the typed value.
- The **Reset** button in the rules editor is removed.
- The tab note sentence and the page's intro sentence are removed; the freshness line takes the intro's place.

**Phone.** The four rule cells fold into one line ("3 themes · max 30% · $50") beside Edit rules; the card stacks,
story first; the two lines put their label above the text; type and bars step down a size.

**Not decided.** Whether the fix button should be the signal colour: it spends nothing, but it changes a standing
rule. Built as signal (as before); Ramit to confirm.

## 29. WalletConnect from a phone browser (27 Nov 2026; reported by Ramit, built as a draft PR)

**Report:** connecting a wallet through WalletConnect from a phone browser doesn't work.

**What the live sites serve (checked 27 Nov, read-only):**
- `www.inphinity.trade` (production) still serves an old build whose wagmi config has the injected connector only:
  no WalletConnect, no Coinbase Wallet, and no CSP header. On production a phone can only connect from inside a
  wallet app's browser. Fix: promote a current deployment in Vercel (Ramit).
- `base.inphinity.trade` (staging) has the WalletConnect connector with a project ID compiled in, and the enforced CSP.

**How ConnectKit 1.9.2 connects on a phone (read from `node_modules/connectkit`):** when the modal opens it calls
`connectAsync(walletConnect)` and waits for the relay to hand back a pairing URI (`display_uri`). Until that arrives,
the "Other wallets" list is greyed out and ignores taps. A wallet tap then sets `window.location.href` to the
wallet's deep link synchronously, so iOS popup blocking is not the problem. The "More" button builds a second
WalletConnect connector with Reown's own modal (`showQrModal: true`).

**Root cause (found 27 Nov, reproduced on live staging, fixed):** `src/config.ts` sends reads to the relative URL
`/api/rpc` (§18). wagmi's `walletConnect` connector passes the first transport URL to WalletConnect as its RPC
(`extractRpcUrls` → `rpcMap`), and WalletConnect's `HttpConnection` throws on anything but an absolute http(s) URL.
So the pairing worked, the wallet approved and the session was acknowledged, and then `connect()` threw
`Provided URL is not compatible with HTTP connection: /api/rpc` and the app never showed the address. It broke
**every** WalletConnect connection (iPhone, Android and the desktop QR code alike), not just phones.
- **Fix:** the transport URL is now absolute (`${window.location.origin}/api/rpc`). `src/lib/wallet-rpc.test.ts`
  fails if any transport URL WalletConnect could pick is relative (checked: it fails without the fix).
- **How it was found:** a throwaway test wallet (WalletConnect `sign-client` in a second browser tab, random key,
  never funded, nothing signed) paired with the URI from ConnectKit's deep link and approved. Live staging failed on
  iPhone 14, Pixel 7 and desktop emulation with the error above; this branch shows the address within half a second
  on all three, and also after the page goes offline for 15 s during the approval.
- Also ruled out on live staging: the Reown allowlist (the relay accepted `base.inphinity.trade`, Verify answered
  200, the pairing URI arrived in about 3 s) and the CSP (no violations up to the hand-off).

**Other causes weighed:**

| Cause | Evidence | Action |
|---|---|---|
| Production serves an old build | Live bundle: `connectors:[injected]` | Ramit promotes a current deployment |
| Site not on the Reown project's domain allowlist | Ruled out for staging: the relay accepted the origin | Ramit checks the www and apex hosts are listed too |
| iOS suspends the relay WebSocket while the user is in the wallet app, so the approval never reaches the page | WalletConnect 2.21.1 is pinned by `@wagmi/connectors` 6.2.0; fixes landed in 2.21.3 (relayer init), 2.21.6 (pending pairings), 2.23.3 / 2.23.5 / 2.23.9 (stalled transport restarts with backoff, reconnect loop) | **Override `@walletconnect/*` to 2.23.10** (hardening; not the cause seen) |
| "More" can't load Reown's wallet list | `api.web3modal.org` was not in `connect-src` | **Add it** (exact host) |
| Popup blocked after an await | Not the code path (see above) | None |

**Versions:** connectkit 1.9.2 is the latest release and needs wagmi 2; wagmi 2.19.5 / `@wagmi/connectors` 6.2.0 are
the last v2 releases and pin `@walletconnect/ethereum-provider` 2.21.1 exactly (wagmi declined to bump it in 6.x,
wevm/wagmi#4851). Options: (A) bun `overrides` for the `@walletconnect/*` packages; (B) swap the connector for
`@walletconnect/wagmi-connector`; (C) move to wagmi 3, which ConnectKit doesn't support yet (family/connectkit PR
#514, unreleased). **Chosen: A, at 2.23.10** (24 Jun 2026; it pulls `@reown/appkit` 1.8.19). Not 2.23.3–2.23.9,
which depend on an AppKit prerelease, and not 2.26.1, published a day earlier. The provider API wagmi calls is
unchanged; typecheck and build pass.

**CSP:** `connect-src` gains `https://api.web3modal.org` (Reown's wallet list and logos for the "More" button; logos
arrive as `blob:` URLs, already in `img-src`). Reown's brand font from `fonts.reown.com` stays blocked on purpose:
the modal falls back to the system font. No other new violations with the 2.23.10 build.

**Not tested here:** a real phone and a real wallet app (deep-link hand-off and the return to the browser). Ramit
tests on iPhone Safari and Android Chrome against staging.

## 30. Portfolio as cards: one figure, one bar, a card per holding (28 Nov 2026; asked by Ramit, built as a draft PR)

**Why.** Ramit asked for Portfolio to match board B4 of the design canvas, after the Indexes list (§26) and the Feed
(§28) moved to the visual direction. Portfolio was still the ledger table.

**What it shows now.**

- **Top, left:** "Your index tokens" as the one large figure (at NAV), with Unrealised and Realised P&L under it
  when the P&L indexer answers.
- **Top, right:** "Where it sits": one bar split by the value of each holding, a legend with percentages, then the
  USDC balance as "ready to invest" with **Buy an index**, the page's only signal button.
- **Holdings:** a card each, largest first: ticker, name and token count; the value and the NAV per token; P&L and
  cost; the basket bar (target weights, the same call the Indexes cards make); **Buy / Sell / Redeem**.
- **Yours** tag on an index whose creator is the connected wallet.

**New behaviour.** `/index/<address>?side=sell` and `?side=redeem` open the trade ticket on that tab
(`src/components/Trade.tsx`); any other value opens Buy as before. The holdings table's "No." and "Open" columns
are gone; the card's ticker links to the index.

**Changed figure.** The old strip led with Total (index tokens plus USDC). The large figure is now index tokens
only, with USDC shown beside it, as on the board. The sum of the two is no longer printed.

**Drawn on B4 but not built, because the app has no data for them** (a made-up value would be a false figure):

- the value chart and its 1W / 1M / All switch (no stored history of a wallet's value);
- the 24-hour lock bar on a first buy (the lock's end time is not read anywhere in the app);
- "Earned as a creator" (creator fee earnings are not read anywhere in the app).

**Kept word for word:** the note under the holdings on how values and P&L are worked out.

**Creator fees card with Claim (28 Nov, asked by Ramit).** The B4 board's "Earned as a creator" card is built:
what the wallet can claim now (Bankr's FeeSplitter `claimable`, read onchain for USDC and WETH), what each index it
created has earned and the creator's share of every buy and sell (Bankr's `/indexes/fees`, display only), a share
link, and one Claim step (`claim(token)`, or `claimMany(you, tokens)` when both currencies have fees). The claim
always targets the fixed `BANKR.feeSplitter`, never an address from the API (same rule as H-1), and is simulated
first like every write. Shown when the wallet created a listed index or has fees to claim. The holders' part of the
fee is not claimable: it stays in the basket and raises NAV.
## 31. Index page: price, the basket as a map, four facts, and a ticket you can tap (28 Nov 2026; asked by Ramit, built as a draft PR)

**Why.** Ramit asked for the index page to follow board B2 of the design canvas. A phone review the day before found
this page the worst one on mobile: 3.5 screens long, with the buy ticket 2.5 screens down behind the creator's
description, a stats strip, a table and a spec box.

**What it shows now.**

- **Top:** a back link, the ticker as the title, the name and stock count on one line, the NAV per token as the large
  figure with its 24h change.
- **What one token holds:** a map, a block per stock sized by its current share, largest first in two or three rows,
  each block with its ticker, share and price.
- **Four facts as large words:** the rebalancing rule, the fee, "Free" to redeem, and the dollars held in the basket
  with the contract link.
- **Folded away, closed by default:** the creator's description ("About this index"), and "Weights, prices and how
  it works" (the full table, the fee split, creator, contract, created date, 24h volume, Strength, and the rebalance
  note). Nothing was deleted; Volume and Strength moved from the stats strip into this fold.
- **Ticket:** four quick amounts ($25 / $50 / $100 / $250) under the amount; "Where it goes", the amount split across
  the basket at its current weights in dollars (labelled "about, before the fee"); the button reads
  "Buy $50 of COMPUTE" once an amount is in.

**Phone and tablet (under 961px).** The order becomes price and map, then the ticket, then the facts and folds, so
the ticket is about one screen down instead of two and a half. The pinned "Buy or sell" bar only shows while the
price and map are on screen.

**Price chart (added the same night, asked by Ramit).** Bankr's API has no history (its `/history`, `/chart`,
`/candles`, `/prices` and `/snapshots` paths all answer 404), but the chain does: `IndexLens.navUsdE18(vault)` asked
at a past block returns the NAV per token then. Checked for COMPUTE through `/api/rpc` and Base's public RPC, with
the same answers 1 hour, 1 day, 7 days and 14 days back (about 300 ms a read). The page draws that as a line with
two ranges: **Hourly** (one point an hour, last 48 hours) and **Daily** (one a day, up to 60 days, never before the
index was created). The points go out as one JSON-RPC batch; a point where the lens could not price the whole
basket is dropped, not guessed. The chart states its own low, high, first and last time and the move across it.

**24h change from NAV (decided by Ramit, 28 Nov).** Bankr's `change24hPct` follows the index token's own USD pool;
the page's price and chart are NAV per token, which comes from the stocks held. For COMPUTE the two read +2.6% and
+0.4% over the same day. Ramit chose to work the 24h change out from NAV ourselves, so the chip, the price and the
chart agree: `useNavChange24h` reads the lens now and at the block 24 hours ago. It is used on the index page and on
every card of the Indexes list, where "Biggest move" now sorts by it. An index with under a day of complete NAV
shows a dash. Bankr's `change24hPct` is no longer shown anywhere.

**Chart resolutions (asked by Ramit):** Hour (hourly points, 48 hours), Day (daily, up to 60 days) and Week (weekly,
up to 52 weeks), all NAV per token.

**Still open with Bankr:** whether the candle data their own app charts has a public endpoint.

**Kept unchanged:** every alert and notice (paused, stale prices, not stock-only, market closed), the ticket's
checks, steps, eligibility box and notes, and the Redeem-only fallbacks.

## 32. UI enhancements from Ramit's review of the previews (28 Nov 2026; asked by Ramit, built as a draft PR)

Eight fixes Ramit marked on screenshots of the previews. Each is small; they are recorded together.

1. **Distribution bars use greys and white, never ink, and print the weight.** The basket bar on index cards and
   Portfolio holdings, Portfolio's "where it sits" bar and legend, and Create's draft bar now run from a mid grey
   (largest) to white (smallest), with the ticker and its percentage in each segment that is wide enough. Ink stays
   for actions and selected states. The index page's basket map and the ticket's "where it goes" bar keep the
   black-to-white scale Ramit asked for the day before; they are a different picture on a different page.
2. **"Build your own" has one button**, "Build an index →", to a blank Create. "Start with Mag 7" is removed from
   the card: Create's first step already offers both Mag 7 presets, and two buttons made the card a choice before
   the user knew what they were choosing between.
3. **The index page's price is set in the text face**, not the dot-matrix one. The dot-matrix figure was hard to read
   at a glance, which is the one thing a price has to be. (The dot-matrix face remains on the ticket's amount field.)
4. **The chart shows a loading state when the resolution changes:** a pulsing dotted plot with "Loading hourly, last
   48 hours…", and placeholders in the axis row, so the box does not jump.
5. **The weights table no longer overflows its fold on a phone** (its width did not allow for the fold's margin).
6. **Feed lines can be read in full.** When "Source says" or "Our read" is cut at two lines, a "Read all" chip opens
   both; "Show less" closes them. The chip appears only when something is cut.
7. **Create's step tabs are one line each:** "1 · Basket", "2 · Rules", "3 · Review". The longer labels wrapped to two
   lines on a phone and sat out of line with the first.
8. **A disabled Next says why.** Above the pinned buttons on Create's steps 1 and 2: too few or too many stocks, a
   stock under 1%, weights not at 100%, no name, a ticker of the wrong shape, or a ticker that is taken.

## 33. Green and red for changes in value (28 Nov 2026; asked by Ramit, built as a draft PR)

**Why.** Ramit: as a financial app, a percentage increase should read green and a decrease red, in shades that fit
the theme and do not look abrupt. This reverses rule 4 of `design/DESIGN.md` ("no red or green"), which had marked
a fall with an ink-filled chip and a rise with an outlined one. People read colour for direction faster than a
fill style, and expect it in a finance product.

**What.** Two colours, used only for a change in value:

- `--gain` `#17794A` on `--gain-wash` `#EAF4EE`, and `--loss` `#B3372B` on `--loss-wash` `#F9ECE9`. Both are deep
  and a little muted, close to ink in weight, and 5:1 or better as text on paper, wash and their own tint.
- The chip keeps its shape, mono figures, ▲ / ▼ and sign, so colour is never the only cue.
- A change that rounds to 0.00% is a plain ink chip with no arrow (it used to count as a rise).

**Where.** The 24h chip on index cards and the index page, Portfolio's unrealised, realised and per-holding P&L,
and the move printed in the chart's header.

**Where not.** Buttons, tags, alerts, the blocked state, the chart line and every bar stay ink, grey and the signal
blue. "Cost vs NAV" in the ticket is a cost, not a change, and stays ink.

## 34. The price chart and the 24h change are read once for everyone, not once per browser (29 Nov 2026; asked by Ramit, built as a PR)

**Why.** Ramit: the chart loads fresh every time, which will not hold up as users grow. It did: each browser read
the chain itself, 49 past-block calls for the hourly chart (61 for daily, 53 for weekly) and two per index card for
the 24h chip, through `/api/rpc`, and kept the answer only in memory, so every visit and every reload paid again.
A thousand visitors meant a thousand copies of the same reads against one RPC key and a per-IP limit.

**What.** Two server routes whose answer is the same for every visitor, so the CDN keeps it:

- `GET /api/nav-history?address=&range=hours|days|weeks`: the chart's points. The index's creation time is looked up
  from Bankr's API on the server (kept a day per instance), not taken from the caller, so a made-up value cannot
  widen the read or split the cache. An address Bankr does not know gets a 404 before any chain read, so made-up
  addresses cost one API call each, not ~50 reads. Kept 10 minutes for hours,
  1 hour for days, 6 hours for weeks, each with a stale-while-revalidate window (30 minutes, 6 hours, 24 hours), so
  a visitor after the window still gets the old chart at once while a new one is read behind it.
- `GET /api/nav-change?addresses=`: the 24h change for a list of indexes (sorted and lowercase, so everyone shares
  one entry). Kept 10 minutes, stale up to 30.

Each instance also keeps the answer for 5 minutes per key (`memoBy`), so a burst that misses the CDN shares one
chain read. Both routes are rate-limited per IP like `/api/stats`, validate their parameters, and do not keep an
empty answer. The reads themselves moved to `src/lib/nav.ts`, shared by the routes and the browser.

**In the browser.** The hooks ask these routes first and read the chain themselves only if a route cannot answer
(local dev without the API, an outage). Answers stay in memory 30 minutes, so switching resolution and back, or
returning to the page, shows the chart without a loading state.

**The trade.** A chart can be up to 10 minutes behind (hours) or an hour behind (days). A point is one step apart,
so that is a fraction of a step. The large price on the page is still read live.

**Not done.** Storing points in Postgres. The CDN and the chain are enough until history is needed that the RPC
no longer serves (very old blocks) or the reads become slow; the route's shape would not change.

**Follow-up (29 Nov, security note on PR #50): `/api/nav-change` reads only Bankr stock indexes.** The route read two
NAVs for *any* address it was given, so one request with 40 made-up addresses cost about 81 calls on the paid
`RPC_URL` and missed every cache. Options weighed:

| Option | For | Against |
|---|---|---|
| **A. Keep Bankr's stock-index list per instance (10 min); drop unknown addresses before any read** | Junk costs nothing; the cache key is only known addresses, so junk can't make new entries | One Bankr API call per instance per 10 min; a brand-new index waits for a reload |
| B. Check each address onchain first (the hook's `poolsOf` reverts for non-vaults) | No dependency on Bankr's API | Still one RPC call per junk address |
| C. Rely on the WAF rule only | Nothing to build | Each allowed request can still cost ~81 RPC calls |

**Built: A.** An address not on the list reloads it at most once a minute, so a new index shows up within a minute.
If Bankr's API is down the route answers 503 and the browser falls back to its own reads, as before. The WAF rule
(60/min per IP) stays as the outer limit.

## 35. Product analytics: custom events on Vercel Web Analytics (28 Nov 2026; asked by Ramit, built as a draft PR)

**Prompt (Ramit):** custom events for product insights (user behaviour, usage patterns), like PostHog events, but on
Vercel.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. PostHog | Funnels, retention, session replay, person profiles | A new vendor and script host in the CSP; cookies and person profiles need a consent banner; more personal data than the campaign needs |
| **B. Vercel Web Analytics custom events** | Already the host; same-origin script (`/_vercel/insights/script.js`), so the CSP is unchanged; no cookies; included on Pro | Two properties per event on Pro (eight with Web Analytics Plus); no person-level funnels or replay |
| C. Our own events into the Neon database | Full control, joins with P&L | A new write API to secure and rate-limit; dashboards to build |

**Chosen (Ramit): B, then A as well (same day).** Ramit wants per-person funnels and behaviour across pages, which
Vercel's totals can't show, so the same events also go to PostHog (US cloud). As built:
1. `<Analytics />` in `src/main.tsx` counts page views, including the app's `pushState` navigation. `beforeSend`
   removes query strings (amounts from the Feed, share tags), keeping only the share channel (`?ref=x`).
2. `src/lib/analytics.ts` is the one catalogue (`EVENTS`) and the only caller of `track`. Each event lists its
   properties most important first; on Pro the first two are sent (`VITE_ANALYTICS_PROPS=8` after buying Web Analytics
   Plus). Values that look like an address, a hash or an email are dropped; dollar amounts are bucketed (`usdBucket`);
   failures become a category (`rejected`, `reverted`, `funds`, `network`, `chain`, `other`). Tracking never throws.
3. Every wallet action that runs through `useFlow` reports `<flow>_started`, `_completed`, and `_failed` (reason, step)
   or `_cancelled` (rejected in the wallet), for trade (buy/sell/redeem), create, the onchain redeem and the creator
   fee claim.
4. Behaviour events: wallet connected (connector, smart or plain account) and disconnected; eligibility confirmed and
   location blocked (country code); the trade tab and quick amounts; Create presets and steps reached; funding needed
   (USDC, ETH or both) and which funding link was used; shares (channel, kind); Feed tabs, moves clicked and rules
   changed.

**What it answers:** where people drop between connect → eligibility → funding → buy; how many first trades fail and
why; which wallets and how many smart accounts; Create completion by step; which Feed moves get used; whether shares
bring visitors (page views with `?ref=`).

5. **PostHog** (`src/lib/posthog.ts`, `posthog-js` 1.455.4) gets the same custom events plus page views and page
   leaves, for funnels, paths and heatmaps. Requests go to `/ingest` on our domain, which
   `vercel.json` forwards to PostHog US (`us.i.posthog.com`, `us-assets.i.posthog.com`), so the CSP stays `'self'` and ad
   blockers don't drop them. Autocapture is off (it would record element text, including amounts); heatmap click
   positions are on. Off when `VITE_POSTHOG_KEY` is unset.
6. **No consent popup (Ramit, 29 Nov: "I don't want a pop up which they accept for the cookies").** PostHog runs
   with `cookieless_mode: 'always'`: it never stores anything in the browser, and counts a visitor with a hash of
   IP, user agent and a daily salt computed on PostHog's servers. With nothing stored, no banner is needed.
   Trade-offs accepted: a visitor counts as one person per day per device (funnels within a visit or a day work;
   across days or devices they don't), no session replay, no wallet linking. If those are wanted later, they need
   the consent bar back (option kept in git history: commit `ff4ece2`).

**Privacy:** no wallet addresses, transaction hashes, emails or exact amounts; no cookies or browser storage. Page paths include index
contract addresses (public contracts, not people). `/disclosures` → Data says so.

**Update, 7 Dec (asked by Ramit): country from Vercel.** PostHog showed no country on any page view (0 of 1,109 in 14
days): in cookieless mode PostHog strips the IP before its GeoIP lookup runs (PostHog docs, "Controlling data
storage"), so it never sets one. Every event now gets `$geoip_country_code` and `$geoip_country_name` from the
country our middleware already takes from Vercel's IP geolocation for the eligibility gate (`geoAnalyticsProps` in
`src/lib/geo.ts`, added in `before_send`). Country only: no IP, no region. Options weighed: drop cookieless mode
(PostHog would geolocate, but needs a consent banner, which Ramit ruled out) vs pass Vercel's country (chosen). Session
replay stays off, for the same no-storage reason.

## 36. Header: the logo mark, a lighter wallet button on phones, a short status line (29 Nov 2026; asked by Ramit)

**Why.** Ramit, on the phone header: "this looks odd". Two black blocks of the same weight (the INPHINITY box and
Connect wallet) sat side by side, with a two-line uppercase status under them.

**What.**
- The brand is a wordmark: "Inphinity" in the text face, ending in the logo's blue square as its full stop. A first
  try put the "IN." mark beside the name; Ramit found it odd too (at 28px the dotted letters blur to a grey tile, and
  "IN." next to "Inphinity" reads as a stutter). The full mark stays as the app icon.
- On a phone, Connect wallet is outlined, not filled, and 40px tall, so the name and the button no longer compete.
  Desktop keeps the filled button.
- The market status gets a round dot (green when the US market is open, hollow when closed). On a phone it is one
  short sentence-case line ("US market closed · redeem anytime", or "· 2 of 5 paused"); the full sentence is its
  tooltip. Desktop keeps the full line.

## 37. Feed freshness: "checked" vs "new stories" (28 Nov 2026; asked by Ramit after a stale-feed investigation)

**Why.** On 28 Nov the Feed showed "Updated 2 days ago. The news may be out of date" on both hosts. The sources were
fine; there was simply almost no news (Thanksgiving week: no SEC filings in 72 h, one off-theme Meta post since the
last stored story). The banner read `updatedAt`, which only moves when a story is stored, so a quiet spell and a
broken job looked the same, to users and to us.

**Options weighed.**
- A. Keep the 24 h rule on `updatedAt`. Simple, but cries wolf every quiet weekend and can't spot a broken job sooner.
- B. Write `stories.json` on every run so `updatedAt` means "last run". One more Blob write per run, and it loses
  "when did a story last arrive", which the picks cache also keys on.
- C. **Chosen:** keep `updatedAt` as is; the job also records `lastRunErrors` and `failingSince` in `feed/state.json`
  (next to the existing `lastRunAt`), and `/api/feed` reads that file too and returns the three fields.

**What the Feed shows** (`feedFreshness` in `src/lib/feed-order.ts`):
- Job healthy: "Checked 10 minutes ago · newest story 3 hours ago", or "· no new stories since 26 Nov" after 24 h
  without one (newest = latest `ingestedAt` among the stories). No banner.
- Banner when the last run is over an hour old ("News checks have stopped, so new stories may be missing.") or
  every run for over an hour reported errors ("News checks have hit errors for 4 hours, so some new stories may be
  missing."). One bad run (a feed blip) does not raise it.
- Without the job fields (an older API, or `state.json` can't be read): the old rule.

**Notes.** Any run error counts, including one newsroom feed being down: if a feed stays down for over an hour the
banner shows, which is true (that source's stories are missing). Error messages stay in the server log; the API
returns counts and times only.

## 38. Link previews: a share image, a title per page, and index-specific previews for crawlers (29 Nov 2026; asked by Ramit)

**Why.** The pre-launch review found every shared link unfurled as the same text-only card (`twitter:card` `summary`,
no `og:image`) and every page had the same browser title. Build in public is a quarter of the campaign score, and
shared trade and create posts link to index pages.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. One static image and tags in `index.html` | Simple; every link gets a large card | Every index link looks the same |
| **B. A plus index-specific tags for crawlers from `middleware.ts`** | A shared index link names the index and its stocks; no new service | One Bankr API call per crawler visit (cached an hour at the CDN) |
| C. A generated image per index (`@vercel/og`) | Richest card (live basket bar) | A new runtime dependency and function on the launch path; more to test |

**Chosen: B.** As built:
1. `public/og.png` (1200×630, the ledger design: wordmark, tagline, a basket bar, "inphinity.trade", "Not available
   to US persons · Not an offer"), rendered from `design/og-card.html`. `index.html` has the full Open Graph and
   Twitter tags with `summary_large_image`; images point at `https://www.inphinity.trade/og.png` because the apex
   308-redirects and some crawlers don't follow that for images.
2. `middleware.ts` answers link-preview crawlers (X, Farcaster, Telegram, Slack, Discord, WhatsApp, LinkedIn…, by
   user agent) on `/index/<address>` with a small page whose tags say e.g. "MAG7: an index of 7 tokenized stocks on
   Base" and list the tickers, plus the availability notice. People never get it. If Bankr is slow (2.5 s timeout),
   down, or the address is unknown, the normal page with the site-wide tags is served.
3. `document.title` per page ("Feed · Inphinity", "MAG7 · Inphinity").
4. The middleware no longer runs on `/ingest` (PostHog forwarding) or `/og.png`.

C stays an option after launch if per-index images are worth it.

**Update (29 Nov, Ramit): no availability notice in what gets shared.** The posts the app prefills for X and Farcaster
(after a trade, and from the creator-fees card), the link card's text and `og.png` no longer say "Not available in the
US or the UK" / "Not available to US persons". Ramit's call: it reads badly in a post and adds nothing there. The
notice stays everywhere in the app (header line, the location gate before Buy and Create, Disclosures, the Feed
footer) and in the search-engine `description`; buying and creating are still blocked in the US, the UK and
sanctioned places (`src/lib/geo.ts`). The posts still carry no prices, returns or endorsement.

## 39. A one-time notice on phones: best on desktop for now (29 Nov 2026; asked by Ramit)

**Why.** Most visitors will not read the launch thread that says mobile is still coming. A notice on the site
catches everyone the post misses.

**What.** On screens 760px wide or narrower, a small card at the bottom of the screen over a light scrim: "Best on
desktop, for now" and "Inphinity works best on desktop right now. Mobile app is on the way." (Ramit's wording), with one button,
**Continue anyway**. Continue, a tap on the scrim, or Escape closes it. It is remembered per browser
(`localStorage`, key `inphinity.mobile-notice.v1`), so it shows once, not on every visit or page. Nothing is blocked:
the whole app stays usable on a phone. Wider screens never see it.

**Not done.** No analytics event for it (Ramit can ask for one), and no "open on desktop" link or email-me option.

## 40. Plain transactions only, with our own gas limit (29 Nov 2026; asked by Ramit)

**Why.** Two findings from the pre-launch check, both on wallets that batch (EIP-5792 `wallet_sendCalls`), such as a
MetaMask EIP-7702 account:
- **Gas.** A batch's gas limit is the wallet's call; EIP-5792 calls have no `gas` field. A COMPUTE sell on 28 Nov
  (approve + Permit2 + sell) got 2,582,386 and needed 2,630,685, so it reverted. A buy or sell is several calls deep
  (router → pool manager → Bankr's hook → each stock) and each call passes on only 63/64 of its gas, so a limit sized
  from gas used plus a small margin falls short. MAG7 buys need ~3.9M.
- **Attribution.** The Builder Code went in the batch's `dataSuffix` capability with `optional: true`. MetaMask
  drops it, so batched trades never counted on Base's dashboard. Plain transactions carry it at the end of calldata.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Keep batching; batch only for wallets that list `dataSuffix` | One confirmation where it works | Gas is still the wallet's call; depends on what each wallet advertises |
| **B. Plain transactions for everyone, gas = our estimate + 35%** | Code always at the end of calldata; the app sizes every limit | Up to three confirmations (approve, allow router, trade) instead of one |
| C. B plus an unlimited Permit2 approval | Most trades one confirmation | Changes the exact-amount approval policy; Ramit to decide later |

**Chosen: B** (Ramit: "skip the batching for now… use 30–40% more gas as a limit"). As built:
1. `useTx` (`src/lib/tx.tsx`): `batching` is `false`, so Trade and Create always take their step-by-step path.
   `writeBatch` and `canBatch` stay for later.
2. `write` estimates with `estimateContractGas` (with the Builder Code suffix) and `writeRaw` with `estimateGas`, after
   the existing simulation, and send `gas: withGasBuffer(estimate)` (`GAS_BUFFER_PCT` = 35 in `src/lib/funding.ts`).
   Each step is estimated just before its wallet prompt, after the previous step confirmed. Unused gas isn't charged.
3. The ETH check (`gasUnits`, `ethNeeded`) uses measured trade gas (~560k per stock, was 180k) and the buffered
   limit, since a wallet checks the balance against the limit.

**Notes.** Coinbase Smart Wallet now also gets plain transactions. It turns each into a user operation, with our
suffix inside the call rather than at the end of the user operation's `callData`; whether Base counts those is not
confirmed. If not, bring back batching for wallets that support `dataSuffix` (option A) for it only.

## 41. WalletConnect on phones: a fresh relay socket after the wallet app (29 Nov 2026; reported by Ramit, built as a draft PR)

**Report (Ramit, Rainbow in a phone browser):** the approval goes through in Rainbow, then the buy never shows in
Rainbow. The app sits on "Confirm in your wallet…" and taps do nothing; after a 4–5 minute pause it works.

**Root cause (read from `@walletconnect/core` 2.23.10, reproduced against live staging):**
- Nothing on the page opens Rainbow for a transaction. ConnectKit deep-links only at connect time, and WalletConnect's
  own request deep link needs `WALLETCONNECT_DEEPLINK_CHOICE`, which only Reown's modal sets. Every request reaches
  the wallet over the relay WebSocket.
- While the user is in the wallet app, the phone suspends the browser page and the relay socket can die without a
  `close` event. WalletConnect counts the relay as connected while `readyState === 1`, and its stall check
  (`pingTimeout` → `socket.terminate()`) only works in Node: a browser WebSocket has no `terminate()`. Nothing in
  2.23.10 listens for `visibilitychange` either.
- So the second request goes into a dead socket. By the code, the publish times out after 15 s, retries on the same
  socket and gives up at 60 s; the flow's one-click lock is held meanwhile, so taps do nothing. A retry goes into
  the same dead socket. Once the browser finally drops it, WalletConnect reconnects and a fresh try works. That
  probably explains the pause Ramit saw; the harness below watched 45 s, not the full 4–5 minutes.
- The first step works because it's sent right after a tap while the page is in the foreground and the socket is
  alive.

**Reproduction (`scratchpad` harness, not committed).** iPhone 14 emulation on `base.inphinity.trade`, connected
through ConnectKit → Other → Rainbow to a test wallet (WalletConnect `sign-client` in a second tab) that claims
Uniswap's v4 PoolManager (a contract with no key, holding USDC and ETH so Buy enables), records requests and rejects
them. Nothing is signed. The page's relay socket goes through Playwright's `routeWebSocket` so it can be held open
while traffic is dropped, which is what a dead socket looks like to the page. Then the page is hidden for 5 s and Buy
is tapped:

| Build | Socket | Buy's `eth_sendTransaction` at the wallet |
|---|---|---|
| Staging (current) | healthy | ~1 s after the tap |
| Staging (current) | dead while hidden | **none within 45 s**; button stuck on "Confirm in your wallet… (1 of 3)" |
| This branch | dead while hidden | 2.8 s after the tap (socket restarted on return) |

**Options weighed:**

| Option | For | Against |
|---|---|---|
| **A. Restart the relay transport when the page returns after ≥2 s hidden, and make every wallet request wait for it** | Fixes the dead socket where it happens; also gets the wallet's answer to the last request (the approve hash) delivered at once | Reaches one level into WalletConnect's provider (`signer.client.core.relayer.restartTransport`, a typed public method) |
| B. Pause before each later step and wait for a tap | The request goes out while the user is looking at the page | An extra tap per step. Doesn't revive the socket, and the approve's answer can still be stuck |
| C. Upgrade WalletConnect | — | 2.23.10 is already the override (§29); no release adds browser stall detection |

**Chosen: A.** `src/lib/relay-wake.ts` (pure, unit-tested) tracks hidden → visible. On a return after ≥2 s it calls
`restartTransport()` on the connected WalletConnect provider's relayer: a new socket resubscribes, and the relay
redelivers anything un-acked. `useRelayWake()` (mounted in `App`) feeds it `visibilitychange` and the connector, only
when `connector.type === 'walletConnect'`. `useTx`'s `onBase`, which runs before every wallet request including the
chain switch, awaits `relayWake.ready()`. A failed restart (offline) is logged and the request goes ahead as before.
Injected wallets and Coinbase Wallet are untouched.

**Not tested here:** a real iPhone with Rainbow. Ramit retries approve → buy on the staging preview.

**Update, same day: the wallet side (Rainbow).** Ramit then saw the buy reach Rainbow: the push notification arrived.
But opening Rainbow (from the notification or by hand) showed no sheet. MetaMask showed it when opened by hand.
Read from Rainbow's source (`rainbow-me/rainbow`, `develop`):
- `src/notifications/NotificationsHandler.tsx`: a WalletConnect notification tap only logs; it doesn't fetch the
  request.
- `src/features/wallet-connect/handlers/onSessionRequest.ts`: the confirm sheet opens only from a live
  `session_request` event on Rainbow's own relay socket. `walletConnectRequestsStore.ts` dedupes by request id only
  (ids are unique, so not the cause).
- `package.json`: `@walletconnect/core` 2.17.0. `services/client.ts` and the handlers have no foreground reconnect,
  and WalletConnect core has no React Native app-state handling.

So Rainbow likely has the same dead-socket problem as the page did. It was in the background for a few seconds
after the approval, so its socket comes back dead. The relay sends the push because Rainbow isn't connected, but
the request only arrives once the phone drops the socket, minutes later. The approval worked because Rainbow had
been closed long enough to start with a fresh socket. This is inferred from the code; not run on a phone.

The app can't fix Rainbow. What it does now: **a hint under any wallet step that has waited 20 s on a WalletConnect
wallet** (`WalletWaitHint` in `src/components/Flow.tsx`, every flow that uses `<Stepper>`). It says "Not seeing it
in Rainbow? Close Rainbow fully (swipe it away) and open it again: the request waits there for up to 15 minutes. Open
the app itself, not the notification." The wallet's name comes from the WalletConnect session (`peerName`, leading
emoji dropped). Event `wallet_wait_hint_shown` (`wallet`: the app's name) counts how often people get stuck. There
is deliberately no "send again" button: the first request can still turn up, and confirming both would trade twice.

**Shipping note.** #62 was merged before this update was pushed, so the hint ships in its own PR; the relay restart
went live on production with #62 (deployment `65784b4`, 29 Nov).

**Open for Ramit:** (1) confirm that force-quitting Rainbow and reopening it shows the waiting buy; (2) whether to
cut confirmations per buy, through a larger or unlimited Permit2 approval (§40 option C) or a Permit2 signature
instead of the "Allow the router" transaction; (3) whether to report the bug to Rainbow (draft on request).

## 42. Faster index pages: Bankr's answers through our CDN, and the chart starts at once (29 Nov 2026; asked by Ramit)

**Why.** Ramit saw the 3M page take 4–5 s to show its price chart. Measured on production from a US datacenter:
the chart drew at 2.7 s (first visit) and 1.9 s (repeat). Our own routes answered in 0.1–0.5 s; the time was a
chain of waits in the browser. The app code (2 MB) loaded, then Bankr's API answered the index details (0.6–0.75 s
from the US, more from India) and only then did the chart ask for its history. Every page also asked Bankr for the
index list, and the home page asked for each card's details, all straight from the browser to Bankr.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| **A. Start the chart and 24h change at once, alongside Bankr's details** | Removes one full wait on the index page; tiny change | Bankr's own latency is still on the path |
| **B. Bankr's index list and details through our CDN-cached routes** | Visitors get them from Vercel's nearest edge; every page that lists indexes speeds up | Status and NAV from Bankr can be up to ~1 min old (was 30 s) |
| C. Split the 2 MB app | Faster first load, mostly on phones | Bigger change; later |

**Chosen: A and B** (Ramit). As built:
1. `api/indexes.ts` (the stock index list) and `api/index-detail.ts` (one index) call Bankr and answer with
   `BANKR_EDGE_CACHE` (`public, s-maxage=15, stale-while-revalidate=45`, in `src/lib/bankr.ts`), plus a 10 s
   per-instance memo. Bankr's 404 stays a 404 (cached a minute); other failures are an uncached 502. 120 requests
   per minute per IP, like the other public routes.
2. The browser asks those routes first (`viaEdge` in `src/hooks/bankr.ts`) and falls back to Bankr directly when a
   route can't answer (local dev, an outage). Every `['bankr', 'index', address]` query (index page, home cards,
   Feed baskets, Portfolio NAV fallback) uses the same fetch.
3. `usePrefetchIndexPage` starts the hourly chart and the 24h change as the index page opens, from the cached routes
   only, so an address that isn't an index costs no chain reads. The chart's own queries share the keys.
4. A 404 for an index is not retried (it was retried three times, ~8 s before "not found").

**Freshness.** Bankr's status (e.g. buys paused) and NAV can be up to about a minute old instead of 30 s. Trades are
simulated against the chain before the wallet opens, so a stale status never sends a bad trade; the chart and the
24h change already came from our cache (DECISIONS §34).

## 43. Create: explain the wallet's "high-risk approval" before it opens (29 Nov 2026; asked by Ramit)

**Why.** Creating an index starts with `USDC.approve(Bankr IndexFactory 0x49a3…46eB, first buy + ~1.2 USDC)`, built
by Bankr's `build-create` and checked by `src/lib/create-check.ts`. MetaMask, through Blockaid, shows it as
"High-risk approval: an address flagged by security partners" (seen again by Ramit on 29 Nov, 106.2 USDC for a $105
first buy). Every Bankr index is created through this factory from the creator's own wallet, Bankr's own app
included, so Inphinity can't route around it; only Bankr can ask Blockaid to review the address.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Wait for Bankr and Blockaid before launching | No scary prompt | Out of our hands, could take days; buys and sells are unaffected anyway |
| B1. An inline note on the review step | Ships now; always visible | Easy to miss among the review rows (Ramit: "it's not visible") |
| **B2. A modal on the Create click, before the wallet opens** | Can't be missed; one deliberate "Continue to wallet" | One more click per create |
| C. Approve through Permit2 instead | Wallets trust Permit2 | Unknown whether Bankr's API offers it or whether the Permit2 step is flagged too; untested |

**Chosen: B2, and Ramit asks Bankr about the Blockaid listing.** Ramit first saw B1 and asked for something more
prominent. `src/components/ApprovalNotice.tsx` opens on "Create … onchain": it names the spender (Bankr's
IndexFactory, short address with the full one on hover), the amount (the first buy plus about $1.20 that Bankr locks
in every new index) and what the app checks. It says what the address is and does not claim the warning is wrong.
"Continue to wallet" (focused) starts the flow; Cancel, the scrim and Escape close it without calling Bankr. It shows
on every create (a real-money step) and stores nothing. Centred on desktop, a bottom sheet on phones, in the phone
notice's card style.

**Also in this change: a real `robots.txt`.** `/robots.txt` was answered by the app's HTML page. Link-preview crawlers
such as X's read robots.txt first; it now allows everything except `/api/` and `/ingest/`. Ramit saw a 3M share link
(`?ref=x-fees`) not unfurl on X on 29 Nov, while the crawler page and `og.png` were correct; X also caches each URL's
card, so a link it fetched before the previews went live can keep its old result for a while.

## 44. Public analytics at analytics.inphinity.trade, and a record of creates, redeems and claims (30 Nov 2026; asked by Ramit)

**Why.** After the launch Ramit had no product database to analyse what people do: PostHog has page and flow events but,
by design, no wallets or transactions (DECISIONS §35), and the P&L indexer (§27) records only buys and sells, because
Bankr's swap feed doesn't list creates, redeems or fee claims and the public RPC refuses `eth_getLogs`. He asked for our
own dashboard, built on our tables, at `analytics.inphinity.trade`, public with totals only.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. PostHog data warehouse on our Postgres | Funnels next to onchain tables; nothing to host | Ramit wanted our own page; a public PostHog dashboard shows PostHog's look and more than totals |
| B. Metabase on a read-only role | Flexible ad-hoc queries | Another service to run or pay for; not a public page |
| **C. Our own page and API on the tables we already have, plus a verified record of creates, redeems and claims** | Public build-in-public link; same app, same deploy; numbers from the chain | We maintain the queries |
| D. A paid RPC key so the indexer also reads creates, redeems and claims from logs | Covers the whole Bankr market | A paid key; not needed for Inphinity's own numbers |

**Chosen: C** (Ramit: public; then, for his own use, also the daily table and the top 10 wallets). As built:
1. `app_activity` (`server/db.ts`): one row per create, redeem or fee claim the app completed. `useFlow` posts the kind
   and the last transaction hash to `POST /api/activity` (`src/lib/activity.ts`, fire and forget; our own API, not an
   analytics provider). The server stores it only after checking the chain (`server/activity.ts`): the transaction
   succeeded and carries the Builder Code anywhere in its calldata (MetaMask's delegation wrapper and smart accounts
   included); a create has Bankr's `IndexCreated` (index and creator from the event, value = the USDC the creator paid);
   a redeem burned shares of a contract Bankr lists as an index (value = shares × onchain NAV the block before); a claim
   paid out from the FeeSplitter (USDC only; WETH not valued). Keyed by hash, so a retry stores nothing new. Anyone can
   post any hash; only real Inphinity actions are stored.
2. `GET /api/analytics` (`server/queries.ts` `analytics()`): Inphinity vs all Bankr stock indexes (trades, wallets,
   volume), the last 30 UTC days, per index (with the part through Inphinity), creates, redeems and claims, and the
   indexes created on Inphinity, and the top 10 wallets by volume through Inphinity. CDN 5 minutes, instance 1 minute.
3. `src/pages/Analytics.tsx`: tiles, two single-series daily bar charts (Inphinity volume, Inphinity trades) with a
   hover/focus readout and a table view each, the per-index table and the created list. Shown for every path when the
   host starts with `analytics.`, and at `/analytics` on the app; app links on the analytics host open inphinity.trade.
4. **Daily table and top 10 wallets** (Ramit, 30 Nov: "for myself only… keep it open"): a visible daily table through
   Inphinity (trades, volume, wallets, all Bankr for comparison) and the top 10 wallets by Inphinity volume (short
   address linking to Basescan, trades, volume, last trade), each with a CSV download built in the browser. Wallet
   addresses are public chain data, but this does put the biggest users' addresses on a public page; if that should
   change, the table can move behind a password without touching the rest.

**Notes.** "Volume through Inphinity" counts buys and sells with the Builder Code, creation first buys included (the
indexer already counts them as trades). Creates, redeems and claims start counting when this ships; past ones can be
added by posting their hashes (they are verified the same way). The host needs `analytics.inphinity.trade` added in
Vercel → Settings → Domains (Ramit).

## 48. OneDollarStats page-view and event counts (30 Nov 2026; asked by Ramit)

**Why.** Ramit wants OneDollarStats' simple dashboard (visitors, pages, referrers, UTM, events) alongside Vercel Web
Analytics and PostHog.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Their `<script defer src="https://assets.onedollarstats.com/stonks.js">` tag, as their setup page shows | Copy and paste | Our CSP is `script-src 'self'`: it would need an outside script host, loading unpinned code we can't review |
| **B. Their npm package (`onedollarstats`), bundled** | Same tracker and collector; the code is pinned and was read before adding it; CSP only needs the collector | One more dependency to update by hand |

**Chosen: B**, pinned exactly at 0.0.25 (12 Nov; 0.0.27 was a week old). Read before adding it: no cookies,
localStorage or sessionStorage (so no consent banner, Ramit's rule); it sends the page URL without query string or hash,
an external referrer, UTM tags and the properties we pass, to `https://collector.onedollarstats.com/events` by image
beacon, then sendBeacon or fetch; it skips localhost and automated browsers; it follows pushState for page views.
- `src/lib/onedollarstats.ts`: `startOneDollarStats()` (autocollect page views) and `oneDollarEvent()`; `main.tsx`
  starts it and adds it to the same sender as Vercel and PostHog, so custom events carry the same cleaned properties
  (`clean`: no wallet address, transaction hash or exact amount), as strings (`toStringProps`).
- `vercel.json` CSP: the collector in `connect-src` and `img-src` (test in `csp.test.ts`).
- Disclosures: the privacy paragraph names OneDollarStats.

**Ramit's side:** the OneDollarStats project must be for `inphinity.trade` (events are filed by hostname; the app runs
on `www.inphinity.trade`), not the `gg.com` project in his screenshot.

**Update, 7 Dec (asked by Ramit: the dashboard showed no events after #67 shipped).** The tracker was live and
sending page views (checked in Chromium on production, request intercepted), but it files events under the page's
hostname, `www.inphinity.trade`, and the dashboard's site is `inphinity.trade`. Production now passes
`hostname: 'inphinity.trade'` (`oneDollarHostname`); staging and previews keep their own hostname, so test visits don't
land in the production numbers. Options weighed: rename the site in the dashboard to www (works, but the canonical
name in links and posts is `inphinity.trade`) vs set the hostname in code (chosen).

## 49. First growth campaign on Gifted Stock, verified by our own endpoint (2 Dec 2026; asked by Ramit)

**Why.** Ramit wants a first campaign that brings social traction and gets people to make at least one trade on an
Inphinity index. Gifted Stock (giftedstock.com) runs partner campaigns on Base: a project sets tasks, funds
mystery boxes of tokenized stock ($1 premium, $0.10 normal, $10 minimum) and participants join with a free signature;
a raffle draws winners at the end. Its 22 finished campaigns: raffles drew the most people (Checkpoint Exchange's
"trade and earn", 250 premium boxes with a trading task: 279 participants; Gifted Stock's own 50-box launch: 183),
first-come ones fill fast and stop.

**What Gifted Stock can check:** visit a link, hold a token/NFT, open boxes, trade on *its* Swap tab, a wallet list,
or a **Partner API task** (our endpoint answers done / not done for a wallet; Zealy's format, HMAC-signed). It can't
verify an X follow or repost for partners, so social tasks are "visit a link" (unverified) and the onchain task is
ours.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Social-only tasks (visit our X post, follow) | Simple | Not verified; no trades |
| B. Gifted Stock's own `swap_volume` task | Built in | Counts trades on *their* Swap tab, not on Inphinity |
| **C. Social link tasks + our Partner API task "bought an Inphinity index"** | Verifies the trade we want, from our indexer (Builder Code) | We run an endpoint; a fresh buy can take up to ~15 min to count |

**Chosen: C.** `POST /api/campaign-check` (server/campaign-check.ts): 200 when the wallet (from Transfer logs, so smart
wallets count) has a buy of a Bankr stock index carrying our Builder Code, at or after `?since=` and worth at least
`?minUsd=` (default 1), else 400 with a one-line message. With `GIFTEDSTOCK_TASK_KEY` set in Vercel (the same key
saved in the task), unsigned or forged calls get 401 (Gifted Stock shows "API did not answer", not a failed task);
signatures expire after 5 minutes. A miss starts a background sync so a new buy counts sooner. The answer reveals
only whether a wallet bought, which is public onchain anyway, and Gifted Stock makes the participant sign before it
calls us.

**Update, 3 Dec (asked by Ramit after a test wallet failed its first Verify).** A buy at 16:03:30 UTC reached the
database at 16:05:01, so a Verify in between answered "not yet… up to 15 minutes". A miss now catches the indexer up
*before* answering: it syncs if the last round is more than 5 s old (instead of 60 s), for up to ~4 s inline (the
whole wait is capped at 6 s, under Gifted Stock's 10 s timeout), then looks again; what's still pending keeps syncing
for 20 s in the background. A buy made a few seconds earlier usually passes on the first press; otherwise a second
press a minute later does. The message now says "Bought just now? Wait a minute, then verify again." Options weighed:
a shorter cron (every minute: more RPC load all day, still a gap) vs reading the chain live per call (`eth_getLogs` per
wallet, slow and refused by our RPC proxy) vs this (load only when someone verifies). Chosen: this.

**Update, 10 Dec (asked by Ramit): the second campaign leaves out the first one's winners.** Ramit is running the
campaign again (10 days, 50 winners), and wallets that already won a prize can't take part. Options weighed:
- (a) only wallets whose first-ever Inphinity buy falls in the new campaign: automatic, but also shuts out earlier participants who didn't win;
- (b) only past winners: needs Gifted Stock's winner list;
- (c) both as settings.

Ramit chose (b). As built:
- The task URL takes `?exclude=<list>`, naming a list in `server/campaign-lists.ts` (`winners-2026-12`, lowercase addresses from Gifted Stock's results; public onchain, and the repo is private).
- A wallet on the list gets 400 "This wallet won a prize in an earlier Inphinity campaign, so it can't take part in this one", answered before any database work.
- Everyone else is checked as before.
- A list name that doesn't exist is a 500 (a misconfigured task), never a failed task.
- The new campaign's task URL also sets `?since=` to its start, so only buys made during it count.
- **Round 2:** Ramit, 11 Dec IST.
  - Same assets and tasks as round 1 (qgkl7: 3 Dec 15:51 to 10 Dec 15:11 UTC, 25 premium boxes by raffle, 30 joined, 25 won), but **100 normal boxes ($0.10 each, $10 in all), 50 winners with 2 each, over 10 days** (11 Dec 00:00 to 21 Dec 00:00 IST). Ramit first set 10 premium boxes, then switched to more winners for the same spend.
  - The description says it's for everyone who missed round 1.
  - Task URL: `?since=2026-12-10&exclude=winners-2026-12`, as saved in Gifted Stock, so buys count from 10 Dec 00:00 UTC.

**Update, 11 Dec (Ramit, after feedback): no exclusion; everyone needs one new buy.** Feedback on round 2 was that
excluding earlier participants is something we shouldn't do. Ramit asked for:
- earlier participants, round 1 winners included, eligible again;
- every one of them making a trade during the new campaign;
- no change to the endpoint saved in Gifted Stock.

As built:
- **Rules instead of lists.** `server/campaign-lists.ts` holds named rules (`CAMPAIGN_RULES`), and the task URL's `?exclude=<name>` picks one.
- **`winners-2026-12` keeps its name** (round 2's saved URL uses it) but excludes nobody now.
- **Buys count from the saved URL's `since=2026-12-10` (00:00 UTC)**, Ramit's choice: anyone with a buy through Inphinity since then passes, including round 1 buys made that day.
  - A stricter start (round 1's close, 15:11 UTC) was considered and dropped to keep it simple.
  - A rule can still set `countsFrom` for a later campaign; a later `since` in a URL still wins.
  - The "not yet" message names the time when a start isn't midnight.

## 50. Recurring buys: one approval flow for every wallet, run by Inphinity's keeper through a relay (26 Nov 2026, v2 12 Dec; decided by Ramit)

**Prompt (Ramit):** recurring buys of an index (daily, weekly, monthly), like a SIP, working with any browser wallet;
for Coinbase Smart Wallet use what that wallet offers (spend permissions), and show that flow in the launch video.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Spend permissions only (Coinbase's Spend Permission Manager) | The wallet itself enforces "this much per period, until I revoke" and shows it clearly; Base's own docs build scheduled charges on it; no transaction to set up | Only Coinbase Smart Wallet / Base Account: the manager works by being an owner of the smart wallet, so MetaMask, Rabby and other wallets can't use it |
| B. A capped USDC approval to our contract plus a plan saved in it | Works with every wallet, including Coinbase Smart Wallet | The wallet only shows "approve up to N USDC"; the per-period rule lives in our contract, so users trust our code |
| **C. Both, one contract** | Every wallet works (B); Coinbase Smart Wallet gets the wallet-enforced flow (A) for the video | Two setup flows to test |
| D. Validity Transactions alone | New Base feature (Cobalt, live 30 Sep) | Each one lives at most 60 seconds and needs a raw signed transaction, so it can't hold a weekly schedule or come from a browser wallet; useful later as a guard in the scheduler only |
| E. Our server pulls USDC and buys | Simplest | Custody of user funds; a leaked key drains everyone |

**Chosen (Ramit): C.** As built:
1. `contracts/RecurringBuy.sol`, no owner, admin, fee or upgrade. Anyone may trigger a due buy; it can only buy what
   the user set up, for the amount they set, into their own wallet. Price floor: the index's onchain NAV (IndexLens)
   less the plan's cost cap (default: the index fee plus 1.5%, as on Buy). It never keeps funds between calls.
2. **Approval plans (any wallet):** approve USDC for the next 30 daily, 12 weekly or 6 monthly buys, then
   `createPlan`. The contract allows one buy per period; missed periods are skipped, never doubled; cancel any time.
3. **Spend permissions (Coinbase Smart Wallet, detected as the Coinbase connector plus EIP-5792 batching):** the
   user signs one permission (no transaction) whose `extraData` carries the index and the cost cap, so neither can be
   changed by whoever triggers the buy. `/api/recurring` checks location, terms, smart wallet and signature and stores
   it; the wallet's manager enforces the amount, the period, the end and a revoke.
4. **Scheduler:** `/api/cron/recurring` every 15 minutes simulates each due buy for free and sends the ones that pass
   from a key that only pays gas, with the Builder Code. A paused stock or a stale price makes the simulation fail, so
   nothing is sent and the next run retries.
5. Both flows offer "first buy now" from the user's wallet, so the setup ends with a real buy.

**Limits and follow-ups:** the stored permissions are one Blob document (fine at this size; per-item keys if it
grows). Validity Transactions as a last guard in the scheduler (Base predicates on the B20 pause flag) are a
follow-up. The first-time signature from a real Coinbase Smart Wallet, especially one not deployed yet (ERC-6492), is
tested with a real wallet on staging before production. Deploy needs Ramit's go and signature.

**Update, 9 Dec (asked by Ramit): brought up to date with `main` to merge.** Renumbered from §26 (taken on `main` by
"Indexes as cards") to §50. Two changes so it follows `main`'s rules: (1) Coinbase Smart Wallet is now detected from
the wallet itself (`wallet_getCapabilities` reports atomic batching on Base), because `useTx().batching` is always off
since §40 and would have hidden the spend-permission flow; (2) the scheduler sends each buy with our own gas limit,
the estimate with the Builder Code + 35% (§40), not the library's default. Every user-side step already goes through
`useTx().write`, so it gets plain transactions, simulation first, the Builder Code and the gas buffer. Nothing shows in
the app and the cron does nothing until `RecurringBuy` is deployed and its address set.

**Update, 9 Dec (asked by Ramit): the buy proves delivery to the buyer's wallet.** Each buy is one atomic transaction
that now checks, end to end, before it can succeed: (1) the router took exactly the buy's USDC (`UsdcMismatch`);
(2) at least the price floor in index tokens arrived (`TooLittleOut`, as before); (3) the buyer's own wallet balance
went up by at least the floor, measured on the wallet after the transfer (`NotDelivered`); (4) nothing stays in the
contract and the USDC approval is reset to zero (`Leftover`). Any miss reverts the whole transaction, so the user's
USDC never leaves. Options weighed: trust the router's `amountOutMinimum` alone (doesn't see where tokens end up) vs
also measure the recipient (chosen; ~2 extra balance reads per buy).

**Update, 10 Dec (asked by Ramit, from the security review): three hardening changes.** (1) **Cancel removes the
approval:** cancelling the wallet's last approval plan adds a step that sets its USDC approval to the contract back to
0 (with other approval plans open, they share it, so it stays). (2) **$5 minimum** per buy (`MIN_AMOUNT` = 5 USDC in
the contract, `MIN_PLAN_USDC` in the app, the same for spend permissions), so tiny plans can't be used to make the
keeper pay gas for $1 buys. (3) **At most 5 open approval plans per wallet**, enforced in the contract
(`MAX_PLANS_PER_OWNER`, `openPlans`, `TooManyPlans`; cancelling frees a slot, cancelling twice is refused); stored
spend permissions are capped at 5 per wallet too, and the scheduler keeps its 25-sends-per-run limit. A third-party
review with QuillShield runs in a separate session.

**Update, 10 Dec (asked by Ramit): fixes from the QuillShield review.** Ramit chose QuillAudits' free, open-source
QuillShield skills (github.com/quillai-network/quillshield_skills) over the paid hosted scan (~$50). The 11 methods
were applied by five reviewers to commit 8928bcc, then 91d0d27; every finding was checked against the code.
No critical or high findings. What we measured and changed:

1. **Sandwich by whoever triggers the buy (review #1): measured, then closed.** `scripts/recurring-sandwich.ts` runs,
   in one eth_call on live Base, a large buy of the index, the victim's `buyPlan`, then a sell back
   (`contracts/test/SandwichProbe.sol`, never deployed). Results (10 Dec, victim $100 and $1,000, cap 10%):

   | Index | Push $1k | Push $10k | Push $50k | Attacker, $10k push |
   |---|---|---|---|---|
   | MAG7 (stocks) | −0.03% | −0.04% | −0.09% | −$105 |
   | CHIP (tokens) | −0.02% | −0.01% | −0.28% | −$204 |
   | AI12 (mixed) | −0.01% | −0.33% | −1.89% | −$153 |
   | HEAT / BBULL / BNKRMAX / 3LON (tokens, mixed) | ≈ −0.2% | −1.6 to −2.2% | reverts | −$164 to −$401 |

   The hook fills stock indexes at about NAV whatever the size, so there is nothing to take. On thin token indexes a
   $10k push costs the victim about 2% but costs the attacker 1.6–4% in fees, so one sandwich loses money; it could
   pay only by batching many large due buys behind one push. BASE7 reverted even untouched (the hook refused AERO's
   price, 2.8% off its reference) and was not measured. **Options weighed:** (a) leave it (the cap bounds it);
   (b) lower the default cap (rejected: token indexes cost 1.7–2.0% untouched, so fee + 0.5% would make their buys
   fail); (c) **chosen: an executor window.** A plan names an `executor` (the app's keeper; `createPlan`'s new last
   argument, and the third field of a spend permission's `extraData`). For the first `EXECUTOR_WINDOW` (2 h) of each
   period only the executor or the owner may trigger (`ExecutorOnly`), so a third party can't choose the moment of a
   buy the keeper runs on time; after that anyone may, so buys still run if the keeper is down. Zero = anyone, any
   time. This also covers back-to-back buys at a period boundary (review #5): the new period opens in the window.
2. **Keeper starvation by free spam plans (#2).** `isDue` now also needs the owner's USDC balance and approval to
   cover the buy, so empty plans are never simulated. The scheduler reads `isDue` in multicalls of 500, starts at a
   different job each run, and stops after 120 simulations or 90 s (the function may run 120 s).
3. **Free fill-up of stored permissions (#3).** An undeployed wallet is accepted only with an ERC-6492 signature from
   Coinbase's Smart Wallet factory (v1.1 `0xBA5E…5842`, v1 `0x0BA5…428a`); the wallet must hold the first buy's USDC
   when saving; a permission whose wallet is still undeployed 7 days later is dropped (a real first buy deploys it);
   permissions whose wallet can't cover the buy are not simulated. To check with a real Base Account on staging:
   that its undeployed signature uses one of these factories.
4. **Locked out after plans end (found in 91d0d27).** Ended plans hold a slot until cancelled but were hidden;
   Portfolio now lists them as "ended" with **Remove** (`cancelPlan`, which accepts an ended plan).
5. **Small:** the event's `permissionHash` is now the manager's own `getHash`, so a buy can be matched to the wallet's
   approve and revoke.

**Not changed, on purpose:** no minimum gap between buys (the window covers it without changing the plan's storage);
a cap below the index fee is still accepted (the app always sets fee + 1.5%); no pause (by design, runbook below).
The hosted QuillShield scan was not run.

**If something goes wrong (runbook).** The contract has no pause, so: (1) stop the keeper: the relay owner calls
`KeeperRelay.setOperator(<keeper>, false)`, which works from the next block (corrected 12 Dec: unsetting
`RECURRING_KEEPER_KEY` in Vercel only affects new deployments, so running ones keep sending), then remove the key
from Vercel and redeploy; (2) hide the feature: set
`RECURRING_BUY` and `RECURRING_RELAY` to `null` in `src/lib/recurring.ts` (a PR; the Vercel variables no longer
override them, 12 Dec) and redeploy; (3) tell users, with steps: approval plans,
cancel in Portfolio or set the USDC approval to the contract to 0 (any revoke tool); spend permissions, revoke in the
wallet's settings or with Portfolio's Cancel; (4) after the executor window anyone can still trigger due
buys, which stay bounded by each plan's amount, period and cost cap, so step 3 is what stops them; (5) fix, redeploy
at a new address, set it, and have users set up again. Log each step in BUILD_LOG.

**Update, 10 Dec (asked by Ramit): recurring-buy history in Portfolio.** Each recurring buy in Portfolio now shows
"N bought · X USDC in" and a **history** list: each buy (amount, tokens, tx link, and how many tries failed before
it), the current period while it is retrying (with the reason in plain words), and past periods that ended without a
buy (**skipped**, with the last reason). A period is a full day, week or month and the keeper tries every 15 minutes,
so "skipped" means every try in that period failed (for example prices stale all day).
**Options weighed:** (a) read `RecurringBought` events from the chain in the browser: no reasons for skips, and the
public RPC refuses or rate-limits `eth_getLogs`; (b) the Blob store: one shared document, already the weak spot for
lost updates; (c) **chosen: the existing Postgres** (`server/db.ts`), two tables in `server/recurring-log.ts`:
`rec_buys` (one row per `RecurringBought` event, read from a transaction **receipt** so a row can't be invented: the
keeper's own sends, the app's "first buy now", posted as `{ buyTx }` to `/api/recurring`, and an `eth_getLogs` scan
from a cursor when the RPC allows it, which also catches buys triggered by anyone else) and `rec_attempts` (one row per
plan per period with a failed try: count and last reason). History keys are `plan:<id>` and `perm:<hash>`, the hash
being the Spend Permission Manager's `getHash` (equal to the EIP-712 digest computed off-chain, checked onchain on
10 Dec). The keeper's simulation budget drops to 80 s to leave 20 s for receipts. Without `POSTGRES_URL` everything
still runs; history is just empty.

**Update, 10 Dec (asked by Ramit): managing recurring buys.** (1) **Cancel on the index page too:** the Recurring buy
box lists the wallet's plans for that index (compact cards) with Cancel, Edit, Top up, Remove and history, above "Add
another". (2) **Cancelled plans stay visible** in Portfolio under a folded "Cancelled (n)", with their history.
(3) **Cancel says what stays:** "The tokens it already bought stay in your wallet." (4) **Edit:** amount and frequency
in place. Options weighed: a contract `updatePlan` (rejected: a contract change for a UI convenience, and spend
permissions can't be edited anyway, only revoked and re-signed) vs **stop + set up again in one flow** (chosen).
Edit cancels first, so the 5-plan limit never blocks it, then sets up the new plan with the same index and price
guard, starting at the old plan's next buy time, so a period that already bought isn't bought twice. Pause/skip was
not built (it needs a contract change; decide before deploy).

**Update, 10 Dec (asked by Ramit): keeper gas-griefing fix (QuillShield re-run, H-1).** A spend-permission buy runs
the wallet's own code (the Spend Permission Manager calls the wallet's `execute` to move the USDC). A look-alike
contract "wallet" could act normally in the keeper's free simulation and fail in the real transaction, so the keeper
would pay gas every run for nothing and run dry. Approval plans (MetaMask, Rabby…) are not affected: their USDC moves
through USDC's own `transferFrom`, never the user's code. **Options weighed:** "only signed-in users" or a private route
(rejected: the browser calls the API, so it is public by nature, and a contract wallet can produce a valid signature,
so sign-in can't tell a fake from a real one); **checking the wallet onchain (chosen)**, plus a quarantine as backstop:
1. **Gate at save and before each buy:** a deployed account must have the Coinbase Smart Wallet proxy code and point at
   one of Coinbase's two wallet implementations (`implementation()` of the v1.1 and v1 factories, read on Base); an
   undeployed one must come with an ERC-6492 signature whose `createAccount(owners, nonce)` on a Coinbase factory gives
   exactly this address. Not required: the manager as an owner, because real Coinbase wallets on Base today don't have
   it until their first buy adds it (checked on 5 wallets created that day). The keeper re-checks before each buy, since
   an owner can upgrade the wallet. Checked live: a real Coinbase wallet is accepted; USDC, Bankr's hook and an empty
   address are refused.
2. **Quarantine:** when a buy the keeper sent reverts although its simulation passed, the wallet is paused for 7 days,
   at once if the buy used ≥ 90% of its gas, or on a second such revert within a day (one ordinary revert, e.g. the price
   moving past the cap in the seconds before the block, is forgiven). Table `rec_quarantine`; Portfolio says "paused
   until …" with the reason.
3. **Simulate at the real gas price** (not 0), and **skip any buy estimated above 12M gas.** Real buys measured on Base
   (100 USDC, every index): 1.0M (CHIP) to 7.1M (LPRX).
4. **API:** rate limits on `/api/recurring` (writes 20/min, reads 120/min per IP and instance); "record this buy" does
   one receipt lookup (and one retry after 3 s) instead of waiting 20 s, and opens the database only for a receipt with
   a `RecurringBought` event.

**Update, 10 Dec (asked by Ramit): keeper hardening (QuillShield re-run M-1, M-2, M-3).**
1. **Plans that can never fill are not simulated.** A cost cap below the index fee (e.g. 0%) fails every time; the
   cron reads each index's fee from Bankr and skips such plans and permissions. A buy that has failed 4 times in its
   period is then tried hourly instead of every 15 minutes (`rec_attempts`).
2. **The plan scan is inside the time budget, and reads only what matters.** `rec_plans` keeps the active plan ids;
   each run reads the active ones (rotated), the ids created since the last run (up to 2,000) and a rotating slice of
   1,000 older ids, so the whole range is re-checked from the chain over time. Plans and `isDue` are read together, in
   chunks, and the scan stops at the budget and continues next run. Without the database the run falls back to reading
   every id, still under the budget.
3. **Spend permissions moved from the Blob document to Postgres** (`rec_permissions`, one row each). Inserts and
   deletes are single statements, with a per-wallet lock for the 5-per-wallet cap, so no save is lost to another save
   or to pruning. Total cap 5,000; signatures at most 8,000 characters.
**If the database were compromised (Ramit asked):** nothing in it can move money. Funds move only under the user's
own signature, which Coinbase's Spend Permission Manager checks onchain, or an onchain plan, which RecurringBuy
checks; the keeper's key is not in the database. The keeper treats every row as untrusted: it re-checks each stored
permission's terms (spender, token, amounts, period, cap), verifies its signature off-chain while it isn't approved
onchain yet, re-checks the wallet is a Coinbase Smart Wallet, and simulates before sending. A tampered row is dropped
(test: a row whose amount was raised is pruned, never simulated). What an attacker could still do is deny service: hide
plans (the sweep finds them again from the chain), delete permissions (users must sign again), pause wallets, or show
false history rows. Recommended: a database role for the app that can't drop tables, and alerts on the keeper's run
report.
**Shared database (found 10 Dec):** production and staging return identical `/api/stats`, so they share one Postgres.
Every `rec_*` table except `rec_quarantine` therefore carries the RecurringBuy `contract` address, and the cursors are
per contract. Otherwise the staging keeper would have pruned production's permissions as "for another spender" (and
the other way round), and plan ids, history and scan positions would have mixed. `rec_quarantine` stays shared on
purpose: a wallet that griefed one deployment is paused on both. Tables from before this change can only hold test
data, so `migrate` drops and recreates an old-layout table.

**Update, 11 Dec (asked by Ramit): business-logic audit before production.** Four reviewers, each a senior-auditor
persona applying the QuillShield methods through one lens (contract business logic; economics and Bankr integration;
keeper, API and operations; app flows vs the contract), each with the product's business promises, not just the code.
Every finding below was re-checked against the code, and their proof-of-concept tests (25) were re-run and pass.
No critical issue in the contract's own state machine; the gaps are where its rules meet the app, the keeper and
Inphinity's position. RecurringBuy has **0 plans** onchain (11 Dec), so a redeploy now costs ~$0.03 and affects no one.
- **Blockers before production (keeper/ops, no redeploy):** (1) a stored permission's signature is checked one by one
  before the time budget, so ~1,000 never-approved permissions (~$1,000 parked, recoverable) stall every run and no one
  is bought for; (2) the keeper buys for **any** plan on the contract, including wallets that never passed the geo
  check, sanctioned addresses and non-stock indexes, with Inphinity's key and Builder Code, and pays the gas (a free DCA
  service, up to ~$150–250/day at 2,400 sends); (3) the permission store can still be filled for ~$5 by moving the
  same USDC between wallets; (4) funded plans whose cap is above the fee but below the natural cost never fill and
  crowd out retries; (5) a database error stops approval plans too, and one failed migration poisons the instance;
  (6) staging and production share the database, the contract and the keeper key, with no run lock, and `migrate`'s
  drop block runs on every cold start; (7) the quarantine counts ordinary price reverts and can pause a real wallet
  for 7 days.
- **Decide before the first plan:** the executor is a plain EOA fixed in every plan forever (a leaked or rotated key
  keeps the 2-hour head start for a year); option: a small forwarder contract with rotatable operators. Contract
  changes worth weighing while a redeploy is free: reverse the window (executor-only except the last 2 hours of a
  period, closing the batch-sandwich after outages and weekends), `plansOf(owner)`, a per-plan budget (so revoking the
  approval is a real cancel), a keeper fee.
- **App bugs that hurt users:** a second plan reuses the shared approval (both run out early; "N buys left" double
  counts); Edit can buy twice in one period when the row is stale; a second edit of a not-yet-started permission is
  silently dropped (same storage key); editing a permission at 5 revokes it, then gets "full"; unfunded periods never
  show as skipped; Cancel's approval reset can cut off another live plan; Portfolio reads every plan ever created
  (spam hides plans); a failed first buy invites a duplicate plan; **revoking the USDC approval only pauses a plan** (it
  resumes on the next approval: the runbook above was wrong to call it a cancel); "for one year" buys 13 monthly / 53
  weekly; several copy fixes.
- **Accepted / monitor:** the floor is measured against Bankr's own reference price (stock feeds accepted up to 25 h
  old; weekend prices are pool averages); Bankr or an index creator can pause, re-gate or rebalance an index under
  existing plans; a new Bankr hook version needs a redeploy.

**Update, 11 Dec (asked by Ramit): what Base's and Coinbase's docs say about subscriptions.** Details and sources in
`docs/research/BASE_DOCS_MAP.md` §11. Base's own subscription stack (Commerce Payments "Charge on a Schedule", Base Pay
Subscriptions) moves USDC to a wallet and has no scheduler, so it can't replace RecurringBuy, whose spender must do the
pull and the swap in one transaction. Actionables, mapped to the audit above:
- **Do (no decision needed):**
  1. *Billing key per period + run lock* (Base's rule): one row per `(contract, plan or permission, period)` claimed
     before sending, and a Postgres advisory lock per run. Fixes blocker 6 (no run lock) and the double-buy risk.
  2. *Cheap onchain pre-filter* with `isValid` / `getCurrentPeriod` (one multicall) before any signature check or
     simulation: skips revoked, unapproved, expired and already-spent permissions. Fixes blocker 1 (serial signature
     checks) and most of blocker 3's cost.
  3. *Send keeper buys through an RPC that doesn't sell order flow* and keep `minShares` from the simulation.
  4. *Chainalysis Hexagate* free monitoring on RecurringBuy and the keeper before production.
- **Coinbase's permission store (tested 11 Dec, after Ramit allowed the host):** `coinbase_fetchPermissions` with
  only `spender = RecurringBuy` returns every Coinbase-wallet permission signed for it, signature included, even
  before first use. So the keeper can read permissions from Coinbase instead of our `POST /api/recurring` + Postgres
  store: nothing to fill through our API, no signatures in our database to tamper with or lose, and no signature
  re-checks (the manager verifies onchain anyway; the worst Coinbase can do is leave entries out, i.e. missed buys).
  Still needed: the onchain pre-filter (anyone can sign a permission naming our contract) and the keeper-scope rule.
  To confirm on staging: a permission signed in our app appears there. Keep the Postgres store as a fallback while
  the spender-only query stays undocumented.
- **Feeds the pending decisions:** (a) *executor*: Base says protect the operator key; options are a rotatable
  forwarder contract with an EOA, or a CDP server smart wallet (key held by CDP, gas sponsorable by CDP Paymaster);
  either way the executor fixed in each plan should be a contract or account we can rotate behind. (b) *Keeper fee*:
  no Base feature pays automated gas (Base Transactions need the user's signature; paymasters cover only smart-account
  user operations), so a fee needs the v2 contract. (c) *MagicSpend* (fund a plan from a Coinbase balance): later.
- **Not useful now:** validity transactions (pay fees even when they revert), Base Pay `charge` (wrong recipient model).

**Update, 11 Dec (decided by Ramit): RecurringBuy v2, a keeper relay, and the keeper runs only plans made in the app.**
Ramit's choices on the audit's open decisions: (1) executor: **A, a small relay contract** with keys that can be swapped
(over a Coinbase-managed CDP wallet or the bare keeper key); (2) **redeploy now**, while v1 has 0 plans, with the
reversed window, `plansOf`, a per-plan budget and an optional keeper fee; (3) the keeper runs **only plans made in the
app** (country check at registration, stock indexes only). Also: the keeper reads signatures from **Coinbase's store**
(tested 11 Dec), and the audit's blockers 1 and 3–7 are fixed. Ramit's own two test wallets are never auto-paused
(`RECURRING_NO_PAUSE`, set in Vercel; addresses not in the repo). Built on `claude/recurring-buys` (PR #88); not
deployed: Ramit deploys from `phlux-admin`.
- **Contract (`contracts/RecurringBuy.sol` v2, 37 Foundry tests on a Base fork):**
  - *Window reversed:* only the plan's executor or owner may trigger a buy, except in the last `OPEN_WINDOW` (2 h) of
    each period, when anyone may. A third party can no longer batch everyone's buys at the start of a period; buys
    still happen if the keeper is down.
  - *Per-plan budget:* `createPlan(index, amount, period, start, buys, maxCostBps, executor, keeperFee)`. The plan makes
    exactly `buys` buys (`end = start + buys × period`, so "a year" is 52 weekly or 12 monthly, never 53 or 13), then
    closes itself. `committed[owner]` is what the owner's open plans may still buy. The approval must cover it: if the
    owner lowers or revokes the approval below it, every one of their approval plans can be closed by anyone
    (`closeUnderApproved`; only the owner can cause that), and `createPlan` closes them itself, so **revoking the
    approval is a real cancel** and approving again for a new plan can't revive an old one. Two plans no longer eat
    each other's approval.
  - *`plansOf(owner)` / `openPlansOf(owner)`:* the app lists only the wallet's own plans (spam can't hide them).
  - *Keeper fee:* up to 0.10 USDC per buy (`MAX_KEEPER_FEE`), fixed in each plan (or in the signed permission's
    `extraData`, now `(index, maxCostBps, executor, keeperFee)`), taken out of the buy and paid to whoever triggers it,
    never when the owner does. The app writes **0** for now (`KEEPER_FEE`); turning it on is a product decision.
  - `closeEnded(id)`; `PlanClosed(id, owner, reason)` replaces `PlanCancelled`; `RecurringBought` gains `fee`.
- **`contracts/KeeperRelay.sol`:** the executor plans name. It can only call RecurringBuy's `buyPlan`,
  `buyWithPermission` and `closeUnderApproved`, for operators the owner sets (`setOperator`); the owner can also
  withdraw fees (`sweep`) and hand over ownership in two steps. A leaked keeper key is removed without touching any
  plan; a thief of it can only run buys that are due anyway. Deploy script deploys both: owner = the deploying account
  (Ramit's `phlux-admin`), first operator = the keeper key `0xde6e…9Bb6`. Dry run on Base 11 Dec: about 4.5M gas,
  0.00005 ETH.
- **Keeper (`src/lib/recurring-server.ts`, `api/cron/recurring.ts`):**
  - *Only registered plans:* the app registers each plan (`POST /api/recurring { plan }` or `{ permission, signature }`),
    which checks the visitor's country, that the plan names the relay and that the index is stock-only (Bankr API).
    `rec_registrations` holds keys and public terms only, **never a signature**; `rec_permissions` and `rec_plans` are
    no longer used (left in place, not dropped).
  - *Signatures from Coinbase:* `coinbase_fetchPermissions` by spender, paged; keyed by our own hash of the terms, so a
    wrong entry can't pose as another. Without Coinbase, already-approved permissions still buy; first buys wait.
  - *One cheap chain read first:* plans (`plans`, `isDue`, balance, approval, `committed`) and permissions (`isRevoked`,
    `isApproved`, `getCurrentPeriod`, balance) in multicalls; no signature checks at all (blocker 1). Unfunded and
    under-approved periods are logged, so Portfolio shows them as skipped (app bug); under-approved owners' plans are
    closed onchain (one cheap call).
  - *Never-fill plans (blocker 4):* a price refusal (Uniswap's `V4TooLittleReceived`, measured on live Base: MAG7 about
    0.60% against NAV on 11 Dec) gives today's cost for that index; other plans on it with a lower cap are not
    simulated that run, and history says "today's cost (about X%) is above your Y% cost cap".
  - *Database optional (blocker 5):* without it the keeper runs plans that name the relay, from the chain and Coinbase;
    `migrate` forgets a failed run instead of poisoning the instance; old-layout tables are renamed `_legacy`, never
    dropped.
  - *One run at a time (blocker 6):* a lease row per contract in `idx_state` (one atomic statement; works through the
    transaction pooler), 150 s. Crons run only on Production; staging's manual runs wait for the lease.
  - *Quarantine (blocker 7):* only a buy that burned 90%+ of its gas after passing simulation pauses a wallet; price
    reverts are counted, never paused; `RECURRING_NO_PAUSE` wallets are never paused.
  - *Keeper settings:* the cron warns when the key is not a relay operator, or low on ETH.
- **App (`src/components/Recurring.tsx`):** setup approves `committed + this plan's budget` (only the budget if the
  approval had been lowered), saves, then registers ("Turn on automatic buys", no wallet step); cancel lowers the
  approval by exactly the plan's remaining; edit reads the old plan's last buy *after* stopping it, so no period buys
  twice; permissions get a random salt (the edit-of-an-edit collision) and registration clears the wallet's revoked
  ones at the limit; a failed first buy shows the plan as set up (no duplicate); "N buys left" is exact per plan; Top up
  is gone (a plan's budget is fixed). Stopped plans (approval lowered) show as stopped.
- **Not done / open:** address-level sanctions screening (Chainalysis' oracle isn't on Base at its usual address; its
  free API needs a key); Hexagate monitoring; a private RPC for keeper sends; whether a permission signed in our app
  appears in Coinbase's store (one signature on staging).
- **Deploy runbook (Ramit signs; Base mainnet):**
  1. `forge script contracts/script/DeployRecurringBuy.s.sol --rpc-url https://mainnet.base.org --account phlux-admin`
     (simulate), then again with `--broadcast --verify`.
  2. Vercel (staging first): `RECURRING_ADDRESS` / `VITE_RECURRING_ADDRESS` = RecurringBuy v2, `RECURRING_RELAY` /
     `VITE_RECURRING_RELAY` = KeeperRelay, `RECURRING_NO_PAUSE` = the two test wallets. The keeper key stays.
  3. Staging test with small amounts: MetaMask/Rabby approval plan (setup, edit, cancel, revoke the approval), a
     Coinbase Smart Wallet permission (check it appears in Coinbase's store), one keeper run by hand.
  4. Then hard-code both addresses in `src/lib/recurring.ts`, merge, promote, production check.

**Update, 12 Dec (decided by Ramit): one flow for every wallet; spend permissions dropped.** "The way it happens in
MetaMask, it will happen in the Coinbase wallet." A Coinbase Smart Wallet now approves USDC and saves a plan like any
other wallet (two transactions instead of one signature). Options weighed: keep both flows (one signature for Coinbase
users, but a second, harder code path: the wallet's own code runs during each buy, a signature store, a smart-wallet
gate, a quarantine); or one approval flow (chosen: simpler, and the riskiest parts go away). The keeper itself is
still needed for every wallet: nothing on Base sends a transaction on a schedule, so someone must send each buy.
- **Removed:** `buyWithPermission` from RecurringBuy and KeeperRelay (not deployed yet, so nothing to migrate); the
  Coinbase permission store, permission registration, the smart-wallet gate and ERC-6492 checks from the keeper and
  API; the spend-permission UI. `RecurringBought` no longer carries a permission hash. The research on Coinbase's store
  stays in BASE_DOCS_MAP §11 for a later upgrade.
- **Security after the change:** a buy only moves USDC and the index token, so it never runs the owner's code and a
  passing simulation predicts the real buy (checked on live Base with a real deployed Coinbase Smart Wallet as owner,
  `SIM_OWNER`, and in Foundry with a wallet from Coinbase's factory). The quarantine stays as a backstop that should
  not fire. Two additions: registration needs the owner to hold the first buy's USDC (spam costs real money), and the
  keeper starts its plan scan at a different place each run (a flood of registrations can't starve a real plan).
- **Remaining risks (accepted or for Ramit):** the approval covers a plan's whole budget (up to 365 × 10,000 USDC for a
  daily plan; a launch cap is Ramit's call); the NAV floor follows Bankr's oracle (stale feeds, weekends); Bankr or an
  index creator can change an index under a plan; a plan owner can make one keeper send revert by moving their USDC
  first (bounded: a few cents of gas, hourly after four failures); the relay's owner is a hot keystore until moved to a
  hardware wallet or Safe; no address-level sanctions screening yet.

**Update, 12 Dec (decided by Ramit): a plan starts the moment it is set up.** `createPlan` no longer takes a start
time: the first period opens at the block that creates the plan, and each later buy opens exactly one period after
that moment (a weekly plan made on Thursday at 15:20 buys every Thursday from 15:20). It also removes the far-future
start that could wrap the end date. Consequence, shown in the edit form: an edit saves a new plan that starts at once,
so its first buy runs within 15 minutes even if the old plan already bought this period (before, the new plan waited
for the old plan's next slot). The keeper ignores Ramit's approval-size note: kept as it is (12 Dec).

**Update, 12 Dec (asked by Ramit): full audit of v2 before deploy.** Four reviewers, each applying the QuillShield
methods through one lens (contract logic and state; integrations and money flows on live Base; keeper, API and
operations; app flows against the contract), with the product's promises, wrote 31 proof-of-concept tests and
scripts. Every finding was checked here; fixes below were re-tested against the reviewers' own PoCs. No critical or
high issue in the contracts' state machine; a randomized invariant test (now in the repo,
`contracts/test/RecurringBuy.Invariant.t.sol`: `committed` always equals what open plans still need, at most 5 open
plans, never two buys in a period, never more than the plan's buys, a third party can't make an owner under-approved,
the contract holds nothing) ran 45,000+ random calls with no violation. Nothing can move a user's money anywhere but
into their chosen index in their own wallet.
- **Fixed in the contract (not deployed, so free):**
  - `createPlan` never closes the owner's other plans any more: a short approval (an edited spending cap in the
    wallet, two tabs, a retried setup) reverts with `NotApproved`. Closing stopped plans is always explicit
    (`closeUnderApproved`).
  - The keeper fee, if ever turned on, now counts against the user's cost cap (the NAV floor is on the full amount).
  - A plan closed by `closeUnderApproved` after its end is labelled ended, not under-approved.
- **Fixed in the app:** cancel sets the approval to exactly what the other plans need, read after the cancel (a keeper
  buy in between could leave them short and closed); setup checks the wallet holds the first buy before any wallet
  step, closes stopped plans first only when needed, approves exactly what open plans need plus this plan (not ended
  plans' leftovers), never saves a second plan on a retry, and reads the plan id for this wallet only; a plan whose
  registration failed shows "not turned on" with a Turn on button; Portfolio lists every open plan (not only the last
  50), shows completed plans as completed and counts only buys that can still happen; edit shows the new approval and
  number of buys; timing copy no longer promises "15 minutes".
- **Fixed in the keeper:** unfunded registrations are dropped (never bought and no USDC, or two periods without it),
  so recycling one $5 across wallets can't fill the list for long; unfunded periods and skips are logged once per
  period, in one batched statement; the plan scan gets at most 30 s of the 80 s budget and rotates (also without the
  database, over all plans); a lowered approval closes the owner's plans on the next run even right after a buy; one
  check per index per run (Bankr paused buys, prices not fresh, an index that isn't Bankr's standard clone) instead of
  a failing simulation per plan; registration also requires the standard clone code and answers "try again" when
  Bankr's API is down; sends that revert onchain count as tries (history and back-off); receipts are recorded before
  tries; one nonce counter per run; the run lease is released only by its holder, dry runs don't take it, a
  non-numeric value is taken over and a stuck far-future value is reported; Bankr calls time out after 5 s.
- **Accepted / for Ramit:** the approval covers a plan's whole budget (Ramit: keep); spam can still register
  plans briefly (each is dropped on the keeper's next run); the NAV floor and the fill use the same Bankr oracle;
  Bankr's guardian can pause buys of an index (the period is skipped, no money moves); while Circle pauses USDC,
  revoking in the wallet doesn't work but Cancel does; staging and production share the database, contract and key
  after deploy, so keep `RECURRING_KEEPER_KEY` and `CRON_SECRET` scoped to Production; never switch the app to
  EIP-2612 `permit` approvals (an old permit could lower an approval later and close plans).

**Update, 12 Dec: v2 deployed on Base (Ramit signed, from `phlux-admin`).** Block 69221577, 00:18 UTC.
- RecurringBuy v2: `0xBbdE50fB1Dc9D8Cd9A00093270359bFff868fb1b` (tx `0x435f3627…0fff`).
- KeeperRelay: `0xf2EC0e0b1c36d4bb7A77cB9877597A0E1B4EC4E4` (tx `0x3ef6a314…1d80`).
- Both verified on Sourcify (`exact_match`).
- Read back from Base:
  - Both contracts' runtime bytecode is byte-identical to a build of PR #88's head (4eb9157).
  - The relay's `target` is RecurringBuy and its `owner` is `0x9f90…f967` (the deployer; no pending owner).
  - The keeper `0xde6e…9Bb6` is an operator, with 0.0054 ETH for gas.
  - `planCount` is 0.
- The constants in `src/lib/recurring.ts` stay `null` so the feature shows only where the Vercel variables are set
  (staging first). They are hard-coded before production (runbook step 4).

**Update, 12 Dec (Ramit, after the first staging test): registration happens in the background, not as a step.** The
first plan on staging was saved onchain, but "Turn on automatic buys" failed with "No such plan": the server read
it from a Base node a block behind the wallet's. Ramit: the user is already transacting, so setup shouldn't depend
on the server; the plan can be synced from the chain later.
- Options weighed:
  - Keep the step and only retry on the server. Simple, but setup still fails if the server or the database is down.
  - Have the keeper discover plans onchain (`PlanCreated` naming the relay). Fully independent of the app, but it
    drops "only plans made in the app": there's no location check for a plan created straight on the contract.
  - **Chosen:** setup is check → approve → save → first buy, all the user's own transactions. The app registers the
    plan in the background right after the save, with retries (2, 5, 15 and 45 s). Portfolio registers any open plan
    the keeper doesn't know yet each time it loads: that's the sync from the chain. "Turn on" stays as a fallback.
- The server also reads an empty plan again 3 times, 1.5 s apart, and answers "try again" on a failed read.
- It accepts a plan that has already bought even if the wallet now holds less than one buy. The first buy can land
  before the background registration, and it already paid real USDC, so the spam guard doesn't apply.
- The location check stays on registration. The app already turns buying off in blocked regions.

**Update, 12 Dec (Ramit): the keeper makes the first buy; setup is check → approve → save.** On staging, the first
"First buy now" (plan 2) failed onchain and moved no USDC. Ramit's wallet is a MetaMask smart account (EIP-7702):
MetaMask sent the buy through its DelegationManager with its own gas limit (3.58M) instead of the app's (estimate
+35%, about 4.47M). A buy needs about 3.3M plus MetaMask's overhead, so it most likely ran out of gas. The same buy
simulates fine. Its retry asked for the same real swap again.
- Options weighed:
  - Keep the step, worded as a real swap. MetaMask smart accounts can hit the same gas limit.
  - First buy as a normal app swap (Ramit's idea), with the keeper starting from the second period. It needs a
    keeper rule to skip the first period (or it buys twice), Permit2 prompts for new wallets, and the swap isn't in
    the plan's history.
  - **Chosen (Ramit):** no first-buy transaction. The user signs only approve and save, and the keeper makes the
    first buy on its next run (every 15 min, once Bankr's prices are fresh), with its own gas limit. Nothing changes
    in the contract or the keeper: a plan's first period is open the moment it's saved.
- The app says "first buy usually within 15 minutes" and asks the user to keep the USDC until then. Portfolio shows
  "first buy within ~15 min" until it happens.
- Vercel runs scheduled jobs only on Production. To test on staging, Ramit calls staging's `/api/cron/recurring` by
  hand, with `CRON_SECRET` and `RECURRING_KEEPER_KEY` scoped to the `staging` branch for the test.

**Update, 12 Dec: security review of the live system** (asked by Ramit; full report in
`docs/security/2026-12-12-recurring-buys-review.md`).
- **Method:** three independent reviews (onchain, server and keeper, app) with PoCs. 11 onchain PoCs are now in
  `contracts/test/attack/LiveAttack.t.sol`.
- **Result:** no way found for anyone, including every key we hold together, to take USDC approved to RecurringBuy.
  The catastrophic path is control of the website (Vercel, GitHub, DNS, npm), which can ask new visitors to approve
  an attacker.
- **Found:**
  - the kill switch in this runbook didn't work (corrected above);
  - the keeper key sat in staging deployments next to a leaked `CRON_SECRET`;
  - one fee plan can stall the keeper for an index;
  - the keeper fails open without the database;
  - an app approval bug closes plans once ended plans hold leftovers;
  - registration spam, the spender-address override, keeper ETH drain, trust in Bankr's NAV, and compliance gaps.
- **Fix order** is in the report. Nothing has been fixed yet; the fixes wait for Ramit.

**Update, 12 Dec (Ramit): the keeper's price shortcut is removed; plans with a keeper fee are refused.** The security
review (finding 2) showed one plan built to be refused could stall every plan on its index: after one refusal, the
keeper estimated the index's cost and skipped other plans with a lower cap without simulating them.
- **How the refusal is forced:** a keeper fee (taken before the swap while the floor is on the full amount), or a
  much larger amount (more price impact).
- **Options weighed:**
  - Only reject fee plans. Not enough: the larger-amount variant needs no fee.
  - Use the shortcut only from fee-free plans no larger than the victim's. Complex, and still couples plans.
  - **Chosen:** remove the shortcut. Every due plan gets its own free simulation, still bounded by the per-run
    limits; plans not reached are checked on the next run.
- **Also:** registration and the keeper refuse plans whose keeper fee isn't the app's (0). Such plans come only
  from calling the contract directly and can never fill, so they would only use simulation slots. A registered one is
  dropped.

**Update, 12 Dec (Ramit): ready for production: addresses in code, keeper dry-runs without the database, Edit gated.**
The three fixes the security review marked as needed before production (findings 6, 4, 9).
- **Addresses in code:** `RECURRING_BUY` = `0xBbdE…fb1b` and `RECURRING_RELAY` = `0xf2EC…C4E4` in
  `src/lib/recurring.ts`. The `RECURRING_ADDRESS` / `RECURRING_RELAY` / `VITE_` variables are read only while the
  constants are null, so changing the contract users approve takes a reviewed PR, not a Vercel setting. This also turns
  the feature on wherever the build is deployed.
- **Database down:** the keeper only reports what it would do. Without the database there is no run lease, no
  registrations (every plan naming the relay would run, skipping the location and stock checks), no pauses and no
  back-off. Options weighed: run from the chain only (the old behaviour: buys keep going, checks don't) or dry-run
  (chosen: a missed run is retried 15 minutes later).
- **Edit:** has the same location and eligibility gate as setting up a plan. Cancel and Remove stay open everywhere.

## 51. A landing page at `/`, Learn guides for search, and the app at `/indexes` (10 Dec 2026; asked by Ramit)

**Why.** Ramit: the site should not drop visitors straight into the product. It needs a landing page that explains
the features and what we are building, it should be built for search, and pages written for internal links are fine
as long as they sit in the footer and don't clutter the page.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. A landing route inside the React app | One codebase, no build changes | Search engines and link previews get an empty `<div id="root">` until JavaScript runs; the landing page would carry the whole app bundle (wallet libraries, ~2 MB) |
| B. Move to a framework with server rendering (Next.js) | Rendering for every page | A rewrite of routing, middleware and the API for one page |
| **C. Static HTML pages generated at build time, the app unchanged at `/indexes`** | Every word is in the HTML; about 3 KB of CSS and 0.4 KB of script on first load; the app keeps working as before | Two shells (site pages and `app.html`); copy lives in TypeScript, not a CMS |

**Chosen: C.** As built:
1. `src/site/content.ts` holds the words (landing, the Learn hub, seven guides); `src/site/render.ts` turns a page
   into full HTML: title, description, canonical, Open Graph and X cards, JSON-LD (Organization, WebSite and
   WebApplication on the landing page; BreadcrumbList and Article on guides; FAQPage where there are questions),
   header, footer. `vite.config.ts` (`siteRoutes`) writes them as files during `vite build` (`index.html`,
   `learn/<slug>/index.html`, `sitemap.xml`) and serves them in `vite dev`. No Bun step in the build.
2. The app's shell is now `app.html`; `vercel.json` routes `/learn` and `/learn/:slug` to the static files and every
   other non-API path to `app.html`. The app's home and every "back to indexes" link move from `/` to `/indexes`
   (`/indices` and old index links keep working). `analytics.inphinity.trade` gets `app.html` from the middleware, so
   it still shows the analytics page.
3. Pages: the landing page (hero, how it works, six features, what we are building with live / in testing / in
   development, how it is built, FAQ, call to action) and seven guides: what a stock index token is, tokenized stocks
   on Base, how to buy, how to create, redeeming, index tokens vs ETFs, and a Mag 7 index at market-cap weights. Each
   guide links to related guides; all guides are in the footer of every site page, and the app's footer links to
   About, Learn and FAQ. Copy follows the compliance rules (no endorsement, no rights in the companies, the non-US
   notice), and leaves out what isn't verified (no audit claim, no dividend claims).
4. Canonical URLs and the sitemap use `https://www.inphinity.trade`, the host that answers 200 (the apex
   308-redirects), so search engines see one URL per page; Open Graph `og:url` keeps `inphinity.trade` for sharing.
   `robots.txt` names the sitemap.
5. Analytics: the site's script loads Vercel Web Analytics, PostHog and OneDollarStats only once the page is idle,
   and reports `site_cta_clicked` (`cta`, `page`) for the calls to action.

**Follow-ups:** submit the sitemap in Google Search Console once the TXT verification is done; per-index pages in
the sitemap (they render in the browser today); more guides as questions come in.

## 52. The site in Spanish, Brazilian Portuguese and Indonesian; llms.txt; AI crawlers welcome (10 Dec 2026; asked by Ramit)

**Why.** Ramit asked for more ways to win search: language versions (he asked whether browsers' built-in translation
already covers it) and `llms.txt` plus `robots.txt` for AI search. He chose Spanish and Brazilian Portuguese; his
OneDollarStats country view (India 40%, Indonesia 30%, US 17%, Germany 10%, Canada 3% of 30 visits) made
Indonesian the obvious third. India reads the English pages.

**Browser translation is not enough.** Chrome, Edge, Safari and Yandex translate a page for someone who is already
on it. Search engines index the language a URL serves, so a person searching in Spanish never meets an English page.
Ranking in a language needs pages written in it, at their own URLs, tied together with `hreflang`.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Rely on browser translation | Free | Invisible to search in those languages |
| B. One URL, language picked from `Accept-Language` or geo | One page per topic | Google crawls from the US in English and never sees the others; Google advises against it |
| **C. A URL per language (`/es/...`), translated slugs, `hreflang` both ways** | Each version ranks in its own search; what Google recommends | Copy to keep in sync across 4 languages |
| D. Translate the app too | Whole product in the language | Large (every string in React); later, once the pages show demand |

**Chosen: C, for the marketing pages only** (the landing page, the Learn hub and the 7 guides). The app stays in
English for now, and every translated page says so under its buttons.

As built:
1. `src/site/i18n.ts`: the languages (`en` at `/`, `es` at `/es`, `pt-BR` at `/pt-br`, `id` at `/id`), translated
   slugs (`pathOf(lang, key)`), the interface words (header, footer, breadcrumbs, the compliance line) and dates.
   Every page has a `key` shared by its translations.
2. `content.es.ts`, `content.pt-br.ts`, `content.id.ts`: the same pages, translated for search in each language
   (neutral Latin American Spanish with "tú"; Brazilian Portuguese with "você"; Indonesian with "Anda"), same facts
   and numbers, the compliance lines translated faithfully. `pages.ts` collects every language.
3. Each page's head lists every translation and `x-default` (English) with `<link rel="alternate" hreflang>`, sets
   `<html lang>`, `og:locale` and `og:locale:alternate`; JSON-LD carries `inLanguage`. `sitemap.xml` lists all 36
   pages with the same alternates (`xhtml:link`). The footer has a small language row that links to the same page in
   each language; the rest of the page links only within its language.
4. `vercel.json` routes `/es`, `/es/aprende`, `/es/aprende/:slug` (and the same for `/pt-br/aprenda` and
   `/id/belajar`) to the static files; a test checks every site path against the rewrites.
5. `llms.txt` (https://llmstxt.org): what Inphinity is, the key facts, links to every guide, the app's public pages
   and the other languages. `llms-full.txt`: the English pages' full text as Markdown. Both are generated from the
   same content at build time.
6. `robots.txt` names the AI search and assistant crawlers (OpenAI, Anthropic, Perplexity, Google-Extended,
   Applebot-Extended, Meta, Amazon, DuckDuckGo, Mistral) as allowed, each group keeping `/api/` and `/ingest/` out.

**Not chosen for now.** Mandarin (mainland China bans crypto trading and blocks Google; Traditional Chinese for
Taiwan and Hong Kong is the right form if we add it) and Russian (a sanctions question for counsel before we target
it). Hindi: Indian visitors search crypto in English.

**Follow-ups:** a native speaker reads each translation before we promote it on social; Search Console shows
impressions per country and language after a few weeks; translate the app (D) if the translated pages bring buyers.

**Update, 11 Dec (asked by Ramit: "the changes that actually affect ranking").**
- **What ranks in other languages** is the translated pages and `hreflang`, both live since #90.
- **The JSON-LD extras were left out:** `WebPage` blocks, `workTranslation`, `ineligibleRegion`, app language. They help understanding, not ranking.
- **The one real `hreflang` gap is fixed.** Portuguese pages were tagged only `pt-BR`, so Portuguese speakers outside Brazil (Portugal, Angola, Mozambique) were more likely to be matched to English.
  - Each Portuguese page now also answers for generic `pt` (`HREFLANGS` in `i18n.ts`), in every page's head and in both sitemaps.
  - `es`, `id` and `en` were already generic.

## 53. A page per tokenized stock and per stock index, for search (10 Dec 2026; asked by Ramit)

**Why.** People search for companies and baskets ("tokenized NVIDIA on Base", "Mag 7 index token"), not for our
guides. Before this, the app's index page (`/index/0x…`) gave search engines a title and two lines (the crawler
preview), with no weights, fee or price and an address for a URL, and no stock had a page at all (`/stocks` is one
list drawn in the browser). Ramit: build these pages separately; in the app, an index stays `/index/0x…`.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Server-render the app's own index page | One URL per index | The app is a browser-only React bundle; rendering it on the server is a rewrite |
| B. Static pages written at build time from Bankr's data | No function; plain files | Stale until the next deploy; a new index waits for a rebuild (needs a deploy hook and a cron); the build depends on Bankr |
| **C. Pages built on request by a function and cached at Vercel's edge** | Always current; a new index has a page at once; Bankr sees a few calls an hour | One more function; the pages need stable asset names |

**Chosen: C.** As built:
1. **URLs**, readable and apart from the app's routes:
   - stocks: `/tokenized-stocks` (list) and `/tokenized-stocks/nvda`;
   - indexes: `/stock-indexes` (list) and `/stock-indexes/csuite`;
   - translated paths: `/es/acciones-tokenizadas`, `/es/indices-bursatiles`, `/pt-br/acoes-tokenizadas`, `/pt-br/indices-de-acoes`, `/id/saham-tokenisasi`, `/id/indeks-saham`.

   Slugs are the ticker or the index's symbol, lower-cased (`src/lib/slugs.ts`). Buying, selling and redeeming stay in the app: every index page's main button opens `/index/0x…`.
2. **Data** (`src/site/market-data.ts`): Bankr's stock indexes, each index's detail, and the eligible stocks, joined so each stock knows which indexes hold it and at what weight. Short names people use: NVIDIA, Meta, SpaceX, Google. If one index fails to load, the others still show.
3. **Pages** (`src/site/market.ts`, words in `market-text*.ts` for all four languages):
   - **stock page:** token, price source, last price, pool depth, trading hours, contract, the indexes that hold it (weight, price, 24h), how to get it on Inphinity, the other stocks;
   - **index page:** the basket (bar and table, target and current weights), price per token, 24h change, trade size at 2% impact, volume, fee split, rebalancing, trading state, created, creator, contract, how to buy or redeem, other indexes;
   - **the two lists.**

   Titles and descriptions come from candidate templates, so long names still fit 60 and 70–160 characters. The creator's own description is never published, because it is unreviewed text. Every page says the companies don't endorse it and give no rights; index pages also say the index comes from an independent creator that Inphinity doesn't review or recommend.
4. **`api/market.ts`:**
   - serves the pages through `vercel.json` rewrites;
   - caching: CDN `s-maxage=3600, stale-while-revalidate=86400`, plus 5 minutes in each instance;
   - an unknown slug gets its list as a `noindex` 404;
   - if Bankr is down: a `no-store` 503 asking to retry.

   The build writes `site/site.css` and `site/site.js` (stable names that load the hashed files), because the function can't know the hashes.
5. **Search:**
   - each page has hreflang for all four languages and JSON-LD breadcrumbs;
   - `sitemap.xml` is now an index of `sitemap-pages.xml` (static pages) and `sitemap-markets.xml` (these pages, built live);
   - indexes with under $50 in the vault are `noindex` and left out of the sitemap, so thin or test indexes don't become search results;
   - the crawler preview of `/index/0x…` now names `/stock-indexes/<symbol>` as its canonical, so the two URLs count as one (link previews keep the app URL);
   - the footer's Learn column links the two lists, and `llms.txt` lists them.

**Follow-ups:** a share image per index (its basket bar); Search Console coverage for the live sitemap; if an index
is renamed or delisted its page becomes a 404 with the list.

## 54. Offer the visitor's language, never redirect (10 Dec 2026; asked by Ramit)

**Why.** We already know each visitor's country from Vercel's IP geolocation (the geo gate, DECISIONS §21). Ramit
asked whether a visitor from Indonesia could get the Indonesian pages automatically. He added: not if a redirect
could hurt search, but find a way that Google doesn't treat as bad behaviour.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Redirect by country (307) | Instant | Google asks sites not to redirect by IP or browser language: its crawler comes from the US and can lose the other versions. Redirecting people but not bots serves bots something different, which looks like cloaking. Built and tested, then dropped. |
| B. Redirect only the first visit to `/` | Smaller | Same problem for the most important URL |
| **C. A suggestion bar: "This page is also in Bahasa Indonesia", one button, a close button** | The pattern Google recommends; every visitor and crawler gets the same HTML; the visitor decides | One tap instead of none |

**Chosen: C.** As built:
1. **The bar.** `src/site/suggest.ts`, loaded by the site script once the page is idle (about 2 KB, after the 0.5 KB entry), reads:
   - the page's `hreflang` links;
   - the visitor's picked language (`inphinity_lang` cookie);
   - the browser's languages;
   - the country (`inphinity_geo` cookie).

   Order: a picked language, then the browser's if the site has it (an English browser in Jakarta stays in English), then the country (`COUNTRY_LANG` in `i18n.ts`: Indonesia → Indonesian; Brazil, Portugal, Angola and Mozambique → Portuguese; Spain and Spanish-speaking Latin America → Spanish).

   If that language differs from the page's and the page exists in it, the bar appears fixed at the bottom, so nothing moves (no layout shift), written in the offered language. It works on the landing page, Learn, and the stock and index pages, in every direction: someone reading English on `/id` is offered English.
2. **Choices are remembered.** The bar's button and the footer's language links carry `?lang=`, and the middleware stores that choice for a year. Closing the bar stores the page's language. Either way the bar stops appearing.
3. **Nobody is redirected:** a test sends the middleware a visitor from Indonesia and Googlebot, and both get the page they asked for.
4. **Analytics:** the bar's buttons use `data-cta` (`lang-suggest-<lang>`, `lang-suggest-close`), so they arrive as `site_cta_clicked`.

The app at `/indexes` is English only, so it shows no bar.

## 55. The app's pages get their own title, description and canonical (11 Dec 2026; asked by Ramit)

**Why.** The app is one shell (`app.html`) drawn in the browser. So `/indexes`, `/create`, `/feed`, `/stocks` and `/disclosures` all had the landing page's title, no description of their own and no canonical, yet were listed in the sitemap: to Google, six copies of one page, which Search Console reports as duplicates.

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Let the app set titles in the browser only | No build change | Google renders JavaScript, but late and not always; the HTML it fetches first still has no description or canonical |
| B. Take the app pages out of the sitemap and `noindex` them | Quick | Throws away `/indexes` and `/create`, the pages people search for by name |
| **C. A copy of the shell per route, with its own head** | Every route has a correct title, description, canonical and share tags in the first HTML; the app is untouched | A few small extra files per build |

**Chosen: C.** As built:
1. `src/lib/app-pages.ts` lists each app route's title, description, canonical and whether it should be indexed.
2. `vite build` writes `<route>/index.html` (a copy of `app.html` with that head; the body and scripts are byte for byte the same), and `vercel.json` serves it for the route.
3. The app's `pageTitle` reads the same titles, so the title after the app loads matches the HTML.
4. **`/stocks`** points its canonical at `/tokenized-stocks`, the readable list of the same stocks (DECISIONS §53), so the two don't compete.
5. **`/portfolio`** (wallet-specific) and **`/analytics`** (internal numbers) are `noindex`.
6. The sitemap lists only the indexable routes that are their own canonical: `/indexes`, `/create`, `/feed`, `/disclosures`.

## 57. Email login with gas paid by us, beside the unchanged wallets (11 Dec 2026; asked by Ramit)

**Asked:** MetaMask users face up to three pop-ups and pay gas, and MetaMask can't batch with our Builder Code
(§56). Ramit: let people choose email or MetaMask; email users should get one-click, gasless trades through Privy;
MetaMask keeps today's plain route. Build it as a preview on its own branch.

**Options weighed:**
| Option | For | Against |
|---|---|---|
| **Privy embedded wallet, Privy's native gas sponsorship (`sponsor: true`)** (chosen) | Address = the wallet that holds the funds; nothing to deploy; Privy's `dataSuffix` plugin passes the Builder Code to sponsored sends (`experimental_data_suffix`); no confirmation screen with `showWalletUIs: false` | No batching: approvals are separate (silent) transactions; the Builder Code on sponsored sends is marked experimental |
| Privy smart wallets (Coinbase Smart Wallet type) + paymaster | Approve + swap in one atomic user operation; the plugin puts the code in the user operation | Needs a bundler and paymaster URL per chain in the dashboard and `permissionless`; funds live at a second (smart) address |
| CDP Embedded Wallets (Coinbase) | Coinbase-native, Builder Codes documented | Ramit asked for Privy; would replace more of the connect flow |
| Privy for every wallet (its modal replaces ConnectKit) | One login window | Changes MetaMask's path, which works today; bigger change |

**Decision:** Privy, email only, as an extra choice next to "Connect wallet". MetaMask, Rainbow, Coinbase Wallet and
WalletConnect stay on ConnectKit and the plain route, unchanged.

**How it works:**
1. `VITE_PRIVY_APP_ID` unset: nothing changes and Privy's code is not in the bundle (checked: same chunk sizes as
   `main`). Set: "Log in with email" appears in the header ("Email" on phones) and under every "Connect wallet" button.
2. Privy's SDK loads lazily, beside the app rather than around it (`EmailLoginHost`), so wallet users don't wait for it,
   and an error boundary turns email login off for the visit if Privy fails (a wrong app id crashed the whole page
   before the boundary).
3. The email wallet is a wagmi connector (`src/lib/email-wallet.ts`) that is not in wagmi's list, so ConnectKit doesn't
   show it; reads (balances, allowances, NAV) work as for any wallet. After a reload it reconnects when Privy still has
   a session and no other wallet came back.
4. `useTx` (`src/lib/tx.tsx`) sends email-wallet transactions through Privy: simulated first as always, then
   `sendTransaction(..., { sponsor: true, uiOptions: { showWalletUIs: false } })`. No suffix or gas limit from us (Privy
   adds the code; its relayer sets gas). The Buy/Sell click is the only confirmation; steps show in the app.
5. After each email-wallet transaction the app checks the code is at the end of the calldata and counts misses as
   `email_suffix_missing`.
6. CSP: `auth.privy.io` (API and wallet iframe), `base-mainnet.rpc.privy.systems`, `explorer-api.walletconnect.com`
   (Privy's wallet list). Captcha stays off: Turnstile needs a script host our `script-src 'self'` doesn't allow.

**Recurring buys (§50) with the email wallet (staging, 12 Dec):** no code change. Setup (approve USDC to RecurringBuy,
save the plan), edit and cancel are ordinary `useTx` writes, so the email wallet sends them through Privy, sponsored
and without a pop-up; `createPlan`'s `PlanCreated` event still names the user's own address. The buys themselves are
the keeper's transactions, paid by the keeper as for every wallet, pulling USDC under the user's approval. So an email
user sets up a plan in one click and never needs ETH. The sponsorship policy must also allow USDC `approve` to
RecurringBuy and RecurringBuy's `createPlan`, `cancelPlan` and `closeUnderApproved`.

**Gas-sponsorship policy (12 Dec, from every write in the app):** sponsor only these, value 0, chain Base (8453).
| Contract | Address | Functions (selector) | Used for |
|---|---|---|---|
| USDC | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | `approve` (`0x095ea7b3`) | buys, create, recurring |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | `approve` (`0x87517c45`) | buys, sells, create |
| Universal Router | `0x6fF5693b99212Da76ad316178A184AB56D299b43` | `execute` (`0x3593564c`) | buys, sells |
| Bankr IndexFactory | `0x49a3A6D33110425099A9f070d22f576f592b46eB` | `createIndex` (`0x0051b3e7`) | create |
| Bankr fee splitter | `0x9a926c8435074B18D14EC8c11C3912681a112d99` | `claim` (`0x1e83409a`), `claimMany` (`0x80302060`) | creator fees |
| RecurringBuy | `0xBbdE50fB1Dc9D8Cd9A00093270359bFff868fb1b` | `createPlan` (`0x19e33573`), `cancelPlan` (`0x80d6664c`), `closeUnderApproved` (`0x8ca6db63`) | recurring |
| Each index token | 17 on 12 Dec (Bankr's list) | `approve` (`0x095ea7b3`), `redeem` (`0x8f69a5f9`) | sells, redeem |

A new index needs adding before its sells and redeems are sponsored. Not on the list: the keeper's buys (it pays its own
gas) and Bankr's hook and lens (never called directly).

**Before it goes beyond the preview:** a Privy gas-sponsorship policy limited to our contracts (USDC, Permit2, the
Universal Router, Bankr's factory, fee splitter and index tokens) with a per-user daily cap, so free gas can't be
farmed; check `email_suffix_missing` stays at zero; decide how email users fund (send USDC to the shown address, or
an onramp).

## 58. One "Log in" button with a choice of email or wallet (12 Dec 2026; asked by Ramit)

**Asked:** instead of two buttons ("Log in with email" and "Connect wallet") side by side, one button that opens a
window where people choose email (Privy) or their own wallet (the existing picker).

**Options weighed:**
| Option | For | Against |
|---|---|---|
| **Our own small chooser, then Privy or ConnectKit** (chosen) | One button; both flows stay as tested; MetaMask's path unchanged | Two windows for wallet users (chooser, then picker) |
| Privy's window for everything (email and wallets) | One window | Privy would also connect MetaMask, which then needs a second send path; Privy can't sponsor gas for external wallets anyway, so MetaMask gains nothing; rewires the working wallet path |
| Two buttons (as on staging before this) | No extra click | Two equal-looking buttons, no explanation of the difference |

**How it works:** `LoginButton` (src/components/EmailLogin.tsx) replaces both buttons in the header and in every box
that needs a wallet (trade, recurring, redeem, create, portfolio). With email login on it says **Log in** and opens
the chooser: **Email** ("No wallet app needed. We create your wallet and pay the network fee.") starts Privy's flow;
**Wallet** ("MetaMask, Coinbase Wallet, Rabby or any other wallet you already use.") opens ConnectKit's picker. Side
by side on desktop, stacked on phones; Escape, the scrim and Cancel close it. With email login off or Privy failed,
the button says **Connect wallet** and opens ConnectKit directly, as before. Event: `login_option_chosen` (email |
wallet).

**MetaMask and sponsored gas (asked the same day):** not possible through Privy. MetaMask signs and broadcasts from the
user's own account, so the gas comes from that account; Privy refuses `sponsor` for external wallets ("Cannot sponsor
transactions for externally connected wallet", in its SDK). Gasless needs a wallet a relayer can act for: Privy's
email wallet, or a smart wallet with a paymaster (Base app / Coinbase Smart Wallet).

## 59. A Profile page: add funds, send out, export, log out (12 Dec 2026; asked by Ramit)

**Asked:** email users have no wallet app, so they couldn't see their address to add funds or send funds out. Ramit:
a Profile button next to the wallet button in the header, opening a Profile page with receive (funding) and withdraw.

**What it has** (`src/pages/Profile.tsx`, route `/profile`, noindex):
1. **Your wallet:** how they logged in (email, with the address they used, or the wallet's name), who pays network
   fees (Inphinity for email, the user otherwise), USDC (and ETH for other wallets), a link to Portfolio for index
   tokens, the address with Copy, and **Export wallet** (email only: Privy's own window shows the private key, on
   Privy's domain, so the app never sees it) and **Log out** / **Disconnect**.
2. **Add funds:** the address as a QR code (the `qrcode` library, already in the tree through ConnectKit and Privy,
   now a direct dependency) and as text, USDC on Base only, with the same three ways as the funding panel (Coinbase
   Onramp or its guide, an exchange on the Base network, Base's bridges).
3. **Send out:** USDC or any index token the wallet holds, an amount (Max), and an address on Base. Refused before
   the wallet opens: an invalid address, the zero address, the wallet itself, and any token contract on the list (funds
   sent there are lost). One `transfer`, simulated first, through `useTx`: sponsored and without a pop-up for the
   email wallet, a normal wallet prompt otherwise. Events `withdraw_started/completed/failed/cancelled` (asset: usdc |
   index, amount bucketed) and `wallet_exported`.

**Header:** once connected, a **Profile** button sits next to the account button.

**Gas-sponsorship policy (§57) needs one more function** for email users to send out: `transfer` (`0xa9059cbb`) on
USDC and on each index token.

**Also (same day, Ramit):** the recurring box's long note became two lines: "One buy per week, up to 52, sent straight
to your wallet. / Cancel any time in Portfolio. Each buy pays the 0.50% index fee."

## 60. One click for the email wallet: no step list, a toast when it's done (12 Dec 2026; asked by Ramit)

**Asked:** with the email wallet, buys and recurring setups still showed the three steps (approve, allow the router,
buy). There's nothing to confirm in between, so: one click, the action happens, and a notification says it worked.

**How:** `useFlow` (src/lib/tx.tsx) has a one-click mode, on when the email wallet is connected, for every action
(buy, sell, redeem, create, recurring setup, edit and cancel, fee claims, Send out):
- no step list; the button says what is happening, named by the main step ("Buying…", "Saving the plan…"), with no
  "(1 of 3)";
- when it's done, a toast ("Buy MAG7 · done"), except where the action already shows its own (redeem, Send out);
  buys and creates still show their success card;
- if a step fails, a toast with the reason and the button back. A new click plans again; approvals that already
  landed are read onchain and skipped, so nothing is done twice.
- Wording: the trade box says "One click; the network fee is paid by Inphinity", and the recurring box's How line
  says "One click: approves … and saves the plan".

MetaMask and other wallets keep the step list: each step is a separate pop-up there.

**Finding, Ramit's first email-wallet trade** (tx `0xf902…2b7d`, sell of COMPUTE for 2.97 USDC): Privy's sponsorship
arrives as an ERC-4337 bundle, `EntryPoint.handleOps` sent by a bundler, which paid the gas (0.0000143 ETH); the
user operation shows no paymaster and `actualGasCost` 0. The email wallet is an EIP-7702-delegated address (code
`0xef0100…`), so it stays the user's own address. The Builder Code is at the end of the user operation's `callData`,
where Base reads it for smart accounts, not at the end of the bundle's calldata, so the app's check
(`email_suffix_missing`) would have reported it missing. `carriesBuilderCode` (src/lib/attribution.ts) now checks our
user operation inside a bundle.

## 61. P&L when tokens left the wallet without a trade (13 Dec 2026; asked by Ramit)

**Seen:** Ramit's Portfolio showed COMPUTE as "history incomplete" with no cost. `scripts/pnl-wallet.ts`: ledger
27.9704 COMPUTE for $33.65, wallet 27.4704: 0.5 COMPUTE left without a trade (a transfer, e.g. a Send out test; the
trade feed lists swaps only).

**Decision:** a wallet holding *fewer* tokens than its trades add up to still has an exact P&L under average cost:
the tokens left keep the average cost, so cost = ledger cost × balance ÷ ledger tokens (`withPnl`, `sentOut`; the Cost
cell explains it on hover). Holding *more* than the trades explain (tokens arrived by transfer, at an unknown cost),
or a ledger the indexer marked incomplete, still shows "history incomplete". The server ledger and
`scripts/pnl-wallet.ts` are unchanged (the script still reports the mismatch; that is its job).

