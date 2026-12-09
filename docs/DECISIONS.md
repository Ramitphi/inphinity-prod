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

## 45. An iOS app in native SwiftUI: read-only v1 with widgets and a Live Activity (1 Dec 2026; asked by Ramit)

**Why.** Ramit (1 Dec): "build an iOS version of it, build in Swift", and play with iOS-specific visual cues. We read
that as the things only iOS has: Home Screen and Lock Screen **widgets**, and a **Live Activity / Dynamic Island** that
follows an index. The web app already works on phones (with the "best on desktop" notice, §39, and WalletConnect, §41);
the app's job is to be glanceable and native, not to duplicate trading.

**Options weighed: the stack.**

| Option | For | Against |
|---|---|---|
| **A. Native SwiftUI (+ WidgetKit, ActivityKit, App Intents, Swift Charts)** | Widgets, Lock Screen and Live Activities are SwiftUI-only anyway; native feel, Dynamic Type, VoiceOver; no dependencies | A second codebase in a second language; models and maths re-written in Swift |
| B. React Native / Expo | Reuse TypeScript (`src/lib`) and some React skills | Widgets and Live Activities still need Swift targets; native-module glue; Expo config plugins for each extension |
| C. Capacitor wrapper of the web app | Fastest; same UI | Feels like a website; Apple rejects thin web wrappers (guideline 4.2); widgets still need Swift |

**Chosen: A** (Ramit asked for Swift; and the showcase features would need Swift in any option). To limit the second
codebase, the Swift side reads only our own public routes (`/api/indexes`, `/api/index-detail`, `/api/nav-history`,
`/api/nav-change`, `/api/feed`, `/api/pnl`), so Bankr, RPC and indexer logic stays in TypeScript on the server; Swift
re-implements only formatting and small maths, each tested against the web's outputs.

**Options weighed: what v1 does.**

| Option | For | Against |
|---|---|---|
| **A. Read-only: prices, baskets, Feed, watch-only Portfolio; trading opens inphinity.trade in Safari View** | No keys, nothing signed in the app; simplest App Store review under guideline 3.1.5; ships now | A hop to the browser to trade |
| B. In-app trading with WalletConnect (Reown AppKit for Swift) | One place to trade | Swift port of the swap encoding, Permit2 and the eligibility gate; Apple expects a trading app to come from the licensed organisation and be offered only where allowed; much more review risk |
| C. An embedded wallet (keys on the device) | Smoothest trading | Custodial-adjacent; key management, recovery and compliance burden; against "the app holds no keys" |

**Chosen: A for v1; B is the next phase** (plan below).

**As built (`ios/`, README there):**
1. **XcodeGen project** (`ios/project.yml`): app `trade.inphinity.app` and widget extension `trade.inphinity.app.widgets`,
   iOS 17+, iPhone only, no third-party dependencies. The `.xcodeproj` is generated, not committed.
2. **`InphinityKit`** (local Swift package, no UIKit): Codable models of each route, an API client with an injectable
   transport, formatters matching `src/lib/format.ts`, NAV maths (change, chart domain, sparkline, downsampling),
   average-cost P&L matching the web's Portfolio (value = tokens × NAV per token; no P&L when the history is incomplete),
   the Feed's index matching, and the compliance text. 40 XCTest tests against responses saved from www.inphinity.trade.
3. **App:** Indexes (NAV per token from the detail route, 24h change from `/api/nav-change` like the web, 48-hour line,
   basket bar, the web's three sorts, pull to refresh with a haptic); index page (Swift Charts with Hour / Day / Week
   and drag-to-read, four facts, basket map and table, status notices, "Trade on inphinity.trade" in SFSafariViewController,
   share link, "Follow on Lock Screen"); Feed; Portfolio; About with the Disclosures and widget how-to. Deep links
   `inphinity://index/0x…` from widgets and the Live Activity.
4. **Widgets:** small (one index: NAV per token, 24h change, 24-hour line; index picked via an App Intents
   `WidgetConfigurationIntent` whose list is the live index list), medium (top three by USD held), Lock Screen inline,
   circular and rectangular. Timelines refresh every 15 minutes (the API's 24h change is CDN-cached for 10); a failed
   fetch shows the last good snapshot marked "Last seen …".
5. **Live Activity / Dynamic Island:** started from an index page; the app updates it every minute while open; it goes
   stale after 20 minutes away and iOS ends it within 8 hours.
6. **Design:** the web's tokens, with dark tokens of our own (paper #0A0A0A, ink #F2F2F2, signal #7C7CFF, gain #4CC38A,
   loss #FF7A6B); Space Grotesk and JetBrains Mono bundled (SIL OFL 1.1 allows it) as static instances, Dynamic Type via
   `relativeTo:`; hairline rules, square corners, VoiceOver labels on rows, the chart and every widget.

**Smaller decisions.**
- **Feed without a mandate.** The web Feed turns each story into one action under the user's rules (`mandate.ts`) and
  an AI pick. The app has neither in v1, so it never says "buy": it links each story to the index holding the most of
  the story's companies (`storyExposureBps`, same thresholds), labels a loose fit (under 25%) "holds a little of it",
  and says when no index holds them. Ported mandate + AI picks can follow once the app has a place to set rules.
- **Watched wallet stored in UserDefaults, not Keychain.** An address is public, not a secret; Keychain adds nothing
  but complexity. It stays on the device (not synced to iCloud), is sent only to `/api/pnl`, and "Forget this wallet"
  removes it. No seed phrase or key is ever asked for, and the entry screen says so.
- **No analytics in the app** in v1 (privacy label "Data Not Collected"). If we add events later, they follow §35:
  through one file, no addresses, hashes or exact amounts, and an App Privacy update.
- **No App Group** in v1: widgets fetch for themselves and cache in their own defaults, so signing needs only a team.
- **App Store availability:** leave the US and its territories, the UK and sanctioned regions out in App Store Connect
  (the web still checks location for trading); keep the footer and Disclosures; review notes say non-custodial, no
  in-app transactions (guideline 3.1.5).

**Plan for phase 2: in-app trading with WalletConnect.**
1. Enrol in the Apple Developer Program as an **organisation** (D-U-N-S) and confirm with counsel where in-app trading
   may be offered; keep the same country exclusions.
2. Add **Reown AppKit for Swift** (SPM) with our existing `VITE_WALLETCONNECT_PROJECT_ID`; register the app's
   universal link / redirect so wallets (Coinbase Wallet, Rainbow, MetaMask) return to it (the relay reconnect lesson
   of §41 applies).
3. Don't port the swap encoding: add server routes that return **unsigned transactions** (quote + calldata for buy,
   sell and redeem, reusing `src/lib/bankr.ts` and the Builder Code suffix), so the app only asks the wallet to sign
   and send what the server built and simulated. Keep the 1% slippage floor and the cost guard.
4. Eligibility gate in-app: the same self-attestation, plus a server check of the request's country (the middleware's
   logic) before a transaction is built.
5. Then push-updated Live Activities (APNs from a Vercel cron when an index moves), and an App Group so the app can
   hand widgets the watched wallet's value.

**Limits found while building.** The session had no Xcode: `InphinityKit` was built and tested on Linux in the
`swift:6.0-noble` Docker image (also clean in Swift 6 language mode); the SwiftUI app and widget files were only
syntax-checked, and `xcodegen` was not run. A Swift 6.0 runtime bug (`async let x = try? …` inside a task group crashed
with "freed pointer was not the last allocation") was found by the tests and avoided with small non-throwing helpers.

**Update, 4 Dec (asked by Ramit after a first run on his iPhone in Dark Mode): one brand blue, and a theme switch.**
Dark mode had swapped the brand blue #1A1AFF for a lifted #7C7CFF, which read as purple and made the app feel like a
different product. Now `Ink.signal` is #1A1AFF in both modes for every solid fill (buttons, bars, markers, selected
borders; white on it is 8.6:1). Blue *text and icons* use a new `Ink.accent`: #1A1AFF in light, ink-white #F2F2F2 in
dark, because #1A1AFF text on near-black is about 2.3:1 and unreadable; the website keeps blue for fills the same way.
Options weighed: keep a lifted blue for dark text (still violet at any readable lightness) vs white text with blue
fills (chosen). A sun / moon button at the top right of every tab (and About → Appearance) picks Match iPhone, Light or
Dark, saved on the device and applied to every window through `overrideUserInterfaceStyle`, so sheets and Safari View
follow it.

## 46. iOS Create tab: design natively, create through a swappable `IndexCreating` (2 Dec 2026; asked by Ramit)

**Why.** Ramit (2 Dec) asked for a Create tab in the iOS app that works like the web's Create (§19, §23, §43): three steps
(Basket → Name & rules → Review & create), presets including "Mag 7, live market cap", weights with − / + and typed
percents, the eligible-stock tiles with Depth 2%, the ticker check, rebalancing and fee options with the split preview,
the first-buy floor, and quote-create blockers in plain words. A separate session is building wallet connection and
signing for the app (`claude/ios-wallet`), so this work had to stop exactly where signing starts.

**Options weighed: where the create happens.**

| Option | For | Against |
|---|---|---|
| A. Native create now (build-create, check, sign in the app) | One place, no browser hop | Needs a wallet in the app, which is the other session's job; would duplicate its signing, gas, Builder Code and approval-warning work; App Store guideline 3.1.5 review changes (§45) |
| **B. Native design + review, then `IndexCreating`; the default implementation hands off to the web, pre-filled** | Everything up to signing is native and tested; no keys, no transactions in the app; the wallet session swaps in a signer without touching the UI | Until then, one hop to Safari View, and the website asks for the attestation again (Safari View doesn't share Safari's storage) |
| C. Only a button that opens inphinity.trade/create | Nothing to build | Not a native tab; nothing reusable for the wallet phase |

**Chosen: B.** `IndexCreating` (`InphinityKit/IndexCreating.swift`) takes a `CreateRequest` (the web's `CreateBody`
plus each component's Bankr symbol) and returns `.handedOff(URL)` or `.created(index:, transaction:)`. The default,
`WebHandoffCreator`, opens `https://inphinity.trade/create?basket=…&review=1` in Safari View.

**The web side: a full basket by URL.** The web already took `?basket=SYM:bps,…&name=&symbol=&firstBuy=` (Feed
proposals) and `?with=` (Stocks page), but not the rules. Added, in a new `src/lib/create-form.ts` (pure functions,
with tests): `rebalance` (auto-monthly | auto-drift | manual | off), `drift` (10–200 in steps of 10), `fee` (25, 50, 75
or 100 bps), `holders` (0–100%) and `review=1` (open on step 3 once the basket, name and a free ticker check out).
Anything out of range is dropped, so old links behave as before. The same file now holds the form's rules that
`Create.tsx` used inline (equal split, validation messages, the TOTAL line, the fee split, the request body) so the
iOS tests can compare against the web's own functions; `Create.tsx` behaves as before (checked with Playwright on the
production build against live Bankr data: the full link opens Review with name, ticker, drift 70%, fee 0.75%, holders
25%, MU 40% / NVDA 60% and first buy 150.5; an old Feed link still opens on Basket).

**Options weighed: how the app reads Create data.**

| Option | For | Against |
|---|---|---|
| **Bankr's public API directly** (components, create-config, ticker, quote-create) | Same calls and answers as the web; public, free, CORS-enabled; no server code | Breaks §45's "the app only reads our routes" for these four; Bankr rate-limits per IP (one phone is far below it) |
| New `/api/create-*` routes on inphinity.trade | One origin; CDN caching | More server code to keep in step with Bankr; the ticker check and quote are per-user and uncacheable anyway |

**Chosen: Bankr directly**, read-only (`BankrAPI`); build-create is not in the app. Mag 7 prices come from the seven
Chainlink feeds through our existing `/api/rpc` (read methods only, §18), as the web reads them.

**Location for the gate.** The web's middleware sets the `inphinity_geo` cookie (Vercel IP geolocation) on every page
response. The app sends `HEAD https://www.inphinity.trade/create` and reads that cookie (`Geo.fromSetCookie`), then
applies the web's rules, ported (`Geo.restriction`, `Geo.entryGate`): blocked in the US and territories, the UK and
sanctioned countries/regions; elsewhere, and when unknown, the attestation is required. Weighed against a new
`/api/geo` route (more server code for the same signal) and the device's region setting (not a location). The
attestation is stored on the device (`create.attestedAt`), like the web's localStorage flag. The website checks again
after the hand-off.

**Smaller decisions.**
- **Quote for a watched wallet.** With no wallet in the app, the Review step quotes for the Portfolio tab's watched
  address (read-only) and says so; with none, it says what a quote would show and that the website quotes again. A
  watched wallet without USDC gets `INSUFFICIENT_BALANCE` and `sharesOut: "0"` (seen live, 2 Dec): shown as a note, not a
  stop, since another wallet may sign on the website. Every other blocker stops the button, in plain words
  (`CreateBlocker.plainText`; `webText` is the web's `describeBlocker` exactly).
- **Exactness.** Swift ports (`CreateRules`, `Units.parse`, `Mag7`, `Geo`, `CreateLink`) are tested against
  `Fixtures/create-web.json`, written from the web's functions by `bun scripts/ios-create-fixtures.ts`: equal splits for
  1–20 stocks, `toWeightsBps` (including the floor and a live Mag 7 feed answer, to the bps), the fee split for every fee
  × holders' share, every validation message, viem's `parseUnits` rounding, blocker text, geo rules, the request JSON
  (body and quote-create body, compared as JSON) and the hand-off URL byte for byte.
- **Privacy.** The watched address now also goes to Bankr for the quote, and the app asks inphinity.trade for the
  country: the in-app Data disclosure says so; still no analytics.
- **Not ported:** the web's sidebar summary (the Review step and the Basket bar cover it), the USDC balance and ETH
  checks and the approval warning (wallet session), and the `with=` pre-select (no entry point in the app yet).

**How the wallet work plugs in.** Implement `IndexCreating` and inject it; the UI needs no change:

```swift
struct WalletIndexCreator: IndexCreating {          // name as the wallet session likes
    let wallet: AppWallet                            // the wallet session's connected-account type
    func create(_ request: CreateRequest) async throws -> CreateResult {
        // 1. POST api.bankr.bot/indexes/build-create with AccountCreateBody(account: wallet.address, body: request.body)
        // 2. Check it like the web's checkBuildCreate (src/lib/create-check.ts, H-1): decode every transaction, compare
        //    with request.body and the account, refuse anything else
        // 3. Show the approval warning (§43), then sign and send in order, with the Builder Code suffix and our gas rule (§40)
        // 4. Read the new vault from the receipt (createdVault) and return .created(index:, transaction:)
    }
}
// RootView:
CreateView().environment(\.indexCreator, WalletIndexCreator(wallet: wallet))
```

The Review step runs the location and attestation gate before calling either creator, and switches its button hint
and notes when `\.indexCreator` is set. Two small follow-ups for that session: quote with the connected address
instead of the watched one (`CreateReviewStep.account`), and treat `INSUFFICIENT_BALANCE` as a stop once the signer is
the quoted wallet (`hardBlockers`). App Store notes then follow §45's phase-2 plan.

**Limits.** Linux session: `InphinityKit` built and its 66 tests pass on Swift 6.0.3 in Docker (also clean in Swift 6
language mode); the SwiftUI Create files were syntax-checked only (`swiftc -parse`), not compiled against the iOS SDK
or run in a simulator. The `HEAD` + `Set-Cookie` read was checked with curl, not on a device.

## 47. iOS: connect a wallet and trade in the app, with WalletConnect (2 Dec 2026; asked by Ramit)

**Why.** Ramit (2 Dec): add wallet connection to the iOS app, and behind it buy, sell, redeem, create and claim, signed
in the user's own wallet. This is phase 2 of §45, built on branch `claude/ios-wallet` on top of the v1 app
(`claude/ios-app`, PR #68) and the Create tab (`claude/ios-create`, PR #69, §46). The Create tab owns the Create UI,
its rules and Bankr's read calls; this work owns the wallet, build-create, the checks, signing and the approval
warning, and plugs into the Create tab through its `IndexCreating` protocol.

**Options weighed: how the app reaches a wallet.**

| Option | For | Against |
|---|---|---|
| **A. Reown AppKit for Swift (WalletConnect v2)** | One SDK for MetaMask, Rainbow, Trust, the Base app / Coinbase Wallet and 400+ others; Reown's wallet picker (installed wallets first, QR for another device); the same project and relay as the web (`VITE_WALLETCONNECT_PROJECT_ID`) | A large dependency (Reown's packages, its Yttrium binary, QR code, Coinbase SDK); relay sockets drop while the user is in the wallet app (§41) |
| B. Raw WalletConnect Sign SDK, our own picker | Smaller surface; full control | We'd rebuild the wallet list, deep links, QR and pairing UI that AppKit already has and keeps current |
| C. Coinbase-only (Coinbase Wallet SDK / Base Account) | Native handoff to the Base app, no relay | Leaves out MetaMask, Rainbow and the rest; the Coinbase Wallet mobile SDK is in maintenance and Base Account's SDK targets the web (no maintained Swift SDK found on 2 Dec 2026) |
| D. An embedded wallet (keys on the device, or an MPC provider) | Smoothest flow | Keys or a key provider in the app: custody questions, recovery, a vendor; against "the app holds no keys" |

**Chosen: A, WalletConnect only.** Reown AppKit `2.4.0`, pinned exactly in `ios/project.yml` (released 14 Sep 2026; 2.4.1
from 26 Nov was under two weeks old). AppKit can also talk to Coinbase Wallet through the Coinbase SDK; that is turned
off (`coinbaseEnabled: false`) so every wallet, the Base app included, goes through the one WalletConnect path that the
transaction code and tests cover. Reown's own examples use Starscream for the relay socket; the app uses a 70-line
`URLSessionWebSocketTask` adapter instead (no extra dependency; the relay reconnects it after the wallet app, §41).
The crypto provider uses InphinityKit's Keccak and refuses signature recovery (only sign-in-with-Ethereum needs it,
and the app doesn't ask for that).

**Options weighed: where transactions are built.**

| Option | For | Against |
|---|---|---|
| **A. In InphinityKit (Swift), byte-identical to the web** | No new server route to trust or keep up; the same checks run on the phone; testable without a phone | A second implementation of the swap encoding, Permit2 logic and create checks |
| B. Server routes that return unsigned transactions (§45's plan) | One implementation (TypeScript) | The app would sign what a server sends: the same trust problem as Bankr's build-create (H-1, §19), now on our side; another route to rate-limit and keep simulating |

**Chosen: A.** Ramit asked for it to mirror the web exactly and be testable; parity is enforced by fixtures generated
from the web code itself (`bun scripts/ios-fixtures.ts`), so a drift fails a test.

**As built.**
1. **InphinityKit `Chain/`** (pure Swift, no dependencies, builds and tests on Linux): `BigUInt`, Keccak-256, an ABI
   encoder and strict decoder (`decodeExact`: decode, re-encode, compare), Bankr's addresses and ABI fragments, the
   Universal Router V4 swap (`SETTLE → SWAP_EXACT_IN_SINGLE → TAKE_ALL`), the V4Quoter call, exact ERC-20 and Permit2
   approvals (30 minutes, renewed under 2), redeem with 0.5% minimums, the FeeSplitter claim, Bankr revert decoding
   and the web's error wording, the cost-vs-NAV guard (fee + 1.5%), the minimum-buy probe, and `CreateCheck` (a port
   of `create-check.ts`: same rules, same refusal text).
2. **Every transaction goes through `TxRunner`** (the web's `useTx().writeRaw`): switch to Base if needed, `eth_call`
   simulation with the Builder Code, `eth_estimateGas` + 35% as the gas limit, plain `eth_sendTransaction` (no
   batching, §40), wait for a successful receipt. The ERC-8021 Builder Code `bc_c8vbycik`
   (`0x62635f633876627963696b0b0080218021802180218021802180218021`) is appended to every transaction's calldata.
   One wallet prompt per step; `StepFlow` shows the steps and retries a failed one on its own, like `useFlow`.
3. **Reads** go to `https://www.inphinity.trade/api/rpc` (the read-method allowlist of §18; a native app sends no
   Origin, which the proxy allows). The wallet sends; nothing is ever sent through our RPC.
4. **Create** goes through the Create tab (§46): with a wallet connected, the app hands its review step a
   `WalletIndexCreator` (the tab's `IndexCreating`) instead of the web hand-off. It asks Bankr's quote-create for the
   connected account, shows the approval-warning sheet in the words of `ApprovalNotice.tsx` (§43), then build-create,
   then `CreateCheck` on every transaction before the wallet sees anything; step titles are the app's own; the result
   is `.created(index:transaction:)` with the vault from the receipt's `IndexCreated` event. After create, redeem or
   claim the app posts `{kind, hash}` to `/api/activity` (§44).
5. **Eligibility gate before Buy and Create** (§20): the trade sheet uses `GET /api/geo` (new, below) for the
   location restriction, and the Create tab's review step keeps its own gate (§46); the self-attestation is stored on
   the device under one key (`create.attestedAt`) shared by both, so it is asked once; Sell, Redeem and claims stay open everywhere; the exit notice shows
   in restricted places. The Disclosures text now says the app prepares transactions for the user's wallet to sign.
6. **`GET /api/geo`** (new): `{ blocked, unknown }` from Vercel's `x-vercel-ip-country(-region)` headers, through
   `geoAnswer` in `src/lib/geo.ts` (the same `restriction` as the middleware). The country itself is never returned;
   `cache-control: private, no-store`. Tested in `src/lib/geo.test.ts`.
7. **UI:** Buy / Sell / Redeem buttons on the index page open a trade sheet (amount, quick amounts, minimum buy, quote,
   cost vs NAV, 1% minimum, redeem preview, status and stale-price notices, the stepper, a success summary with
   Basescan); Portfolio shows the connected wallet
   (short address, wallet name, Disconnect, wrong-network notice) instead of the watched one, plus "Earned as a
   creator" with a claim. Watch-only stays for anyone who doesn't connect.
8. **Build config:** the Reown project ID comes from `ios/Config/Secrets.xcconfig` (git-ignored; an example file is
   committed) into Info.plist `ReownProjectID`; without it the app runs and Connect says it isn't set up. An App Group
   `group.trade.inphinity.app` holds WalletConnect's session storage. Wallet URL schemes are listed for Reown's
   "installed" badges; wallets return to `inphinity://`.

**Tested (no transaction sent, nothing signed, no key).** `swift test` in InphinityKit: 95 tests with the Create tab's
merged in, among
them byte-for-byte checks of every encoder against the web fixtures (live MAG7 pool key, quote and redeem preview),
44 build-create cases with the web's exact answers, gas buffer, slippage, Permit2 approval cases, cost guard, geo and
gates, revert decoding, the runner (suffix on simulation, estimate and send; gas +35%; no wallet prompt after a failed
simulation; wrong network; rejection) and the step flow's retry. With `INPHINITY_LIVE=1`, Swift-built buy, sell and
redeem calldata (with the Builder Code) succeed in `eth_call` simulation on Base mainnet with state overrides, a
minimum above the quote reverts, and the FeeSplitter answers an empty claim with `NothingToClaim`; reads through
`/api/rpc` work without an Origin. The SwiftUI and Reown code could not be compiled here (Linux, no iOS SDK): it was
parsed, the non-UI parts were type-checked against stubs, and the Reown calls were checked against the 2.4.0 sources.
XcodeGen 2.48.0 (built on Linux) generates the project from `project.yml`: reown-swift at exactly 2.4.0, both products
linked to the app, `Config/Base.xcconfig` as the base configuration, the App Group entitlement and `ReownProjectID`.

**App Store (guideline 3.1.5 and the geo gate).** 3.1.5(b) allows wallet apps and apps that let people trade
cryptocurrency, but (iii) an app that facilitates transactions must come from the developer that offers the service and
be offered only where that is licensed or allowed. So: enrol as an **organisation**, keep the US and its territories,
the UK and sanctioned countries out of the App Store availability list, keep the in-app geo gate and attestation as a
second layer (App Store storefront is not location), and say in the review notes that the app is non-custodial (keys
stay in the user's wallet app; every transaction is shown and signed there), reads public data, and prepares Bankr
index-token trades the user signs. Have counsel confirm before submitting; the read-only v1 (§45) can ship first.

**Smaller decisions.**
- **Shared names with the Create tab.** Its `BankrAPI`, `CreateBody`, `Geo` and `Units` are kept; this work adds
  `BankrAPI.buildCreate`, `Geo.Answer` / `Geo.gates` for the trade sheet, and its own `TokenAmount` (BigUInt amounts).
  The Create tab still reads its location from the middleware cookie (`HEAD /create`); it could move to `/api/geo`.
- **Watch-only stays.** Connecting replaces the watched address on Portfolio while connected; disconnecting brings it
  back. A watched address is never used to send anything.
- **Wrong network:** the session asks for Base only; if the wallet is elsewhere, the runner asks it to switch
  (`wallet_switchEthereumChain`) before each transaction and stops with a plain message if it can't.
- **No batching, no paymaster**, as on the web (§40). **No analytics** added: the app still sends none.
- Found while testing: `scripts/bankr-simulate.ts` fails on MAG7 today because it sells back the whole 100-USDC buy in
  one go (the V4Quoter reverts); the Swift live test sells a tenth. Not changed here (web script; separate fix).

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

## 50. iOS: product-flow UI tests, two bugs they found, and the road to TestFlight and the App Store (8 Dec 2026; asked by Ramit)

**Why.** Ramit (8 Dec): run the whole app the way a person uses it (product flow and functional testing), and say
what's needed to publish it, from TestFlight to live.

**Options weighed: how to test the flows.**

| Option | For | Against |
|---|---|---|
| **A. XCUITest suite in the repo (`ios/InphinityUITests`), run on Ramit's Mac over Remote Control** | Repeatable (⌘U or `xcodebuild test`); screenshots at every step; catches regressions later | Needs a Mac; a Linux session can't run it |
| B. Ramit taps through by hand from a checklist | No code | Not repeatable; slow; misses VoiceOver-level bugs |
| C. A hosted device farm | Many devices | Paid account; uploads the app to a third party |

**Chosen: A.** Nine flows, all read-only, against live data:
1. Indexes list and sorts.
2. The MAG7 page: chart ranges, weights, About.
3. SPACE's page.
4. Buy, up to the eligibility gate and "Connect wallet".
5. The Sell and Redeem sheets.
6. Feed: stories and Your rules.
7. Create: basket, rules and review. It stops before "Create … onchain".
8. Portfolio: a bad address is refused, then a public wallet is watched and forgotten.
9. Stocks → Create, and More → About → Disclosures plus dark mode.

No test connects a wallet or signs anything. The project now carries Ramit's team ID (`8Y6UQT92XH`) in `project.yml`,
so regenerating the project with `xcodegen` no longer drops his signing.

**What the first run found.**
1. **An index with a half-basis-point fee split dropped out of the app.** SPACE gives holders 35% of a 0.30%
   creator cut, so Bankr reports creator 19.5 bps and holders 10.5 bps. `IndexDetail.Fees` and `QuoteCreate.Fees`
   were `Int`, so SPACE's detail failed to decode, and the store dropped it without a message. Its card showed a
   basket with no weights, and its page and trading couldn't load. Create's quote would fail the same way for any
   holder share that gives a half basis point. Fix: both are `Double`, with `Fmt.bps(Double)` printing `0.195%`.
   There's a regression test over every live index's detail, plus a UI flow that opens SPACE.
2. **The "Inphinity" wordmark was cut to "I…"** on every tab. On iOS 26 and later, a leading toolbar item gets a
   round glass button sized for an icon. Fix: the wordmark keeps its full width (`fixedSize`) and drops the shared
   glass background (`sharedBackgroundVisibility(.hidden)`, iOS 26+).
3. **Small:** while a card's details load, VoiceOver read the placeholder basket as "0.01%" per stock. It now reads
   only the tickers until the weights are known.

**Publishing (full checklist in `ios/RELEASE.md`).** The decision for Ramit is what 1.0 ships:

| Option | Review risk | Notes |
|---|---|---|
| **A. 1.0 read-only, in-app trading in 1.1** | Low | Matches §45's original reasoning. Trading opens inphinity.trade. A build flag switches the wallet off |
| B. 1.0 with in-app trading (§47) | Higher | Guidelines 3.1.5(iii) and 3.2.1(viii) expect the licensed provider, as an organisation, to submit trading apps; needs counsel's view first |

**Recommended: A** (not decided; Ramit's call). Whichever is chosen, these are needed:
- An organisation Apple Developer account, which takes a D-U-N-S number.
- A privacy manifest.
- Privacy and support pages on the site: `/privacy` and `/support` fall through to the home page today.
- The version set to 1.0.0.
- A crisp icon.
- Export-compliance answers, since WalletConnect uses its own encryption.
- 6.9" screenshots (the UI tests can produce them).
- App Store availability without the US, the UK and sanctioned regions.

## 51. Submitting the trading build to Apple honestly, and worded to be approved (9 Dec 2026; asked by Ramit)

**Why.** Ramit (9 Dec): a competitor's external TestFlight beta (Basquet) says "trades are simulated" but trades real
funds. He asked for the honest version: submit our real trading build to Beta App Review, disclose exactly what it
does, and present it so it has the best chance of approval.

**Options weighed.**

| Option | For | Against |
|---|---|---|
| A. Describe trading as "simulated" and switch it on later (what Basquet appears to do) | Likely passes beta review | Undisclosed features (guideline 2.3.1) can end in removal and account termination; full App Store review is stricter. **Not done** |
| **B. Submit the real trading build, disclosed, with compliance in plain view and in-app index creation handed to the website** | A rejection costs a day and no penalty; the notes answer the guideline questions before they're asked | Rejection is still likely from an individual account (estimated 30–50% approval for external beta) |
| C. External testers get a practice mode only | No review risk | No real-trading feedback from outside the team |

**Chosen: B, with C as the fallback if rejected.** Changes:
- **In-app Create is off in review builds** (`INPHINITY_IN_APP_CREATE`, read through `Features.inAppCreate`). Launching
  a token is what guideline 3.1.5(iv) is strictest about, so Create designs the basket and hands it to inphinity.trade,
  the same path it already takes without a wallet. Internal builds can turn it on.
- **Privacy manifests** (`PrivacyInfo.xcprivacy` for the app and the widget extension). No tracking. UserDefaults
  reasons `CA92.1`, plus `1C8F.1` for the app group WalletConnect uses. Uploads without one draw ITMS-91053.
- **A privacy and support page on the website** at `/privacy` and `/support`. External TestFlight needs a privacy
  policy URL, and the App Store needs a support URL. Contact `support@inphinity.trade`, which Ramit must create.
- **Copy:** "USDC ready to invest" now reads "USDC in this wallet". The rest of the app's copy already avoids "invest
  in", "own shares" and promised returns.
- **`ios/review/README.md`:**
  - every TestFlight field ready to paste,
  - review notes written for US-based reviewers, who will see buying geo-blocked (that's the restriction working),
  - a 90-second demo video script,
  - draft replies to the 3.2.1(viii), 3.1.5 and "couldn't test" questions.

## 52. iOS in step with the website: design canvas row D, built in SwiftUI (5 Dec 2026; asked by Ramit)

*Numbered §48 on the iOS branch until 10 Dec 2026; renumbered when merging `main`, where §48 and §49 were taken first.*

**Why.** Ramit (4 Dec): the iOS app should match the website's design and be made for the phone. The plan was drawn
first as row D of the design canvas (13 phone boards, light, plus two dark for reference); Ramit approved it ("that's
what I was looking for … from the UI part, you can make exact same what you have laid out on canvas") and asked for a
theme switch at the top that starts from the phone's own setting.

**Answers that set the scope.** Feed Buy / Create work in the app (yes); About moves to the ••• menu and a Stocks tab
takes its place; every screen supports both light and dark.

**What changed, screen by screen.**

- **Top bar on every tab:** the `Inphinity▪` wordmark, a one-tap sun / moon that flips to the other theme, and a •••
  menu (About & disclosures, Appearance, Widgets, wallet, version). Appearance defaults to Match iPhone, so the app
  opens in the phone's theme; touching and holding the sun / moon goes back to Match iPhone.
- **Indexes (D1):** a card per index with NAV per token large, the 24h chip, a 48-hour line, the grey % bar and two
  buttons (What's inside, Buy — Buy opens the index with the buy sheet); a last card to build your own.
- **Index page (D2–D3):** the tab bar hides and a buy bar takes its place ($25 / $50 / $100 / $250 and "Buy $50 of X");
  the boxed chart with Hour / Day / Week, dotted fill and a drag reader; the basket as a map in ink-to-paper shades;
  four facts as big words; "About this index" and "Weights, prices and how it works" as pushed pages; Sell · Redeem
  as one line. Bell (Live Activity) and share in the top bar.
- **Trade sheet (D4):** segmented Buy / Sell / Redeem, amount with Balance and Max, quick amounts, "Where it goes" (the
  basket bar with the dollars per stock), the numbers as key-value rows, one button. Opens with an amount pre-filled.
- **Feed (D5–D6):** rules in one line with Edit rules (four chip questions), Moves / Maybe / News with counts, a card
  per story with the move under it, skip with undo, folded off-interest stories, the disclaimer.
- **Create (D7):** one-line step strip, a four-column stock grid, chip presets; takes a basket handed over from the
  Feed or the Stocks tab.
- **Portfolio (D9–D10):** the total large, P&L chips, where the money sits, USDC ready to invest, a card per holding
  with Buy / Sell / Redeem; a connect-or-watch screen when no wallet is connected.
- **Stocks (D8, new):** every stock Bankr allows in an index, its 2% depth, which indexes hold it, and Build.

**Functionality the design needed (flagged to Ramit).**

| Change | Why | What it leaves out |
|---|---|---|
| The Feed's rule engine ported to Swift (`InphinityKit/Mandate.swift` from `src/lib/mandate.ts` + `feed-order.ts`), tested against the web's own answers (`scripts/ios-mandate-fixtures.ts` → `mandate-web.json`, `MandateTests`) | The Feed cards need a proposal per story; iOS had none | The AI pick (and its confidence squares), the source interleave and "N more from …": the app shows the rules' proposal, as the site does when the AI picks fail |
| Rules stored on the phone (`feedMandate` in UserDefaults) | Same as the site's local storage | Not synced with the site |
| Feed Buy and Create act in the app | Ramit: yes | — |
| Tab bar hidden on the index page | The buy bar needs the bottom edge | Back to switch tabs |
| About in the ••• menu, Stocks tab added | Ramit's answer | — |

**Options weighed: where the theme switch lives.** A three-way picker in the menu only (hidden, two taps); a one-tap
toggle plus the picker in the menu (chosen: the common case is one tap, Match iPhone stays one touch-and-hold away);
a segmented control on a settings screen (the app has none).

**Not verified in the session.** No Swift toolchain here (the swift Docker image can't be pulled), so nothing was
compiled. Ramit: `cd ios && xcodegen && open Inphinity.xcodeproj`, build, and `cd ios/InphinityKit && swift test`.
