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
distinct rule sets can hit it; failed picks fall back to the rules for that story.

**Still decided by code:** which stories you see (your interests), which stocks a story concerns (tagger ≥ 0.5),
never-hold, the cap, Bankr's limits, the $100 first-buy minimum. The eval label in `/api/metrics` (proposal kind under
the default rules) stays rules-based; AI-pick metrics are a follow-up.

## 12. Index rooms: every index gets an in-app community room, run by its creator (22 Nov 2026; decided by Ramit, built)

**Decision (Ramit):** every Inphinity index gets a community room automatically. The index's creator owns it, holders
post, and anyone can read. It lives in Inphinity only: Inphinity never creates Telegram, XMTP or Farcaster groups. A
follow-up PR will let the creator launch an index-paired community coin that attaches to the room (the `Room` type keeps
an optional `coin` field reserved for it).

**Options weighed:**

| Option | For | Against |
|---|---|---|
| **A. In-app board (chosen)** | Lives next to the basket, NAV and Buy box; ownership and holder checks are exact (Bankr `creator`, `balanceOf` × NAV on Base); one moderation surface; no new accounts; we control the compliance wording, the location block and what is shown | We store and moderate posts ourselves; no push notifications; a smaller audience than an existing social graph |
| B. Telegram group + Guild / Collab.Land token gate | Familiar, real-time, notifications; token gating is off the shelf | Inphinity would be creating and running groups in a third-party app under its name; the location block and the "not advice / not for US persons" notes can't be enforced there; gating bots need their own wallet-verification flows and admin keys; rooms drift away from the index page |
| C. XMTP group chats | Wallet-native messaging, end-to-end encrypted | XMTP's v8 SDKs need a **self-hosted backend** (an Inphinity-run node/service), and groups created there are **isolated from other XMTP apps**, so it would not even reach people's existing XMTP inboxes; encrypted content can't be moderated by the room owner in the way a public board can; heaviest to build and run |
| D. Farcaster channels | Public, social, discoverable | Channels are owned by Farcaster accounts, not by the index's creator address; gating by holding isn't native; posting would need a Farcaster account, and Inphinity creating channels per index would put its name on them |

**Why per index, not per coin.** The index is what people buy on Inphinity and what has a verifiable creator (Bankr's
`creator`) and a verifiable holding (shares at NAV). A community coin is optional and comes later; when it exists it
attaches to the index's room (`Room.coin`) rather than getting a room of its own, so there is one place per index.

**Why the creator owns it.** The creator already runs the index (basket, rebalancing, fees), and Bankr's API states who
that is, so the server can set the owner without trusting the client. The header says "run by <creator>, not
Inphinity", the same separation as the creator's description ("From the index's creator, not Inphinity").

**Why Inphinity never creates external groups.** Anything Inphinity creates under its name in another app becomes
Inphinity's to moderate and comply with, without the tools to do it (location block, wording, holder checks). Creators
remain free to run their own groups elsewhere; Inphinity just doesn't make or link them.

**How it works** (`src/lib/rooms.ts`, `src/lib/rooms-server.ts`, `api/rooms.ts`, `src/components/Room.tsx`):
- **Auto-creation, trusted server-side.** The first `GET /api/rooms?index=` for an index builds the room from Bankr's
  public API (`bankrApi.getIndex`): owner = the index's `creator`. Only stock-only indexes (`kind === 'stocks'`, the
  ones Inphinity lists) get rooms. A new room gets a system welcome post with the basket (tickers and target weights)
  and, if there is one, the creator's description labelled "From the index's creator, not Inphinity".
- **Storage:** Vercel Blob (the Feed's store, `src/lib/store.ts`, now with `list`, `delete` and no-overwrite writes).
  `rooms/<index>/room.json`, and one blob per post at `rooms/<index>/posts/<13-digit inverted ms>-<id>.json`, so a
  prefix list comes back newest first and concurrent posts never collide. Without a store, GET serves the welcome post
  and a note, and POST answers 503.
- **Auth:** EIP-191 messages the server rebuilds from the request (index, SHA-256 of the text, time), verified with
  viem's `publicClient.verifyMessage` on Base (EOAs, ERC-1271 smart wallets, ERC-6492 undeployed ones). The signed
  time must be within 5 minutes; the post id is a hash of the author and the signed message, so a replayed signature
  lands on the same key and is refused. Signing is free and sends no transaction.
- **Who posts:** the owner, or any address holding at least `ROOM_MIN_USD` (default $1) of the index at NAV
  (`balanceOf` × `IndexLens.navUsdE18`). Reading is open to everyone. One post per 30 seconds per address; 1–500
  characters, plain text only (never rendered as HTML, links not clickable).
- **Moderation:** the owner or a `ROOM_ADMINS` address can hide a post (kept in storage with who hid it, left out of
  reads). Reports are a follow-up.

**Compliance notes.**
- Posting is refused (HTTP 451) from the US, the UK and sanctioned countries and regions, using the same `restriction()`
  as trading (`src/lib/geo.ts`) on Vercel's `x-vercel-ip-country` / `x-vercel-ip-country-region` headers; the browser
  shows the same read-only state from the middleware's cookie. Reading stays open, like the rest of the app.
- Posters also pass the existing self-attestation (`useEligibility()`).
- Fixed note in the box: "Holders' discussion. Not advice. Not available to US persons." The header says the room is run
  by the creator, not Inphinity; the welcome post labels the creator's text. Nothing in a room implies endorsement by
  Coinbase, Base, Bankr, an issuer or a listed company, and holding an index token gives no rights in the companies.
- Inphinity-written text (the welcome post) states only the basket and the room rules; no performance claims.

## 13. Community coin: the index's creator launches one coin per room, priced in the index (23 Nov 2026; decided by Ramit, built, off until Ramit registers the launchpad)

**Decision (Ramit):** each index room can have one community coin. The index's creator owns it and launches it with
their own wallet, so they are its creator and its fee recipient. The coin is **priced in the index token**
(index-paired): every buy of the coin is paid in the index, so demand for the coin is demand for the index. The coin
attaches to that index's room (`Room.coin`, reserved in §12).

**Options weighed:**

| Option | For | Against |
|---|---|---|
| A. Bankr's own app: index-paired launches | Built by Bankr, with its safety checks (Strength, paused tokens, fresh NAV, a test buy) and one-transaction USDC → index → coin buys | **User launches only: partner-key deploys are refused**, so Inphinity can't launch for the creator or from inside Inphinity; the creator would leave the app; Inphinity earns nothing and can't enforce its location block or wording there |
| **B. Bankr Launch SDK with Inphinity's own launchpad (chosen)** | The creator launches from their own wallet inside Inphinity; any ERC-20 quote (an index is an "unlisted" quote) on a launchpad with `unlistedQuotes` on; a launchpad signer means only launches Inphinity's server approves can use it, so Inphinity's rules (creator only, one per room, pairing safety, location) are enforced onchain; Inphinity's payee earns a share of every trade; fixed terms, locked liquidity, holder rewards; `launchInfo` lets the server verify a coin without trusting the client | We run the approval route and hold a signer key; a one-time 0.01 ETH bond; no built-in swap, so Inphinity builds the trade box; Bankr's index-pairing checks are copied, not inherited (no test buy, no 3% steadiness check); the SDK is new (1.0.0 published 21 Nov 2026) |
| C. BaseStonk | Stock-focused | Its route finder returns "no pools found" for Bankr index tokens, so a coin can't be paired with or routed through an index; its dividend baskets do accept all 7 MAG7 stocks (relevant to a future dividends idea, not to this one) |
| D. Feel.cash | Simple partner and x402 APIs | Pairs with WETH only, so the coin would not be priced in the index |

**The fee split (worked example, Inphinity's launchpad as the setup script configures it).** Each trade of the coin
pays 1%, in the index. `client.plan(…).volumeSplit` on a local fork of Base, for a MAG7-quoted coin:

| Party | Share of each trade |
|---|---|
| The coin's creator (fee recipient) | 0.64% |
| The coin's holders (half of Bankr's cut + 11.67% of the creator side) | 0.13% |
| Inphinity (the launchpad's payee: 20% of what is left after Bankr's cut) | 0.18% |
| Bankr | 0.05% |

Holder rewards are paid in the index (Bankr converts to BNKR only for quotes it lists). The first 20 seconds open at
a 50% fee falling to 1% (snipe protection). Supply 1,000,000,000; 15% vests to the creator (30-day cliff, 1 year),
the rest is sold in the pool from the opening value (default $10,000 of the index at NAV); 2% wallet cap for 24 h;
liquidity locked; auto-LP off (an unlisted quote needs a floor and cap per token).

**The creator-only rule.** Only the address Bankr's API reports as the index's `creator` can launch, from that
wallet (the approval binds the launcher, the one account that can send it). The creator is the only fee recipient
and the vesting recipient; the metadata link is Inphinity's route for that index and is fixed (no metadata admin). The
server attaches a coin only after reading it onchain: Inphinity's launchpad, launcher = the room's owner, quote = the
index. One coin per room, enforced twice: the approval route refuses a second launch, and `coin.json` is written once.

**How it works** (`src/lib/community.ts`, `src/lib/community-server.ts`, `api/community/authorize.ts`,
`api/coin-metadata.ts`, the rooms API's `coin` action, `src/components/CommunityCoin.tsx`,
`scripts/community-launchpad.ts`):
- Setup (Ramit, once): `scripts/community-launchpad.ts` registers the launchpad (payee, signer, branding link; 0.01 ETH
  bond) and configures it (fee 1%, snipe 50% → 1% over 20 s, auto-LP default 0, supply 1B, unlisted quotes on, takeover
  off). It simulates by default; `--send --account <keystore>` signs through `cast`.
- Launch: the owner's panel computes `startFdv` from the opening value and `IndexLens.navUsdE18`, runs `client.plan()`
  (which asks `/api/community/authorize` for an approval, so refusals show before anything is signed), shows the
  split and terms in words, asks for the confirmation, then `client.launch()` and POSTs `{action: 'coin'}`.
- Trade: the coin card quotes with the V4Quoter and swaps with the Universal Router (`V4_SWAP` single hop) through the
  coin's pool (`fee` = dynamic flag, tick spacing 200, Bankr's launch hook; the browser checks the key's pool id
  against the stored one), with the SDK's `encodeHookData` and `swapGasHeadroom`. Buying the index first is the
  index's own Buy box. A one-step USDC → index → coin route is a follow-up.
- Off by default: with `VITE_COMMUNITY_LAUNCHPAD_ID` unset the owner sees "Community coins are being set up"; with
  `COMMUNITY_LAUNCHPAD_ID` / `COMMUNITY_SIGNER_KEY` unset the approval route answers 503 and `coin` answers 503.

**Open compliance question (for Ramit to ask Base before launch).** A community coin is a freely tradable token that
anyone can buy in its Uniswap pool from any wallet, outside Inphinity's location block. Inphinity blocks the US, the
UK and sanctioned regions in its own UI and approval route and the coin's text says it is not available to US
persons, but the pool itself can't be geofenced. The Stocks Maxxing rules exclude projects that "enable trading for US
users". Does a creator-launched coin, priced in an index of tokenized stocks and tradable onchain by anyone, count?
Ask Base before turning community coins on. Wording: the coin is the creator's, not Inphinity's; Inphinity does not
launch, endorse or promote it; it gives no rights in the index, its basket or any company; not advice.
