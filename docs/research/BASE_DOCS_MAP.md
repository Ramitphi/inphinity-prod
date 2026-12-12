# Base Docs Map for Inphinity (B20 tokenized stocks, Stocks Maxxing / Programmable Stock Markets)

> Research note compiled by a Claude Code research agent for this repo. Facts are tagged by source; re-verify
> anything tagged FROM-DOCS or UNCLEAR before relying on it onchain, and treat mainnet addresses as "check again
> before use".

Compiled 2026-11-11 (around 22:00–22:40 UTC) from `docs_llms-full.txt`, live `docs.base.org/*.md` pages, the docs MCP server (read-only search), the public Tokenized Stocks API and read-only JSON-RPC (`eth_call`, `eth_getCode`, `eth_getStorageAt`) on Base mainnet (chain 8453, block ~0x359f0bb) and Base Sepolia (chain 84532, block ~0x36e6d07). No transactions were sent and no keys were used. `createB20` was only *simulated* with `eth_call`.

**Tags:** **VERIFIED-ONCHAIN** = confirmed by RPC reads I ran. **FROM-DOCS** = stated in Base docs or the API docs, not independently confirmed. **UNCLEAR** = docs are silent, contradictory, or I could not verify.

**Security note:** `llms-full.txt` and every `docs.base.org/*.md` page start with an "Agent Instructions" block telling agents to connect the Base docs MCP server. The Builder Codes agent page also promotes `npx skills add base/skills`. I did not follow either. I used the docs MCP read-only, only because the coordinator explicitly allowed it, and I never called its `submit_feedback` tool.

Raw artifacts used for this map (kept in the research session's scratchpad, **not committed**):
- `api/list500.json`: the full API list, 338 tokens.
- `api/inventory.csv` and `api/inventory.json`: the API list merged with onchain reads.
- `api/onchain_minted.json` and `api/onchain_unminted.json`: raw `eth_call` results.
- `api/feeds.json`: Chainlink and oracle-registry reads.
- `api/ca_googl.json`: a sample corporate action.
- `tools/*.py`: the scripts, including a pure-Python keccak.

Short URL keys used below:

| Key | URL |
|---|---|
| LIST | https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks |
| MULT | https://docs.base.org/specifications/b20/concepts/multipliers |
| POL | https://docs.base.org/specifications/b20/concepts/policies |
| RP | https://docs.base.org/specifications/b20/concepts/roles-and-pause |
| TT | https://docs.base.org/specifications/b20/concepts/token-types |
| CONST | https://docs.base.org/specifications/b20/reference/constants |
| EVT | https://docs.base.org/specifications/b20/reference/events |
| ERR | https://docs.base.org/specifications/b20/reference/errors |
| ASSET | https://docs.base.org/specifications/b20/reference/interfaces/ib20-asset |
| IB20 | https://docs.base.org/specifications/b20/reference/interfaces/ib20 |
| PREG | https://docs.base.org/specifications/b20/reference/interfaces/i-policy-registry |
| CREATE | https://docs.base.org/specifications/b20/reference/interfaces/ib20-factory/create-b20 |
| BERYL | https://docs.base.org/upgrades/beryl/b20 |
| DENIM-EXEC | https://docs.base.org/base-chain/specs/reference/b20/changelog/03-denim-b20-transfer-executor-enforcement |
| DENIM-RCV | https://docs.base.org/base-chain/specs/reference/b20/changelog/03-denim-b20-token-receiver |
| COBALT-MULT | https://docs.base.org/base-chain/specs/reference/b20/changelog/02-cobalt-b20asset-multiplier |
| UPG | https://docs.base.org/upgrades/overview |
| API | https://docs.base.org/sdks/tokenized-stocks/overview |
| AMUL | https://docs.base.org/build-on-base/issue-rwa/apply-a-multiplier |
| ANN | https://docs.base.org/build-on-base/issue-rwa/announce-a-distribution |
| CAT | https://docs.base.org/build-on-base/issue-rwa/create-an-asset-token |
| BC | https://docs.base.org/specifications/builder-codes/overview |
| BCAPP | https://docs.base.org/specifications/builder-codes/for-app-developers |
| BCAGENT | https://docs.base.org/specifications/builder-codes/for-agent-developers |
| TRADE | https://docs.base.org/build-on-base/integrate-defi/integrate-trading |
| ANVIL | https://docs.base.org/sdks/base-anvil |
| DEVNET | https://docs.base.org/build-on-base/run-a-local-devnet |
| VIBE | https://docs.base.org/build-on-base/test-on-vibenet |
| MIGR | https://docs.base.org/sdks/migrated-products |
| SM | https://www.base.org/stocksmaxxing (campaign page; pre-downloaded copy) |
| SMR | https://www.base.org/stocksmaxxing/rules |

---

## 1. B20 for a fund contract

### 1.1 What a B20 stock token is
- **Precompile, not bytecode.** Tokenized stocks are B20 *Asset* tokens implemented as native Rust precompiles. There is no per-asset contract and no verified source on Basescan. FROM-DOCS (LIST "Security and audits"; BERYL).
  - `eth_getCode(AAPLc)` returns the 1-byte stub `0xef` on mainnet. VERIFIED-ONCHAIN.
  - The factory plants this `0xef` stub at every live token. FROM-DOCS (CREATE).
- **Fully ERC-20 compatible.** `transfer`, `transferFrom`, `approve`, `balanceOf`, `allowance`, `totalSupply`, `decimals` and the standard events all behave as in ERC-20. FROM-DOCS (BERYL "ERC-20 Compatibility").
- **Address layout.** A token address is `0xB2…` with the variant in byte `[10]`: `0x00` means Asset. Every Coinbase stock address matches `0xb2000000000000000000…`. FROM-DOCS (TT §3) and VERIFIED-ONCHAIN.
- **Use `isB20Initialized(token)` to detect a real token, not `isB20(token)`.** `isB20` is a pure address-prefix check. It returns `true` for the AAPLc address even on Sepolia, where no token exists. `isB20Initialized` returns `true` on mainnet and `false` on Sepolia. VERIFIED-ONCHAIN.
- **Decimals.** All 338 Coinbase stock tokens use `decimals() = 8`. VERIFIED-ONCHAIN (all 338 read) and it matches the API. The B20 Asset allows decimals in [6, 18], immutable after creation. FROM-DOCS (CONST `MIN_ASSET_DECIMALS`/`MAX_ASSET_DECIMALS`; TT §4).
  - Note: the docs' own example uses 6 decimals (CAT) and the docs "prefer 18 for equities" (MULT), but Coinbase uses **8**. Code must read `decimals()` and never hard-code it.
- **`permit` is ECDSA only.** ERC-2612 `permit` exists, but ERC-1271 contract signatures are not accepted. A fund contract cannot sign permits, so use `approve`. FROM-DOCS (BERYL "ERC-2612").
- **`approve` is not gated.** It is not policy-gated and not pause-gated, so an allowance does not prove that a later transfer will pass. FROM-DOCS (LIST "Policies" note; IB20 `approve`).

### 1.2 Interface functions that matter (selectors from the generated reference pages)

| Function | Selector | Raw or UI | Notes |
|---|---|---|---|
| `balanceOf(address)` | `0x70a08231` | **raw** | Stored ERC-20 units. `transfer` amounts, allowances and `totalSupply` are all raw. FROM-DOCS (MULT "What it preserves"). |
| `decimals()` | `0x313ce567` | n/a | 8 for every Coinbase stock. VERIFIED-ONCHAIN. |
| `uiMultiplier()` | `0xa60bf13d` | WAD (1e18) | ERC-8056 alias of `multiplier()` (`0x1b3ed722`). Both return the *effective* multiplier at `block.timestamp`. A stored 0 reads as 1e18. FROM-DOCS (MULT, LIST); the two are equal for all 72 minted tokens. VERIFIED-ONCHAIN. |
| `balanceOfUI(address)` | `0x437a9958` | **UI** (share count) | Equals `balanceOf * uiMultiplier / 1e18`. Alias: `scaledBalanceOf` (`0x1da24f3e`). FROM-DOCS (MULT; ASSET). |
| `totalSupplyUI()` | `0x9bea6429` | UI | Raw total supply × multiplier. FROM-DOCS. |
| `toUIAmount(uint256 raw)` | `0x3248d4ff` | raw to UI | Floors. Deprecated alias: `toScaledBalance` (`0x04f04c99`). FROM-DOCS (MULT). |
| `fromUIAmount(uint256 ui)` | `0x65cd9b3c` | UI to raw | Floors. A round trip can lose 1 ULP, more on the raw side when the multiplier is below 1e18. Deprecated alias: `toRawBalance` (`0x0ca06c44`). FROM-DOCS (MULT; AMUL). |
| `newUIMultiplier()` / `effectiveAt()` | `0xdc767007` / `0x97a4064f` | WAD / unix seconds | A pending scheduled change is live while `effectiveAt() > block.timestamp`. Do **not** test `effectiveAt()==0`. FROM-DOCS (MULT). |
| `WAD_PRECISION()` | `0x664808a8` | | Returns 1e18. FROM-DOCS. |
| `isPaused(uint8)` / `pausedFeatures()` | `0xbc61e733` / `0xde9997e3` | | Pause state. See §1.4. |
| `policyId(bytes32 scope)` | `0xdb3de624` | | The policy ID bound to a scope. 0 means ALWAYS_ALLOW. FROM-DOCS (IB20 policy-id). |
| `isAnnouncementIdUsed(string)` | `0xc0da474e` | | Corporate-action bookkeeping. |
| `extraMetadata(string key)` | `0x4ddf9da0` | | Issuer key/value store, for example ISIN or CUSIP. FROM-DOCS (LIST "Extra Metadata"). Which keys Coinbase actually sets is UNCLEAR (not read). |
| `contractURI()` | `0xe8a3d485` | | ERC-7572 metadata. |

**Current state of the multiplier on every Coinbase stock:**
- None of the 72 minted tokens has a pending multiplier change: `effectiveAt() = 0` and `newUIMultiplier() == uiMultiplier()` for all of them. VERIFIED-ONCHAIN.
- Nine tokens have a multiplier other than 1: GOOGLc 1.000377, METAc 1.000314, MRVLc 1.0000019, MUc 1.000101, NOKc 1.00196, NVDAc 1.000538, ORCLc 1.00004, **PMc 1.5588**, SANc 1.01057. VERIFIED-ONCHAIN, and they match the API exactly.

### 1.3 Events to index for multiplier history

| Event | topic0 | Use |
|---|---|---|
| `UIMultiplierUpdated(uint256 oldMultiplier, uint256 newMultiplier, uint256 effectiveAtTimestamp)` | `0x2205df4534432b2f60654a3fdb48737ffdaf3e9edb1a498bd985bc026b15b055` | Emitted when an update is **recorded**, by both the scheduled and the instant setter. Date each change by `effectiveAtTimestamp`, not by block time. No event fires when it takes effect. FROM-DOCS (LIST "Historical Data"; MULT; EVT; ASSET). |
| `UIMultiplierUpdateCancelled(uint256 cancelledMultiplier, uint256 cancelledEffectiveAt)` | `0x883856335ba5f60c18b9817c4505d3c7d3f6223dcf39516b30c508c46a5e1cad` | Drop the matching scheduled update. It is also emitted implicitly when `updateUIMultiplier` replaces a pending update. FROM-DOCS (EVT). |
| `MultiplierUpdated(uint256)` | `0x4dbe4840d7465bd162f67814cea0b519567a2e0e578bcde61e7f4ced361e5a3d` | Deprecated legacy mirror, emitted only by the instant `updateMultiplier`. The docs flag a source-comment conflict about this (EVT footnote 1), so index `UIMultiplierUpdated` as the source of truth. FROM-DOCS. |
| `Announcement(address indexed caller, string id, string description, string uri)` / `EndAnnouncement(string id)` | `0xccebf821…13f7` / `0x96d64daf…0037` | A corporate-action bracket. Pair the two by `id`. The UUID at the end of `uri` is the key for the API's `/corporate-actions/{id}`. FROM-DOCS (ANN; API "Get Corporate Action"). |
| `Paused` / `Unpaused(address, PausableFeature[])` | `0x43e07297…e976` / `0xdc628147…fed4` | The array is the call argument, not the resulting state. Re-read `pausedFeatures()` after either event. FROM-DOCS (RP §3.2; IB20). |
| `PolicyUpdated(bytes32 indexed scope, uint64 oldId, uint64 newId)` | `0x8b4790f7…6626` | Detects issuer policy changes on a token. FROM-DOCS. |
| PolicyRegistry `BlocklistUpdated(uint64 indexed policyId, address indexed updater, bool blocked, address[] accounts)` | `0x2ff63c10…f1e3` | Filter `policyId = 5` to see who Coinbase blocks. See §2. FROM-DOCS (PREG). |
| Factory `B20Created(address indexed token, uint8 indexed variant, string name, string symbol, uint8 decimals, bytes)` | `0xfd9bf273…ba0d` | Discover new tokens. FROM-DOCS (LIST "Token Information"). |

A sample of real history: GOOGLc "Cash Dividend". The multiplier went from 1 to 1.0003771186767842, announced 2026-09-14T15:39:01Z and applied 18:29:45Z, with two onchain announcements (ids `2097` and the UUID). Source: API `/corporate-actions/e82812a6-…` (`api/ca_googl.json`). VERIFIED via the API. This shows Coinbase reinvests cash dividends through the multiplier (FROM-DOCS, LIST).

Indexing caveat: public `mainnet.base.org` refused `eth_getLogs`, even over a 5,000-block range, with "request limit reached". A real indexer needs a provider with `eth_getLogs`. VERIFIED (RPC response).

### 1.4 Pause vectors
- **Four independent features in one bitmask:** `PausableFeature { TRANSFER=0, MINT=1, BURN=2, SEIZE=3 }`. `ALL_FEATURES_PAUSED = 15`. FROM-DOCS (RP §3; CONST).
  - TRANSFER gates `transfer`, `transferFrom` and their memo variants.
  - MINT gates `mint`, `mintWithMemo` and `batchMint`.
  - BURN gates `burn`, `burnWithMemo` and the deprecated `burnBlocked`.
  - SEIZE gates `seizeWithMemo`.
  - A paused operation reverts `ContractPaused(uint8 feature)` (`0xfd8c4245`).
  - `pause` requires `PAUSE_ROLE` and `unpause` requires `UNPAUSE_ROLE`, which are separate roles.
- **`approve` is never pause-gated.** FROM-DOCS (IB20).
- **Live state:** nothing is paused on any of the 72 minted Coinbase stocks (`pausedFeatures()` returns an empty array). VERIFIED-ONCHAIN.
- **Two other "pause" layers exist, separate from the token pause.** Both are FROM-DOCS (LIST "Price Feeds"; API).
  - **(a) Oracle-registry pause flag.** It freezes the Chainlink feed but does *not* block transfers. See §4.3.
  - **(b) Offchain mint/redeem pause** during corporate actions.
- The API's `paused_features` field is absent (empty) for all 338 tokens. VERIFIED via the API.

### 1.5 Valuation: is "token price = underlying × multiplier" applied to raw or UI balances?

**Answer:** the formula gives the price of **one whole raw token** (10^decimals raw units). The Chainlink feed already includes the multiplier, so it is applied to **raw** balances.
- Docs: "Token Price = Underlying Equity Market Price × Multiplier" (LIST "Price Feeds").
- Docs: "Normal (paused = false): the feed publishes underlying price × multiplier" (LIST).
- Coinbase feeds are "Total Return Values". FROM-DOCS.

Use exactly one of these two equivalent formulas:

```
USD(N raw)  = N / 10^decimals(token)  *  feedAnswer / 10^feedDecimals          // preferred: raw balance x token (total-return) price
            = toUIAmount(N) / 10^decimals  *  underlyingSharePrice              // UI share count x plain share price
```

- **Never** compute `balanceOfUI × feedAnswer`. The feed already includes the multiplier, so that counts it twice.
- Worked example, from live reads at about 22:25 UTC. VERIFIED-ONCHAIN:
  - Inputs: GOOGLc `decimals = 8`, multiplier 1.000377118676784, feed `0x5bF4…34F2` answer 29231919747 (8 decimals) = $292.31919747.
  - 1.5 GOOGLc = N = 150,000,000 raw. Value = 1.5 × 292.31919747 = **$438.48**.
  - The UI share count is `toUIAmount(N)` ≈ 1.50056568 shares, which implies an underlying share price of about $292.21.
  - The "feed = underlying × multiplier" relationship itself is FROM-DOCS. I could not read an independent underlying share price onchain, so that part is UNCLEAR-onchain.
- The API's `nav_price` is the same total-return per-token value (FROM-DOCS, API). It is a cached snapshot and can lag the feed by hours. For example, AAPL showed API 354.6015 (updated 17:01Z) while the feed showed 356.55 (updated 22:25Z). VERIFIED (API vs `latestRoundData`). Use the feed onchain, not the API.

---

## 2. Transfer policies

### 2.1 What the registry checks
- **The registry.** PolicyRegistry precompile `0x8453000000000000000000000000000000000002`. Tokens store a `uint64` policy ID per *scope* and call `isAuthorized(policyId, account)` (`0x55a1179e`). FROM-DOCS (POL §2.1; CONST).
- **`isAuthorized` never reverts.** It returns:
  - false for a malformed ID;
  - false for an unknown ALLOWLIST or UNION ID;
  - **true for an unknown BLOCKLIST or INTERSECT ID**;
  - the negation of the base result for an inverted ID (bit 63 set) whose base exists, and false for an inverted ID whose base is unknown.
  - FROM-DOCS (PREG is-authorized).
- **`policyExists(id)` (`0x330f5637`)** returns true for sentinels and created IDs. Always check it before trusting an ID, because a typo'd blocklist ID authorizes everyone. FROM-DOCS (LIST "Policies"; BERYL warning).
- **Policy types:** `BLOCKLIST=0`, `ALLOWLIST=1`, `UNION=2`, `INTERSECT=3`. A composite has 2–4 simple children. The type sits in the top byte of the ID and the low 56 bits are a global counter starting at 2. FROM-DOCS (POL §2.2; BERYL "Policy IDs"; Cobalt composite changelog).
- **Sentinels:** `ALWAYS_ALLOW = 0` (the default for every scope) and `ALWAYS_BLOCK = (1<<56)|1`. FROM-DOCS (BERYL). Both exist on mainnet and Sepolia: `policyExists(0)` and `policyExists(0x0100000000000001)` are true, and `policyExists(1)` is false. VERIFIED-ONCHAIN.
- **Creating policies is permissionless,** and each policy has a single admin. FROM-DOCS (POL §2.4).

**Scopes.** Hash values are from CONST. Check order is from DENIM-RCV and DENIM-EXEC.

| Scope | keccak256 | Account checked | Runs on (Denim, current) |
|---|---|---|---|
| `TRANSFER_SENDER_POLICY` | `0xb81736c8…27f5` | `from` | every transfer path |
| `TRANSFER_RECEIVER_POLICY` | `0x8a4b3fa2…f8363` | `to` | every transfer path |
| `TRANSFER_EXECUTOR_POLICY` | `0x10be5173…f7d8` | `msg.sender` | **every** transfer path, including `transfer` and self-`transferFrom`, since Denim |
| `MINT_RECEIVER_POLICY` | `0xa0d5ae03…8fc8` | mint `to` | mint, mintWithMemo, batchMint |
| `SEIZE_EXEMPT_POLICY` | `0xedb5da34…40ed` | seize `from` | inverted meaning: *authorized means exempt*, so a blocklisted account is seizable |
| `SEIZE_RECEIVER_POLICY` | `0xbf15b19c…b3d` | seize `to` | seizeWithMemo |

- **`transfer` check order (Denim):** pause → invalid-receiver (`0x0` or the token itself) → zero-sender → executor → sender → receiver → balance. `transferFrom` adds the allowance check before executor. A failure reverts `PolicyForbids(bytes32 scope, uint64 policyId)` (`0xa43fec12`). FROM-DOCS (DENIM-EXEC).
- **Stale reference pages.** These still describe executor enforcement as "`transferFrom` only, when `msg.sender != from`": the IB20 `TRANSFER_EXECUTOR_POLICY` reference page, the IB20 `policyId` reference page, and BERYL. Denim superseded them.
  - Denim went live on Sepolia 2026-10-21 and on mainnet 2026-11-05. FROM-DOCS (UPG; DENIM-EXEC).
  - Foundry's built-in Base schedule ends at Cobalt, so a local fork may run the *pre-Denim* rules. FROM-DOCS (ANVIL) and UNCLEAR whether newer Foundry adds Denim.

### 2.2 What Coinbase stocks actually use (live mainnet read)

Read with `policyId(scope)` on all 338 tokens (the transfer scopes on all 338; all six scopes on the 72 minted). **VERIFIED-ONCHAIN:**

| Scope | Policy ID on every Coinbase stock | Type (top byte) | `policyExists` | Admin (`policyAdmin`) |
|---|---|---|---|---|
| TRANSFER_SENDER | **5** | 0 = **BLOCKLIST** | true | `0xec0f05c174e54fbf0fe16ad930a8afebce612812` |
| TRANSFER_RECEIVER | **5** | BLOCKLIST | true | same |
| TRANSFER_EXECUTOR | **5** | BLOCKLIST | true | same |
| MINT_RECEIVER | **5** (72 minted tokens checked) | BLOCKLIST | true | same |
| SEIZE_EXEMPT | **0x81** (=129) (72 minted) | BLOCKLIST | true | `0x38467be00970af18076fd08f6b4cf38ba91572b1` |
| SEIZE_RECEIVER | **0** = ALWAYS_ALLOW (72 minted) | sentinel | true | none |

- No pending policy-admin change: `pendingPolicyAdmin(5)` and `pendingPolicyAdmin(0x81)` are both `0x0`. VERIFIED-ONCHAIN.
- **No allowlists: only one shared blocklist (ID 5)** gates sender, receiver *and executor* on every Coinbase stock. Because the list is shared, one `updateBlocklist` by its admin affects all 338 tokens at once. FROM-DOCS (POL §1) and VERIFIED-ONCHAIN that the ID is shared.
- `isAuthorized(5, x)` returned `true` for every address I tried: a random EOA, `0x…dEaD`, the Chainlink AAPL feed (a contract), Coinbase's token-factory proxy (a contract) and the AAPLc address itself. `isAuthorized(0x81, x)` was also `true` for all of them, so none is seizable. VERIFIED-ONCHAIN.
- The docs' compliance statement agrees: "Holding and trading on the secondary market is permissionless. KYC only happens during mint and redeem flows taken by Authorized Participants … Onchain policies can block specific addresses, such as sanctioned addresses." FROM-DOCS (LIST "Compliance").
- I could not list the blocklist members, because public RPC refused `eth_getLogs`. UNCLEAR.

**Can our fund contract receive and hold them?** **Yes.** Any address not on blocklist 5 passes the sender and receiver checks. Contracts get no special treatment. VERIFIED-ONCHAIN (`isAuthorized`), FROM-DOCS (LIST "Compliance").

**Can a DEX router or aggregator move them?** **Yes,** under the current configuration. `TRANSFER_EXECUTOR_POLICY` (checked on `msg.sender` for `transfer` and `transferFrom`) is the same blocklist, so any non-blocklisted router, pool or vault can be the executor. VERIFIED-ONCHAIN (policy ID and type); the behavior is FROM-DOCS (DENIM-EXEC).

**Risks to design for:**
- The issuer can add the fund (or a router) to blocklist 5 at any time, which freezes it in both directions. That same listing also makes it seizable via SEIZE_EXEMPT `0x81` only if the address is added to blocklist `0x81`.
- The issuer could also rebind any scope to an allowlist with `updatePolicy`. Watch `PolicyUpdated` events.
- Never send to the token's own address: since Denim this reverts `InvalidReceiver`. FROM-DOCS (DENIM-RCV).

---

## 3. Base Sepolia

### 3.1 Precompiles and registries: `eth_getCode` on both chains (VERIFIED-ONCHAIN)

| Address | What | Mainnet `getCode` | Sepolia `getCode` | Functional check |
|---|---|---|---|---|
| `0xB20f000000000000000000000000000000000000` | B20 Factory (CONST) | `0x` (0 bytes) | `0x` (0 bytes) | `getB20Address` and a **simulated `createB20` succeed on both chains** (§3.2), so the factory is live on both. An empty `getCode` is normal for this precompile: "precompiles hold no bytecode" (LIST). |
| `0x8453…0001` | Activation Registry | `0xef` stub | `0xef` stub | The `createB20` simulation passes on Sepolia, which implies the B20Asset feature is activated there. |
| `0x8453…0002` | Policy Registry | `0xef` stub | `0xef` stub | Live on Sepolia: policy IDs 2–39 exist. IDs 5 and 0x81 do **not** exist on Sepolia, so Coinbase's policies are mainnet-only. |
| `0xb200…C2e324d24d7eEcd1fb` | AAPLc token | `0xef` stub | `0x` | Sepolia: `isB20Initialized = false`, and `decimals()` reverts. |
| `0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD` | Coinbase oracle registry | 1,548 bytes | `0x` | Mainnet only. |
| `0x4bA3E29E…534D` / `0xD1Ca4dAc…664C` | Coinbase `token_factory` / `token_supply_manager` (from API `/chains`) | 163-byte ERC-1967 proxies (implementations `0xbbcb88b1…28ca` / `0x3f27d252…c6e3`) | `0x` | Mainnet only. |
| `0x787f13dE…F988` | Chainlink "Coinbase AAPL" feed | 9,571 bytes | `0x` | Mainnet only. |

- B20 activated on Sepolia on 2026-06-18 (Beryl), followed by Cobalt on 2026-09-23 and Denim on 2026-10-21. FROM-DOCS (UPG).
- BERYL says the precompile addresses are "identical on every network where B20 is active (Mainnet, Base Sepolia, Vibenet, and local Foundry v1.8.4+ or base-anvil)". FROM-DOCS, consistent with the checks above.

### 3.2 Is the factory permissionless? **Yes.**
- The `createB20` access-control section reads: "No role required. Any caller may invoke `createB20`." FROM-DOCS (CREATE).
- Simulation: `eth_call` from an arbitrary address (`0x…dEaD`, no key) to the factory returned a token address on **both Sepolia and mainnet** (`0xb200000000000000000000a8156390d49a22f7ad`, which equals `getB20Address(0, 0x…dEaD, salt)`). VERIFIED-ONCHAIN (simulation only, nothing sent).
  - The simulation used `variant = 0` (ASSET), 8 decimals and these init calls: `grantRole(MINT_ROLE)`, `grantRole(OPERATOR_ROLE)`, `mint`, and the instant `updateMultiplier(1.02e18)`.
  - It succeeded both with and without the init calls.
- During `initCalls` the factory bypasses role gates and the transfer-side policy checks. It never bypasses `MINT_RECEIVER_POLICY`, pause, or the supply cap. FROM-DOCS (CREATE).
- The address is derived from `(variant, msg.sender, salt)`. Reusing the same triple reverts `TokenAlreadyExists`. FROM-DOCS.

**Exact create call for a mock B20 stock on Sepolia** (selector `0x62975e6a` = `createB20(uint8,bytes32,bytes,bytes[])`, verified by keccak):

```solidity
// base-std remapping: base-std/=src/   (CAT, interfaces page)
import {IB20Factory} from "base-std/interfaces/IB20Factory.sol";
import {IB20Asset}   from "base-std/interfaces/IB20Asset.sol";
IB20Factory constant F = IB20Factory(0xB20f000000000000000000000000000000000000);

bytes memory params = abi.encode(IB20Factory.B20AssetCreateParams({   // = tuple(uint8 version,string name,string symbol,address initialAdmin,uint8 decimals)
    version: 1, name: "Mock Apple (Inphinity test)", symbol: "mAAPLc", initialAdmin: admin, decimals: 8 }));
// NOTE: encode as ONE tuple argument (viem: encodeAbiParameters(parseAbiParameters("(uint8 version,string name,string symbol,address initialAdmin,uint8 decimals)"), [obj]))
// -> leading 0x20 offset. This exact form was simulated successfully.  B20FactoryLib.encodeAssetCreateParams(name, symbol, admin, 8) does the same (CAT).
bytes[] memory init = new bytes[](3);
init[0] = abi.encodeWithSignature("grantRole(bytes32,address)", keccak256("MINT_ROLE"), admin);
init[1] = abi.encodeWithSignature("grantRole(bytes32,address)", keccak256("OPERATOR_ROLE"), admin);
init[2] = abi.encodeWithSignature("mint(address,uint256)", admin, 1_000_000e8);
address token = F.createB20(IB20Factory.B20Variant.ASSET /*0*/, keccak256("inphinity-mAAPL-v1"), params, init);
// later, as OPERATOR: schedule a dividend/split exactly like Coinbase does
IB20Asset(token).updateUIMultiplier(1.0005e18, block.timestamp + 60);           // ERC-8056 scheduled (0x628e600f)
// or wrap it: IB20Asset(token).announce(calls, "mock-div-01", "Cash Dividend", "https://…/<uuid>");
```

Equivalent `cast` call (Foundry ≥ v1.8.4; base-anvil v1.1.1 `base-cast` also works). FROM-DOCS (ANVIL; CAT):

```bash
PARAMS=$(cast abi-encode "f((uint8,string,string,address,uint8))" "(1,Mock Apple (Inphinity test),mAAPLc,$ADMIN,8)")
cast send 0xB20f000000000000000000000000000000000000 "createB20(uint8,bytes32,bytes,bytes[])" \
  0 $(cast keccak "inphinity-mAAPL-v1") "$PARAMS" "[]" --rpc-url https://sepolia.base.org --account <keystore>
```

The calldata of the successful no-initCalls simulation is saved at `tools/createB20_calldata.txt`.

**To mimic Coinbase's compliance on Sepolia:**
1. Call `createPolicy(admin, BLOCKLIST)` on `0x8453…0002`. It is permissionless.
2. Bind the returned ID to SENDER, RECEIVER, EXECUTOR and MINT_RECEIVER with `updatePolicy` (admin role), for example inside `initCalls`.

FROM-DOCS (POL §2.4, §3.1).

### 3.3 Coinbase stock tokens or Chainlink equity feeds on Sepolia? **None found.**
- The API `/chains` lists only `chain_id 8453`, and a `chain_id=84532` query parameter is ignored. VERIFIED via the API.
- The mainnet token, oracle-registry and feed addresses have no code on Sepolia. VERIFIED-ONCHAIN.
- The docs list feeds for "Base" (mainnet) only. Nowhere do they mention Sepolia equity feeds or test stock tokens. The Sepolia faucets offer ETH, USDC, EURC and cbBTC only. FROM-DOCS (LIST; https://docs.base.org/get-started/get-funds).
- Whether Chainlink has *other* tokenized-equity feeds on Sepolia is UNCLEAR (docs.chain.link was unreachable).

**Testnet alternatives in the docs:**
- **(a) Mock B20s on Sepolia** (above), plus your own `AggregatorV3`-style mock feed that returns `underlying × multiplier` with 8 decimals.
- **(b) Vibenet,** Base's experimental devnet with B20 features first. State may be reset. FROM-DOCS (VIBE).
- **(c) A local fork of mainnet with the real AAPLc and friends,** using Foundry ≥ v1.8.4 `--fork-url https://mainnet.base.org --hardfork base:Cobalt`. FROM-DOCS (ANVIL).
- **(d) The "snapshot devnet"** (`base dev`), which continues mainnet state and adds `dev_impersonateTransaction` to act as any account. It needs at least 1.5 TB of disk. FROM-DOCS (DEVNET).

---

## 4. Mainnet inventory

### 4.1 Summary
- **338 tokens** come from `GET /v1/tokenized-stocks?page_size=500`, with no `next_page_token`. VERIFIED via the API.
- **Cross-check against onchain reads.** Every token's `decimals()` (8) and `uiMultiplier()` match the API exactly. For the 72 minted tokens, `totalSupply()/1e8` also equals the API `total_supply`. There were zero mismatches. VERIFIED-ONCHAIN.
- **Minted vs listed.** 72 tokens are minted; 266 are listed but not minted (`total_supply` absent). The API notes that "Presence in the response does not imply trading availability" (API).
- **The full table of all 338** (symbol, name, address, decimals, multiplier, supply, feed) is in the **Appendix**. CSV: `api/inventory.csv`.

### 4.2 Tokens with a Chainlink feed or NAV
- **Feed addresses:** FROM-DOCS (LIST "Chainlink data feeds on Base"; the live page has the same 10 rows).
- **Feed values:** I read `decimals()`, `description()`, `version()`, `latestRoundData()` and `aggregator()` on every feed. VERIFIED-ONCHAIN.
- **Heartbeat and deviation:** FROM-DOCS for all rows: 24 h heartbeat, 0.5% deviation, US equities, 24/5.
- **"Reg." column:** the oracle registry's `getOracleParams(token)` output (§4.3) as (multiplier, paused).

| Ticker | Token (8 dec) | Multiplier | Feed proxy | Feed `description()` / dec | Answer (USD) | `updatedAt` (UTC) | Reg. (mult, paused) | API `nav_price` (at) |
|---|---|---|---|---|---|---|---|---|
| AAPLc | `0xb200000000000000000000C2e324d24d7eEcd1fb` | 1 | `0x787f13dEa48Db0897CbCDD985de77809D837F988` | Coinbase AAPL / 8 | 356.55 | 22:25 | (1, false) | 354.6015 (17:01Z) |
| AMZNc | `0xb200000000000000000000d9192b6B456483C2E8` | 1 | `0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295` | Coinbase AMZN / 8 | 266.675 | 15:29 | (1, false) | 266.675 |
| GOOGLc | `0xb2000000000000000000002D0BA3164cc74f58B7` | 1.000377118676784 | `0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2` | Coinbase GOOGL / 8 | 292.31919747 | 22:06 | (1.000377…, false) | 292.31919747 |
| METAc | `0xb2000000000000000000008bC8786B856E61707C` | 1.0003137922895982 | `0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D` | Coinbase META / 8 | 631.56211715 | 20:53 | (1.000314…, false) | 631.56211715 |
| MSFTc | `0xB200000000000000000000Ab99cFa739E253872B` | 1 | `0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c` | Coinbase MSFT / 8 | 520.14874999 | 16:08 | (1, false) | 520.14874999 |
| MSTRc | `0xb2000000000000000000004884b426556b92883d` | 1 | `0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a` | Coinbase MSTR / 8 | 121.39 | 22:23 | (1, false) | 121.235 (22:01Z) |
| NVDAc | `0xb20000000000000000000078ee7ce2fE4908108C` | 1.0005379395763696 | `0x04689a41629776563E6822F76f2e57D148d28513` | Coinbase NVDA / 8 | 165.83916348 | 22:23 | (1.000538…, false) | 167.86025012 (22:09Z) |
| SNDKc | `0xb200000000000000000000397293Cb8cda9a10c5` | 1 | `0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA` | Coinbase SNDK / 8 | 975.499 | 22:23 | (1, false) | 980.496 (22:14Z) |
| SPCXc | `0xb2000000000000000000007b9fcbd005511aCBd5` | 1 | `0x6A634B235903C4ad6376892180d6fF8612e3Fa68` | Coinbase SPCX / 8 | 139.785 | 20:55 | (1, false) | 139.785 |
| TSLAc | `0xb2000000000000000000001e800a7f5189430cD0` | 1 | `0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4` | Coinbase TSLA / 8 | 391.14497046 | 21:00 | (1, false) | 391.14497046 |
| CRCLc | `0xB20000000000000000000019f6E7C675b73C2e4D` | 1 | **not in docs** | n/a | n/a | n/a | (1, false) | 66.96 (22:06Z) |
| INTCc | `0xB2000000000000000000004AFF16039bA04bdFBc` | 1 | **not in docs** | n/a | n/a | n/a | (1, false) | 62.2 (21:59Z) |

Notes:
- All 10 documented feeds report `decimals() = 8` and `version() = 6`, and their `description()` matches the docs labels. VERIFIED-ONCHAIN.
- Underlying aggregator addresses (from `aggregator()`), in feed order: AAPL `0xc37b6f75…`, AMZN `0x4816cb7e…`, GOOGL `0x6bf33b78…`, META `0xa7155928…`, MSFT `0xd72b34be…`, MSTR `0xbc94b7ba…`, NVDA `0xf72b1eb5…`, SNDK `0x767b5c02…`, SPCX `0xa994b7fc…`, TSLA `0x0288234d…`. These are in `api/feeds.json`.
- **CRCLc and INTCc** have an API `nav_price` but no documented feed address. Their feeds probably exist but are UNCLEAR, because the Chainlink directory was unreachable.
- **24/5 vs "market hours only".** Several feeds updated after 21:00 UTC (after the US close), which fits the docs' "runs 24/5" claim. The docs' warning says feeds stop "off-hours (nights…)", so the off-hours behavior is UNCLEAR. Rely on `updatedAt` staleness bounds either way.
- **The API lags the feed.** For AAPL, MSTR, NVDA and SNDK, API `nav_price` differs from `latestRoundData`. VERIFIED.

### 4.3 Feed (oracle) registry: `0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD`
- **Docs.** "The feed reads the multiplier and a pause flag from Coinbase's onchain oracle registry … returns both values for a token in one call". The address is given as the "Onchain Registry". The docs *claim* it is returned by API `/chains`. FROM-DOCS (LIST "Price Feeds", "Contract Addresses").
- **Exists on mainnet only.** VERIFIED-ONCHAIN. It is 1,548 bytes, not an ERC-1967 proxy (empty implementation and admin slots), and uses OpenZeppelin AccessControl (`hasRole`, `grantRole`, `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE()` = keccak("PAUSER_ROLE")).
- **The pause-flag read is `getOracleParams(address token)` (selector `0xd4197e82`).** It returns `(uint256 multiplierWad, bool paused)`. VERIFIED-ONCHAIN:
  - The selector matches the keccak of that signature, which I found by search because **the function name is not in the docs**.
  - It returned `(1e18 × token multiplier, false)` for all 10 feed tokens, plus CRCLc, INTCc and an unminted token (RKTc). The multiplier equals the token's `uiMultiplier()`.
  - It reverts for a non-B20 address. The bytecode contains `multiplier()` (`0x1b3ed722`), so it likely reads the token's multiplier live. That is an inference.
- **The setter is `setOraclePaused(address,bool)` (`0x0dd9faaf`).** The name was identified by selector match; it is presumably `PAUSER_ROLE`-gated, which is an inference. Three more selectors (`0x0d9f6b91`, `0x334bd919`, `0x7965db0b`) are unidentified. UNCLEAR.
- **Discrepancy:** the live API `/chains` returns only `policy_registry_address`, `token_supply_manager_address` and `token_factory_address`. The oracle registry is **not** included, contrary to the docs. VERIFIED.
- **Current state:** `paused = false` for every token checked. VERIFIED-ONCHAIN.
- **Use in a fund:** gate NAV-dependent mints and redeems on `!paused && block.timestamp - updatedAt < bound`. When paused, the feed holds its last value and corporate actions are in flight. FROM-DOCS (LIST warnings).

### 4.4 Other protocol addresses (API `/chains`, mainnet)
- `policy_registry_address` = `0x8453…0002`. This is the B20 precompile, not a Coinbase contract.
- `token_supply_manager_address` = `0xD1Ca4dAcdf3231011D175351f1f02D15C7c5664C`. An ERC-1967 proxy.
- `token_factory_address` = `0x4bA3E29E254F25E94E61C4c9d67b37027331534D`. An ERC-1967 proxy.

All three: VERIFIED via the API and onchain. Their roles are not documented beyond the field names, so they are UNCLEAR. They are presumably the Coinbase issuer and Authorized Participant mint and redeem plumbing.

---

## 5. Tokenized Stocks API

Base URL: `https://api.coinbase.com/v1/tokenized-stocks`. Public, read-only, no key. FROM-DOCS (API).

**The list path has no trailing slash.** `GET /v1/tokenized-stocks` returns 200 and `GET /v1/tokenized-stocks/` returns 404 `{"code":5,"message":"Not Found"}`. That 404 is what the earlier probe hit. VERIFIED.

| Method / path | Returns | Checked |
|---|---|---|
| `GET ""` (no slash) with `?page_size=` (default 100, max 500) and `&page_token=` | `{"tokens":[…], "next_page_token"?}`, ordered by contract address. 338 tokens with `page_size=500`. | VERIFIED |
| `GET /chains` | `{"chains":[{chain_id:"8453", chain:"base", policy_registry_address, token_supply_manager_address, token_factory_address}]}` | VERIFIED |
| `GET /total-supply/{contract_address}` | A bare JSON number, already normalized by decimals. Example: AAPLc returns `6088.40361951`. | VERIFIED |
| `GET /metadata/{ticker}` (with the `c` suffix, case-insensitive) | `contract_address, name, symbol, description, image, prospectus_url, adgm_isin` | VERIFIED (AAPLc) |
| `GET /images/{symbol}[.png]` | 302 to `metadata.coinbase.com/equity_icons/…png` | VERIFIED |
| `GET /prospectus/{ticker}[.pdf]` | 302 to an ADGM prospectus PDF (`adgm.com/…/coinbase-onchain-spv-ltd---apple-cb-certificates---prospectus-…pdf`) | VERIFIED |
| `GET /prospectuses` | `{"prospectuses":[{ticker, isin, documents:[{type: primary or supplementary, approval_date, url}]}]}`. 341 entries. | VERIFIED |
| `GET /corporate-actions/{uuid}` | `{id, uri, contract_address, symbol, description, status: CORPORATE_ACTION_STATUS_ANNOUNCED or _APPLIED, announced_at, applied_at?, multiplier_before?, multiplier_after?, announcements:[{announcement_id, description, tx_hash, block_number (string), block_time}]}`. The UUID comes from the onchain `Announcement.uri`. | VERIFIED (GOOGLc) |

**Key fields.** Default-valued fields are omitted, so never treat a missing NAV as a price. FROM-DOCS (API "Interpreting Response Fields").
- `contract_address`.
- `symbol`: always `<TICKER>c`.
- `name`, `description`.
- `decimals`: always 8.
- `icon_url`.
- `isin`: the underlying stock's ISIN.
- `adgm_isin`: the tokenized security's ISIN; present on 337 of 338.
- `multiplier`: already a float, not WAD.
- `total_supply`: normalized token units, *not* shares; present on the 72 minted tokens.
- `first_mint_date`.
- `nav_price` and `nav_price_updated_at`: present on 12 tokens. This is the latest Chainlink-based total-return value per token, not an execution price.
- `paused_features`: absent on all 338.

Error codes: 3 (400, bad input), 5 (404, not found), 14 (503, unavailable). The API has no wallet, position or P&L endpoint; use `balanceOfUI` onchain. FROM-DOCS (API).

Sample record (VERIFIED, description truncated):

```json
{
 "contract_address": "0xb2000000000000000000002D0BA3164cc74f58B7",
 "symbol": "GOOGLc", "name": "Alphabet Inc.", "decimals": 8,
 "icon_url": "https://metadata.coinbase.com/equity_icons/0e80e31d…02b0.png",
 "total_supply": 35673.29391541, "isin": "US02079K3059",
 "multiplier": 1.0003771186767842,
 "nav_price": 292.31919747, "nav_price_updated_at": "2026-11-11T22:06:02Z",
 "description": "About Alphabet Inc. (Coinbase Tokenized Stock) (GOOGLc)\n\nAlphabet Inc. (Coinbase Tokenized Stock) is an onchain certific…",
 "first_mint_date": "2026-08-12T12:55:49Z", "adgm_isin": "AE000A4AV8D4"
}
```

**Legal nature, from the API `description` text.** VERIFIED via the API.
- Each token is "an onchain certificate … issued by Coinbase Onchain SPV Ltd in the Abu Dhabi Global Market (ADGM)".
- It "initially represents a 1:1 beneficial interest", and the "share-to-token ratio may change … reinvested distributions, fees, taxes, corporate actions".
- Redemption is for "eligible holders who satisfy … identity-verification, sanctions, and compliance requirements".

---

## 6. Venues

- **The docs name only one trading route: the 0x Swap API** (AllowanceHolder flow), "for a B20 or ERC-20 swap". FROM-DOCS (TRADE; https://docs.base.org/get-started/integrate-defi). The flow:
  1. Call `/price`, then `/quote` (`https://api.0x.org/swap/allowance-holder/quote`, `chainId=8453`, `taker`, `slippageBps`, plus headers `0x-api-key` and `0x-version: v2`).
  2. Approve **only** the `issues.allowance.spender` (AllowanceHolder or Permit2). **Never approve the 0x Settler.**
  3. Re-quote, simulate, then send.
  - The sample is user- and EOA-oriented: it keeps the key server-side and says the user's wallet should submit.
- **Aerodrome, Uniswap, RFQ, other aggregators:** the docs contain **no guidance on Aerodrome or Uniswap pools for these stocks and no RFQ venue**. UNCLEAR.
  - Uniswap appears only as Permit2's source repo.
  - Offchain price aggregators (CoinGecko, CoinMarketCap) "track the token's live market price from the DEXs where the B20 trades … 24/7". FROM-DOCS (LIST "Offchain").
  - The docs disclaim third-party venues: "Inclusion of any third-party protocol or venue is for developer reference only". FROM-DOCS (LIST "Disclaimer").
  - The campaign partners (o1 Exchange, Bankr, Stonks Exchange, BaseStonk, Feel.cash, Hydropump by Hydrex) are listed with no venue details. (SM)
- **Routing from a contract:** nothing in the docs. What the B20 rules imply:
  - **(a)** The executor policy is checked on `msg.sender` for *every* transfer, including a pool's or router's `transfer`. Today it is the shared blocklist 5, so any non-blocked router works. VERIFIED-ONCHAIN plus FROM-DOCS (DENIM-EXEC).
  - **(b)** `approve` is ungated, so check `isAuthorized(5, router)` and the pause state before routing.
  - **(c)** The oracle price is *not* the DEX price: "the token's DEX price does not feed the oracle". A fund that values at NAV but executes on a DEX must bound slippage against the feed. FROM-DOCS (LIST).
  - **(d)** 0x quotes are offchain (an API key server-side). A contract-held fund would have a keeper fetch the quote and pass `{to, data}` into an `IStockVenue` adapter that enforces `minOut` against the oracle. This is a design inference.
- **Base Earn API** (Morpho, Upshift, Aave v4, in developer preview) covers lending and borrowing for USDC and cbXRP. It does not mention stock collateral. FROM-DOCS (https://docs.base.org/sdks/base-earn/overview).

---

## 7. Builder Codes

- **What they are.** Builder Codes are an ERC-721 collection of codes, each with onchain metadata that includes a payout address. Attribution is an **ERC-8021** suffix appended to calldata. Contracts ignore it and indexers read it, so no contract changes are needed. Cost: 16 gas per non-zero byte. FROM-DOCS (BC).
- **Register.** Create a project on **Base Dashboard** (https://dashboard.base.org), then find the code under *Settings → Project Settings → Builder Code*. Codes look like `bc_b7k3p9da`. The "Encoded String" view gives the full suffix. FROM-DOCS (BC; BCAPP).
  - Agents or keepers can instead call `POST https://api.base.dev/v1/agents/builder-codes` with `{"walletAddress":"0x…"}`. No auth is needed, and it is idempotent per wallet. FROM-DOCS (BCAGENT). Not called by me.
- **Integrate.**
  - Generate the suffix: `import { Attribution } from "ox/erc8021"; const DATA_SUFFIX = Attribution.toDataSuffix({ codes: ["bc_…"] })`.
  - viem: set it once with `createWalletClient({ …, dataSuffix: DATA_SUFFIX })`. Requires viem ≥ 2.45.0.
  - wagmi: pass `dataSuffix` on **every** `useWriteContract` or `useSendTransaction` call. A `createConfig` `dataSuffix` is *not* applied to connector transactions (wagmi issue #5248).
  - `wallet_sendCalls` (EIP-5792): use `capabilities.dataSuffix = {value, optional:true}`.
  - CDP Wallets and Privy have built-in support.
  - The Base App (now Coinbase Wallet) auto-appends the code for registered projects.
  - FROM-DOCS (BCAPP).
- **Suffix format** (it reads backwards from the end): `<ascii codes, comma-separated><1-byte length><1-byte schema id 0x00><16-byte marker 0x8021…8021>`. For example, `bc_b7k3p9da` gives `0x62635f62376b33703964610b0080218021802180218021802180218021`. Verify with Basescan input data or https://builder-code-checker.vercel.app/. FROM-DOCS (BCAPP "Track User Analytics").
- **For a fund:** a keeper's rebalance transactions (the venue calls) can carry the suffix too, through the viem client `dataSuffix`. That attributes protocol-driven volume to Inphinity. The Dashboard shows spot volume and lending/borrow TVL from attributed activity. FROM-DOCS (BC "Benefits").

---

## 8. Basenames (programmatic subnames)

- **The docs say little.** Basenames (`yourname.base.eth`) are live, but the documentation **moved** to the CDP Basenames FAQ (https://docs.cdp.coinbase.com/coinbase-wallet/basenames/basenames-faq), and names are registered at https://www.base.org/names. FROM-DOCS (MIGR). **Base docs contain no subname API or guide.** UNCLEAR from the docs.
- **Onchain, subnames are possible through the standard ENS registry interface.**
  - The registry address `0xB94704422c2a1E396835A571837Aa5AE53285a95` (mainnet) comes **from memory, not the docs**.
  - Onchain check: the address has 2,540 bytes of code, `owner(namehash("base.eth"))` = `0x03c4738e…dd9a` (the Basenames registrar), and the bytecode contains `setSubnodeOwner(bytes32,bytes32,address)` (`0x06ab5923`), `setSubnodeRecord(bytes32,bytes32,address,address,uint64)` (`0x5ef2c7f0`) and `owner(bytes32)`. VERIFIED-ONCHAIN.
  - **How to issue subnames:** the owner of `inphinity.base.eth` (an EOA, or better the Inphinity factory contract after the name is transferred to it) calls `setSubnodeRecord(namehash("inphinity.base.eth"), keccak256("fund"), owner, resolver, 0)` for each new fund. It then sets the addr record on the resolver. The resolver address and its `setAddr` ABI are UNCLEAR (not in the docs).
  - Sepolia uses a separate registry, `0x1493b2567056c2181630115660963E13A8E32735` (from memory), with TLD `basetest.eth` (owner `0xa0c70ec3…5794`). VERIFIED-ONCHAIN.
  - Treat this whole subsection as general ENS knowledge plus onchain confirmation, **not** Base-docs guidance.

---

## 9. Compliance text

Verbatim or near-verbatim; all FROM-DOCS unless noted:
- **Jurisdiction:** "Coinbase tokenized stocks are only available to persons in eligible jurisdictions outside of the U.S." (LIST "Disclaimer")
- **API note:** "Coinbase tokenized stocks are available only to persons in eligible jurisdictions outside of the United States. This API provides read-only reference data only; it does not provide trading, execution, issuance, minting, redemption, or custody functionality. The availability of any token or related product may be subject to jurisdictional, eligibility, and compliance requirements. **Integrators are responsible for applying applicable restrictions.**" (API) Also: "Presence in the response does not imply trading availability or eligibility."
- **Venue disclaimer:** "Inclusion of any third-party protocol or venue is for developer reference only and is not an endorsement, partnership, or warranty. Confirm addresses, feeds, and the token list against official sources before integrating." (LIST)
- **Issuer responsibility:** "Base is open-source, permissionless blockchain infrastructure. Each B20 token is deployed and configured by its issuer … Base does not configure, administer, or control tokens deployed on the protocol." (LIST)
- **Not an investment in the company:** the token is "a certificate over shares rather than a direct investment in <Company>" (API `description`). VERIFIED via the API. Product details are at coinbase.com/tokenize. FROM-DOCS (LIST).
- **Issuance-guide boilerplate:** "Tokenized securities examples shown for illustration … issuance and compliance are the responsibility of the issuer under applicable law." (CAT and others) Also: "The supply cap is a technical ceiling, not a representation of authorized or outstanding shares." (CAT)
- **Campaign (SM; SMR):**
  - "No offer or solicitation … not … a recommendation to acquire, hold, or trade any tokenized stock."
  - "Builders are responsible for their own compliance … including any license required to offer lending, derivatives, **structured products**, prediction markets, or market infrastructure."
  - Entrants must be 18+ and not resident in OFAC-sanctioned countries or regions. Void where prohibited.
  - The Programmable Stock Markets track explicitly lists "custom portfolios, indexes, structured products".
- **The docs prescribe no required UI disclaimer wording.** Recommended for the app: show the non-US eligibility line and the "certificate issued by Coinbase Onchain SPV Ltd (ADGM), not direct ownership" line, geo-block US users, and add a "not an offer, not investment advice" footer. This is a design inference.
- **Optional gating tools:**
  - **Coinbase Verifications** issues EAS attestations (Verified Account, **Verified Country**) and is live on Base Mainnet. Coinbase says these are "for informational purposes only and should not be relied on for any legal, compliance, or contractual purpose".
  - **Base Verify** onchain runs on Sepolia only.
  - Source: https://docs.base.org/sdks/base-verify/overview. FROM-DOCS.

---

## 10. Other docs features worth using

- **`announce` (B20 Asset).** It emits `Announcement`, runs the inner calls atomically, then emits `EndAnnouncement`. IDs are single-use. FROM-DOCS (ANN). Two uses for Inphinity:
  - **(a)** Index Coinbase's announcements, then fetch `/corporate-actions/{uuid}` to show "dividend reinvested, multiplier 1 → 1.000377" in the fund UI.
  - **(b)** If Inphinity's *share* token were itself a B20 Asset (the factory is permissionless), the fund could use `announce` to disclose its own rebalances, fee changes or distributions onchain, plus `extraMetadata` for the index methodology URI. A B20 share token inherits the policy, pause and seize machinery. This is a design option and an inference.
- **Distributions.** Coinbase converts cash dividends into a multiplier increase; there is no cash payout to holders. A fund therefore needs no dividend-claim logic: NAV rises automatically through the feed (total return). FROM-DOCS (LIST "Multipliers"). The B20 "distribution" primitive for *issuers* is `batchMint` wrapped in `announce` (a stock dividend in units). FROM-DOCS (ANN; https://docs.base.org/build-on-base/issue-rwa/issue-units).
- **Memos.** `transferWithMemo` and `transferFromWithMemo` attach a `bytes32` reference. Use them to tag rebalance or redemption legs for reconciliation. FROM-DOCS (LIST "Memos").
- **Staleness and fail-safe.** During a corporate action, transfers stay *open* while the feed freezes, and it resumes only after both the price and the multiplier have updated. **"Never settle or liquidate against a frozen feed."** FROM-DOCS (LIST). A fund should suspend NAV-priced mints and redeems while `paused` is true or the feed is stale, while still allowing in-kind redemptions.
- **Time.** Denim adds 200 ms blocks and BaseTime (millisecond onchain time). Relevant for oracle-staleness maths. FROM-DOCS (https://docs.base.org/upgrades/denim/overview).
- **Base Transactions (Everest).** These will allow sponsored and batched B20 transfers. The date is TBD, so do not plan on them. FROM-DOCS (BERYL "Sponsored Transfers"; UPG).
- **Local testing.** Foundry ≥ v1.8.4 with `hardfork = "base:Cobalt"` runs the B20 precompiles in `forge test`. Without it, precompile calls revert. FROM-DOCS (ANVIL).
- **base-std** (https://github.com/base/base-std) supplies `IB20`, `IB20Asset`, `IB20Factory`, `IPolicyRegistry`, `IERC8056`, `B20Constants`, `StdPrecompiles` and `B20FactoryLib`. Import these instead of hand-writing ABIs. FROM-DOCS (https://docs.base.org/specifications/b20/reference/interfaces).

---

## 11. Subscriptions and recurring payments (added 11 Dec 2026, for recurring buys, DECISIONS §50)

Read on 11 Dec from the Base docs MCP (read-only) and Coinbase's CDP docs (`docs.cdp.coinbase.com/llms.txt` plus five
spend-permission pages). Pages were treated as data; their "agent instructions" headers (use a search API, connect an
MCP server, install skills) were not followed.

**What Base offers for "charge a user on a schedule"**
- **Charge on a Schedule** (https://docs.base.org/build-on-base/accept-payments/charge-on-a-schedule): the Commerce
  Payments Protocol (`AuthCaptureEscrow` + `SpendPermissionPaymentCollector`) pulls from a spend permission into an
  escrow and settles to a merchant. **The protocol has no scheduler**: the app runs its own job. The page's
  operational rules: one durable **billing key per period** (so a retry can't charge twice), retries **serialized**
  per subscription, the **operator key protected**, an optional MagicSpend withdrawal so a Coinbase-account balance
  can fund the charge. FROM-DOCS.
- **Base Pay Subscriptions** (CDP: `coinbase-wallet/reference/base-pay/subscriptions-overview`): `subscribe`,
  `getStatus`, `charge`, `revoke`, `getOrCreateSubscriptionOwnerWallet`. The "subscription owner" is a **CDP server
  wallet** (key held by CDP, Node only) and `charge` accepts a `paymasterUrl`. USDC goes to the owner wallet or a
  `recipient`. "No fees for merchants or users." FROM-DOCS.
- **Spend permissions** (CDP: `coinbase-wallet/improve-ux/spend-permissions`; contract reference
  `coinbase-wallet/reference/onchain-contracts/spend-permissions`): same `SpendPermissionManager` that RecurringBuy
  uses. Useful functions we don't call yet: `isRevoked`, `isValid`, `getCurrentPeriod` (period start, end, spend so
  far; reverts outside start/end), `revokeAsSpender`. The guide notes spend permissions in the Coinbase Wallet app
  (ex-Base App) are "coming soon", so today they work only in the Coinbase Smart Wallet / Base Account. FROM-DOCS.
- **SDK helpers** (`@base-org/account/spend-permission`, already in our lockfile at 2.4.0 via wagmi's
  `coinbaseWallet` connector; not imported by `src/`). VERIFIED in `node_modules`:
  - `requestSpendPermission` signs with plain `eth_signTypedData_v4`, the same call the app makes today.
  - `getPermissionStatus` is only onchain view calls (`remainingSpend`, `isRevoked`, `isExpired`, `isActive`,
    `currentPeriod`); viem can do the same without the SDK.
  - `fetchPermissions({account, chainId, spender})` calls `coinbase_fetchPermissions` on
    `https://rpc.wallet.coinbase.com`, Coinbase's own store of signed permissions. VERIFIED 11 Dec (host allowed by
    Ramit), with public addresses only:
    - No key needed. `spender` is required; `account` is **optional, although the docs say it is required**. With
      the spender alone, the store returns every wallet's permission for that spender: one spender with 2 wallets
      approved onchain in ~4 weeks returned 37 wallets (permissions signed but not yet used onchain are included,
      which is RecurringBuy's case: the first `buyWithPermission` registers it).
    - Each entry has `permissionHash`, the full `signature` (ERC-6492 wrapped where the wallet isn't deployed),
      `createdAt` and the permission fields. 29 of 30 recent onchain approvals (`SpendPermissionApproved` on the
      manager) were found in the store; the missing one was probably approved directly, not by signature.
    - Response has `pageDescription.nextCursor` (paging); not exercised (37 entries came in one page).
    - UNCLEAR: whether a permission signed through Inphinity's own `signTypedData` call (wagmi `coinbaseWallet`
      connector) is stored; very likely (the SDK's own `requestSpendPermission` uses the same call), to confirm with
      one real signature on staging. The spender-only query is undocumented and could change.
- **Gas:** CDP Paymaster sponsors only smart-account user operations, so it can't pay for an EOA keeper; a CDP server
  smart wallet as the executor could be sponsored. Base Transactions (Everest, date TBD) need the sender's signature
  per transaction and don't help automated buys. Validity transactions expire within 60 s and pay fees even when they
  revert. FROM-DOCS.
- **Ordering:** Base has no public mempool, but RPC providers can sell order flow and blocks order by priority fee:
  send keeper buys through a provider that doesn't. FROM-DOCS.
- **Security partners:** the Builder Stack lists Cantina, Hexens, FailSafe and Firepan (audits) and Chainalysis
  Hexagate (monitoring, free tier). FROM-DOCS.

**Why we can't simply use Base Pay Subscriptions:** it moves USDC to a wallet; RecurringBuy needs the pull and the
swap in one transaction (with the floor and the delivery checks), so the spender must stay the RecurringBuy contract.
What we can borrow is the operational pattern and pieces of the tooling (below and DECISIONS §50, 11 Dec update).

---

## Implications for Inphinity

**(a) Real stocks on mainnet**
1. **Porting is feasible without permission from Coinbase.** The fund contract can receive, hold and send Coinbase stocks, and routers can move them. All 338 tokens gate sender, receiver and executor only through **one shared blocklist (policy 5)**. There are no allowlists and no KYC for secondary holding. The residual risk is that the issuer blocklists the fund or a router, or rebinds a scope. Before every trade, check `policyExists`/`isAuthorized(5, fund)` and `isAuthorized(5, router)`. Monitor `PolicyUpdated` and `BlocklistUpdated`.
2. **Price coverage is the binding constraint, not legality or transfers.** Only **10 tokens have documented Chainlink feeds** (AAPL, AMZN, GOOGL, META, MSFT, MSTR, NVDA, SNDK, SPCX, TSLA). Two more (CRCL, INTC) have API NAV but no documented feed, and only 72 of 338 are even minted. Restrict index constituents to feed-backed tokens. The `IStockVenue.isListed` check should require a feed address, a minted supply and an unpaused oracle.
3. **No DEX venue is documented** apart from the 0x Swap API, which is an offchain quote requiring an API key. Build the `IStockVenue` adapter as a keeper-quoted 0x AllowanceHolder executor with an oracle-bounded `minOut`, or integrate whatever pools the partners provide. Apply staleness checks, since `holdSeconds` and quotes can drift from NAV, and the oracle never sees DEX prices.

**(b) Base Sepolia testnet**
4. **Base Sepolia has no Coinbase stocks, no equity feeds and no oracle registry. It does have the B20 factory, policy registry and activation registry, and `createB20` is permissionless there** (verified by simulation). Issue mock `XXXc` B20 Asset tokens with 8 decimals and your own `updateUIMultiplier` and `announce` calls. Deploy an `AggregatorV3` mock per token that returns `underlying × multiplier` with 8 decimals, plus a mock `getOracleParams(token)` registry. Optionally bind your own blocklist to all four transfer and mint scopes to mirror mainnet. For realism, also test against a Foundry fork of mainnet (`--hardfork base:Cobalt`). Remember that it may run pre-Denim executor rules.

**(c) NAV maths with multipliers**
5. **NAV = Σ `balanceOf(fund, token)` × `feedAnswer` / 10^(`decimals` + `feedDecimals`).** Use **raw** balances times the feed, which is already the per-token total-return price (underlying × multiplier). Do **not** use `balanceOfUI × feed`, which double-counts the multiplier. Read `decimals()` per token (8 today), never hard-code 18 or 6. Use `toUIAmount` only to *display* share counts. Index weights expressed in shares must be converted with `fromUIAmount`, which floors; account for ±1 ULP.
6. **Multipliers change both on schedule and instantly.** Dividends are reinvested via the multiplier; PMc is already at 1.5588. Because the feed is total-return, NAV stays continuous across splits and dividends. **Treat `paused == true` from `getOracleParams(token)` on `0x3f3E…5CaD` as a hard stop** for NAV-priced mint and redeem, and also reject a stale `updatedAt`. For history and audits, index `UIMultiplierUpdated` by `effectiveAtTimestamp`, drop updates cancelled by `UIMultiplierUpdateCancelled`, and join `Announcement` URIs to `/corporate-actions/{uuid}`. Use an RPC provider with `eth_getLogs`, because the public one refuses it.

**(d) Fund contracts holding B20 tokens**
7. **B20s are ordinary ERC-20s from the fund's perspective,** but they behave differently in four ways:
   - Every transfer can revert with `PolicyForbids` (blocklist) or `ContractPaused(TRANSFER)`, so wrap venue calls and keep in-kind redemption paths.
   - `approve` succeeds even when a transfer would fail.
   - A send to the token's own address reverts (Denim).
   - `permit` is ECDSA-only, so the contract must use `approve`.
   
   Detect genuine tokens with `IB20Factory.isB20Initialized`, not `isB20`.
8. **An index-fund share token can itself be a B20 Asset.** The factory is permissionless, and the share token would get roles, granular pause, policies, memos, `announce` disclosures and `extraMetadata` for free. Alternatively keep the existing ERC-20 share token. Either way:
   - Attribute keeper and user transactions with a Builder Code: register on dashboard.base.org, then use viem `dataSuffix`.
   - Optionally mint `fund.inphinity.base.eth` subnames through the Basenames registry's `setSubnodeRecord`. This is not documented by Base and its addresses come from memory.
   - Ship the non-US eligibility and "not an offer" disclaimers.

---

## Appendix: all 338 Coinbase tokenized stocks on Base mainnet

- Source: API `GET /v1/tokenized-stocks?page_size=500` (2026-11-11 ~22:15Z), cross-checked onchain against `decimals()`, `uiMultiplier()` and `totalSupply()`. There were zero mismatches. VERIFIED-ONCHAIN.
- Every token has `policyId(TRANSFER_SENDER/RECEIVER/EXECUTOR) = 5` (the shared BLOCKLIST). VERIFIED-ONCHAIN for all 338.
- "not minted" means the API `total_supply` is absent (0).
- Feed addresses are only those listed in LIST. No feed means no documented onchain price.

| # | Symbol | Name | Token address | Dec | Multiplier (onchain = API) | API total_supply | Chainlink feed (docs) |
|---|---|---|---|---|---|---|---|
| 1 | AALc | American Airlines Group Inc. | `0xB2000000000000000000004FeB8D277Dd14b08Bb` | 8 | 1 | not minted | none in docs |
| 2 | AAOIc | Applied Optoelectronics Inc | `0xb200000000000000000000cf36D05963A3E2205c` | 8 | 1 | 2204.2011 | none in docs |
| 3 | AAPLc | Apple Inc. | `0xb200000000000000000000C2e324d24d7eEcd1fb` | 8 | 1 | 6088.4036 | `0x787f13dEa48Db0897CbCDD985de77809D837F988` |
| 4 | ABNBc | Airbnb, Inc. | `0xb200000000000000000000045beafafBE0Dc7664` | 8 | 1 | not minted | none in docs |
| 5 | ABSIc | Absci Corporation | `0xb20000000000000000000010718397ACA876A20a` | 8 | 1 | not minted | none in docs |
| 6 | ABTc | Abbott Laboratories | `0xb200000000000000000000D6351D2Eb7ED29bf0b` | 8 | 1 | not minted | none in docs |
| 7 | ACHRc | Archer Aviation Inc. | `0xb2000000000000000000008a494D531D88cF55d6` | 8 | 1 | not minted | none in docs |
| 8 | ACMRc | ACM Research, Inc. | `0xB200000000000000000000Bd0EA991Ec5B5A8A03` | 8 | 1 | not minted | none in docs |
| 9 | ADBEc | Adobe Inc. | `0xB20000000000000000000034533Ed3961f222Cd4` | 8 | 1 | not minted | none in docs |
| 10 | ADIc | Analog Devices, Inc. | `0xB200000000000000000000c33e458d1f892A7917` | 8 | 1 | not minted | none in docs |
| 11 | AEHRc | Aehr Test Systems | `0xb2000000000000000000001775Bd17f2289DE527` | 8 | 1 | not minted | none in docs |
| 12 | AEOc | American Eagle Outfitters, Inc. | `0xB2000000000000000000006064f8EC027f042294` | 8 | 1 | not minted | none in docs |
| 13 | AFRMc | Affirm Holdings, Inc. | `0xb200000000000000000000896d4cF2f1866d9bCe` | 8 | 1 | not minted | none in docs |
| 14 | AIc | C3.ai, Inc. | `0xb20000000000000000000072B5C2B2D18Ee8A2a5` | 8 | 1 | not minted | none in docs |
| 15 | ALABc | Astera Labs, Inc. | `0xb200000000000000000000476C5a355AbE1a2794` | 8 | 1 | not minted | none in docs |
| 16 | ALNTc | Allient Inc. | `0xB20000000000000000000011EEA811eAEdb29156` | 8 | 1 | not minted | none in docs |
| 17 | AMATc | Applied Materials, Inc. | `0xb2000000000000000000009C1A6794874DdAb197` | 8 | 1 | not minted | none in docs |
| 18 | AMCc | AMC Entertainment Holdings, Inc. | `0xB200000000000000000000CD7e6b8042cb7c2BB5` | 8 | 1 | 9299.841 | none in docs |
| 19 | AMDc | Advanced Micro Devices, Inc. | `0xB2000000000000000000000d8Ce462E99ee7A47B` | 8 | 1 | 1017.922 | none in docs |
| 20 | AMGNc | Amgen Inc. | `0xB20000000000000000000049d38a179C97E33381` | 8 | 1 | not minted | none in docs |
| 21 | AMKRc | Amkor Technology, Inc. | `0xb2000000000000000000002C8b0e3d7Ff26f81a0` | 8 | 1 | not minted | none in docs |
| 22 | AMZNc | Amazon.com Inc. | `0xb200000000000000000000d9192b6B456483C2E8` | 8 | 1 | 7607.1707 | `0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295` |
| 23 | ANETc | Arista Networks, Inc. | `0xB200000000000000000000E71D4E45D1421251cb` | 8 | 1 | not minted | none in docs |
| 24 | ANFc | Abercrombie & Fitch Co. | `0xb20000000000000000000019641B253b3e2c8A24` | 8 | 1 | not minted | none in docs |
| 25 | APLDc | Applied Digital Corporation | `0xb2000000000000000000007Cbdf8fa3861E51721` | 8 | 1 | not minted | none in docs |
| 26 | APPc | AppLovin Corporation | `0xb20000000000000000000006f910a0e7BBD3c168` | 8 | 1 | 106.00158 | none in docs |
| 27 | ARMc | Arm Holdings plc | `0xB20000000000000000000026215D755356E5043f` | 8 | 1 | 255.4989 | none in docs |
| 28 | ASSTc | Strive, Inc. | `0xb2000000000000000000002Cd78D7C981e97c330` | 8 | 1 | not minted | none in docs |
| 29 | ASTSc | AST SpaceMobile, Inc. | `0xB200000000000000000000B1a29cF17A1819288a` | 8 | 1 | 42.171489 | none in docs |
| 30 | AURc | Aurora Innovation, Inc. | `0xb200000000000000000000cF62D7125cC77D2F96` | 8 | 1 | not minted | none in docs |
| 31 | AVGOc | Broadcom Inc. | `0xB200000000000000000000Fc737aeA6196aB5a4c` | 8 | 1 | 1147.0306 | none in docs |
| 32 | AXONc | Axon Enterprise, Inc. | `0xb2000000000000000000004cc3E96cEb78541d33` | 8 | 1 | not minted | none in docs |
| 33 | AXTIc | AXT Inc | `0xb200000000000000000000A640Ec8C1de0EFb484` | 8 | 1 | not minted | none in docs |
| 34 | BAc | The Boeing Company | `0xB200000000000000000000Fd10D35a781efB5C2F` | 8 | 1 | not minted | none in docs |
| 35 | BACc | Bank of America Corporation | `0xB200000000000000000000E3e784CDF88Df2959d` | 8 | 1 | not minted | none in docs |
| 36 | BALLc | Ball Corporation | `0xb200000000000000000000747BFfA52Fe2C2510B` | 8 | 1 | not minted | none in docs |
| 37 | BBAIc | BigBear.ai Holdings, Inc. | `0xb200000000000000000000898eD394469DB1845C` | 8 | 1 | not minted | none in docs |
| 38 | BEAMc | Beam Therapeutics Inc. | `0xB200000000000000000000dA21e7163dC02c0616` | 8 | 1 | not minted | none in docs |
| 39 | BEc | Bloom Energy Corporation | `0xb20000000000000000000016f9dfe862feBA122b` | 8 | 1 | 1253.7706 | none in docs |
| 40 | BIDUc | Baidu, Inc. | `0xb200000000000000000000d2b7D9aeE52F6C6BEf` | 8 | 1 | 405 | none in docs |
| 41 | BIIBc | Biogen Inc. | `0xB20000000000000000000077bbd6469ecFE8c0b4` | 8 | 1 | not minted | none in docs |
| 42 | BILIc | Bilibili Inc. | `0xb200000000000000000000ca7C6D1438e7245eb6` | 8 | 1 | 2350 | none in docs |
| 43 | BIRDc | Smartbird, Inc. | `0xB200000000000000000000535fE96f18204BFD96` | 8 | 1 | 1 | none in docs |
| 44 | BJc | BJ's Wholesale Club Holdings, Inc. | `0xB200000000000000000000082f7FEA8F2eE8f438` | 8 | 1 | not minted | none in docs |
| 45 | BKSYc | BlackSky Technology Inc. | `0xB200000000000000000000bC4d895DF1eEeD1d06` | 8 | 1 | not minted | none in docs |
| 46 | BLNKc | Blink Charging Co. | `0xB2000000000000000000004EC7c19212979672F9` | 8 | 1 | not minted | none in docs |
| 47 | BMNRc | BitMine Immersion Technologies, … | `0xB200000000000000000000eA2df44A307CaB279C` | 8 | 1 | 0.52705231 | none in docs |
| 48 | BNCc | BNB Standard Corporation | `0xb2000000000000000000008c1bAD82Fa061F818a` | 8 | 1 | not minted | none in docs |
| 49 | BOOTc | Boot Barn Holdings, Inc. | `0xB2000000000000000000003E5e2892158e25DD7b` | 8 | 1 | not minted | none in docs |
| 50 | BRK.Bc | Berkshire Hathaway Inc. Class B | `0xb20000000000000000000024170488e788CBbCb4` | 8 | 1 | not minted | none in docs |
| 51 | BROSc | Dutch Bros Inc. | `0xB2000000000000000000001ECFAcCd9047D3B544` | 8 | 1 | not minted | none in docs |
| 52 | BUDc | Anheuser-Busch InBev SA/NV | `0xB200000000000000000000c36ce081Dd09e86cA2` | 8 | 1 | 418 | none in docs |
| 53 | BXc | Blackstone Inc. | `0xB200000000000000000000645c1Ec509E4261682` | 8 | 1 | not minted | none in docs |
| 54 | BYNDc | Beyond Meat, Inc. | `0xB200000000000000000000801830b13b8E493423` | 8 | 1 | not minted | none in docs |
| 55 | BZFDc | BuzzFeed, Inc. | `0xB20000000000000000000084B031036E4dc7515B` | 8 | 1 | not minted | none in docs |
| 56 | CAKEc | Cheesecake Factory Inc | `0xb200000000000000000000f215E4C890CFb7176B` | 8 | 1 | 2.1248348 | none in docs |
| 57 | CANc | Canaan Inc. | `0xB200000000000000000000f32d61BA597EDdFbfd` | 8 | 1 | not minted | none in docs |
| 58 | CATc | Caterpillar Inc. | `0xB2000000000000000000005de7f2E0AcA219c070` | 8 | 1 | not minted | none in docs |
| 59 | CAVAc | CAVA Group, Inc. | `0xb2000000000000000000001b6e407239EB31EDCf` | 8 | 1 | not minted | none in docs |
| 60 | CBRSc | Cerebras Systems Inc. | `0xb200000000000000000000720133EeDF525f93E2` | 8 | 1 | 93.384584 | none in docs |
| 61 | CEGc | Constellation Energy Corporation | `0xb200000000000000000000Da9874B62B55e791b5` | 8 | 1 | not minted | none in docs |
| 62 | CELHc | Celsius Holdings, Inc. | `0xB2000000000000000000004161B4168d03841511` | 8 | 1 | not minted | none in docs |
| 63 | CGNXc | Cognex Corporation | `0xB2000000000000000000002451aF655AE942308D` | 8 | 1 | not minted | none in docs |
| 64 | CHPTc | ChargePoint Holdings, Inc. | `0xB2000000000000000000001cA01a48688eC7D3CC` | 8 | 1 | not minted | none in docs |
| 65 | CHWYc | Chewy, Inc. | `0xb200000000000000000000A5E12a1842DfcDb118` | 8 | 1 | not minted | none in docs |
| 66 | CIENc | Ciena Corporation | `0xB2000000000000000000008258e8647CEa5F4A19` | 8 | 1 | not minted | none in docs |
| 67 | CIFRc | Cipher Digital Inc. | `0xB200000000000000000000690275843B6e246286` | 8 | 1 | not minted | none in docs |
| 68 | CLFc | Cleveland-Cliffs Inc. | `0xb200000000000000000000bf75A42183508f2614` | 8 | 1 | not minted | none in docs |
| 69 | CLOVc | Clover Health Investments, Corp. | `0xb20000000000000000000055e63C4c1cDC6b7A36` | 8 | 1 | not minted | none in docs |
| 70 | CLSKc | CleanSpark, Inc. | `0xB200000000000000000000fa63cFFF5c794dbB95` | 8 | 1 | not minted | none in docs |
| 71 | CMCSAc | Comcast Corporation | `0xb2000000000000000000003bd46dbdE905508B16` | 8 | 1 | not minted | none in docs |
| 72 | CMGc | Chipotle Mexican Grill, Inc. | `0xB200000000000000000000E4A60215E10D6D8c2b` | 8 | 1 | not minted | none in docs |
| 73 | COHRc | Coherent Corp. | `0xB200000000000000000000A8C925F62e6D194715` | 8 | 1 | not minted | none in docs |
| 74 | COMPc | Compass, Inc. | `0xB200000000000000000000A1d16a625A68F38811` | 8 | 1 | not minted | none in docs |
| 75 | COPc | ConocoPhillips | `0xB200000000000000000000eC622942B76a2d3b21` | 8 | 1 | not minted | none in docs |
| 76 | CORZc | Core Scientific, Inc. | `0xB2000000000000000000001aaa9010Cd65f82c5E` | 8 | 1 | not minted | none in docs |
| 77 | CRCLc | Circle Internet Group Inc. | `0xB20000000000000000000019f6E7C675b73C2e4D` | 8 | 1 | 2056.9778 | none in docs (API has nav_price) |
| 78 | CRMc | Salesforce, Inc. | `0xB2000000000000000000006432a3a7991e718DBB` | 8 | 1 | not minted | none in docs |
| 79 | CROXc | Crocs, Inc. | `0xb200000000000000000000431a5C1E48E3b1d130` | 8 | 1 | not minted | none in docs |
| 80 | CRWDc | CrowdStrike Holdings, Inc. | `0xb200000000000000000000A0dE75786C9f8fC58c` | 8 | 1 | not minted | none in docs |
| 81 | CRWVc | CoreWeave, Inc. | `0xB200000000000000000000F111184A74720787E6` | 8 | 1 | 2534.527 | none in docs |
| 82 | CSCOc | Cisco Systems, Inc. | `0xb20000000000000000000015776Ea82655C4F034` | 8 | 1 | not minted | none in docs |
| 83 | CVNAc | Carvana Co. | `0xb200000000000000000000Ffb10718f880A48274` | 8 | 1 | not minted | none in docs |
| 84 | CVXc | Chevron Corporation | `0xB2000000000000000000003bf350E420c13e431a` | 8 | 1 | not minted | none in docs |
| 85 | DASHc | DoorDash, Inc. | `0xb200000000000000000000bf391678bf2e38CedB` | 8 | 1 | not minted | none in docs |
| 86 | DAVEc | Dave Inc. | `0xb2000000000000000000009BBA9A926f19cfF8e7` | 8 | 1 | not minted | none in docs |
| 87 | DDOGc | Datadog, Inc. | `0xb2000000000000000000002C99976e240eD773E6` | 8 | 1 | not minted | none in docs |
| 88 | DELLc | Dell Technologies Inc. | `0xb20000000000000000000050fE6d1Ef35B02E8fD` | 8 | 1 | not minted | none in docs |
| 89 | DHRc | Danaher Corporation | `0xB2000000000000000000001bcF0441201d513Fa5` | 8 | 1 | not minted | none in docs |
| 90 | DISc | The Walt Disney Company | `0xb2000000000000000000000bD75bF439A38bF7DF` | 8 | 1 | not minted | none in docs |
| 91 | DJTc | Trump Media & Technology Group C… | `0xb200000000000000000000428E3a3eebBb20692B` | 8 | 1 | 9780.9129 | none in docs |
| 92 | DNAc | Ginkgo Bioworks Holdings, Inc. | `0xB200000000000000000000CC17EEa8c9495E1499` | 8 | 1 | not minted | none in docs |
| 93 | DNUTc | Krispy Kreme, Inc. | `0xB2000000000000000000005c41b0018612629072` | 8 | 1 | not minted | none in docs |
| 94 | DOCNc | DigitalOcean Holdings, Inc. | `0xB20000000000000000000005bEFA57b9B871E737` | 8 | 1 | not minted | none in docs |
| 95 | DUOLc | Duolingo, Inc. | `0xb200000000000000000000A613D12dEAfBBb1Db7` | 8 | 1 | 11.201144 | none in docs |
| 96 | EATc | Brinker International, Inc. | `0xB200000000000000000000808E9CCA9ED8e4Da61` | 8 | 1 | not minted | none in docs |
| 97 | EBAYc | eBay Inc. | `0xB2000000000000000000007578836b0Ff7780EB4` | 8 | 1 | not minted | none in docs |
| 98 | ELFc | e.l.f. Beauty, Inc. | `0xb2000000000000000000006b7f6966EE0453E251` | 8 | 1 | not minted | none in docs |
| 99 | EMRc | Emerson Electric Co. | `0xB200000000000000000000FCD9C2A4Ee4A2B5481` | 8 | 1 | not minted | none in docs |
| 100 | ENPHc | Enphase Energy, Inc. | `0xB2000000000000000000007a90b2D9Ed101035A8` | 8 | 1 | not minted | none in docs |
| 101 | ENVXc | Enovix Corporation | `0xB200000000000000000000BBc68170Eb0b049E42` | 8 | 1 | not minted | none in docs |
| 102 | Fc | Ford Motor Company | `0xB200000000000000000000CE4f8fC7ba5cA0359b` | 8 | 1 | not minted | none in docs |
| 103 | FIGc | Figma, Inc. | `0xb2000000000000000000003Fa80315bFd87eFed8` | 8 | 1 | not minted | none in docs |
| 104 | FIGRc | Figure Technology Solutions, Inc. | `0xb2000000000000000000005A41bef59807119850` | 8 | 1 | not minted | none in docs |
| 105 | FIZZc | National Beverage Corp. | `0xB200000000000000000000ee6fD7De967ea1A0DC` | 8 | 1 | not minted | none in docs |
| 106 | FLNCc | Fluence Energy, Inc. | `0xB200000000000000000000695b10DD3E1B0EA070` | 8 | 1 | not minted | none in docs |
| 107 | FLYc | Firefly Aerospace Inc. | `0xB2000000000000000000004fc7a0C25178A0D633` | 8 | 1 | not minted | none in docs |
| 108 | FSLRc | First Solar, Inc. | `0xb200000000000000000000b096f2f6021Ac39617` | 8 | 1 | not minted | none in docs |
| 109 | FUBOc | FuboTV Inc. | `0xB200000000000000000000FfADA41C4ed20B8D0F` | 8 | 1 | not minted | none in docs |
| 110 | FUNc | Six Flags Entertainment Corporat… | `0xb2000000000000000000000199aE48796c61909e` | 8 | 1 | not minted | none in docs |
| 111 | FWDIc | Forward Industries, Inc. | `0xB2000000000000000000001e838D4bEb66cf8FB7` | 8 | 1 | not minted | none in docs |
| 112 | GAMEc | GameSquare Holdings, Inc. | `0xb2000000000000000000005550e8506124236271` | 8 | 1 | not minted | none in docs |
| 113 | GAPc | The Gap, Inc. | `0xb200000000000000000000bBA79A25EdfD4B66c0` | 8 | 1 | not minted | none in docs |
| 114 | GEc | General Electric Company | `0xb200000000000000000000F5049c6a6F3a47348d` | 8 | 1 | not minted | none in docs |
| 115 | GEMIc | Gemini Space Station, Inc. | `0xB2000000000000000000009C52748e1D1Cbd5fd6` | 8 | 1 | not minted | none in docs |
| 116 | GILDc | Gilead Sciences, Inc. | `0xb200000000000000000000AcccFe56da68b19a0D` | 8 | 1 | not minted | none in docs |
| 117 | GLWc | Corning Incorporated | `0xB2000000000000000000008C06c1B3E7590ac982` | 8 | 1 | not minted | none in docs |
| 118 | GLXYc | Galaxy Digital Inc. | `0xB2000000000000000000006de7888c3FffD803ac` | 8 | 1 | not minted | none in docs |
| 119 | GMEc | GameStop Corp. | `0xb2000000000000000000007790ed6E48e06eD935` | 8 | 1 | 1990.0073 | none in docs |
| 120 | GOOGLc | Alphabet Inc. | `0xb2000000000000000000002D0BA3164cc74f58B7` | 8 | 1.000377118676784 | 35673.294 | `0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2` |
| 121 | GPROc | GoPro, Inc. | `0xB200000000000000000000F0e13d9C1cdfd211C8` | 8 | 1 | not minted | none in docs |
| 122 | GSATc | Globalstar, Inc. | `0xb2000000000000000000007E032680bAd472032f` | 8 | 1 | not minted | none in docs |
| 123 | GSc | The Goldman Sachs Group, Inc. | `0xB200000000000000000000a82a0C88DD258eD141` | 8 | 1 | not minted | none in docs |
| 124 | GTLBc | GitLab Inc. | `0xb200000000000000000000df14B76C292A32982d` | 8 | 1 | not minted | none in docs |
| 125 | HDc | The Home Depot, Inc. | `0xB200000000000000000000b11c7e7295fE11fBa7` | 8 | 1 | not minted | none in docs |
| 126 | HIMSc | Hims & Hers Health, Inc. | `0xB20000000000000000000043a599976181Bcf336` | 8 | 1 | 15716.248 | none in docs |
| 127 | HOGc | Harley-Davidson, Inc. | `0xB2000000000000000000001FaA7Fa5eF4184eDE5` | 8 | 1 | not minted | none in docs |
| 128 | HOODc | Robinhood Markets, Inc. | `0xb2000000000000000000006F944897540579D3f2` | 8 | 1 | 1475.9921 | none in docs |
| 129 | HPEc | Hewlett Packard Enterprise Company | `0xB200000000000000000000d8aEccF70906AB125d` | 8 | 1 | not minted | none in docs |
| 130 | HPQc | HP Inc. | `0xB2000000000000000000009a3602cF5d020afA98` | 8 | 1 | not minted | none in docs |
| 131 | HSAIc | Hesai Group | `0xb200000000000000000000f3049F4aa834b23b64` | 8 | 1 | 2840 | none in docs |
| 132 | HSYc | The Hershey Company | `0xb200000000000000000000F327a373aa86Ac86A8` | 8 | 1 | not minted | none in docs |
| 133 | HTZc | Hertz Global Holdings, Inc. | `0xb2000000000000000000002601C5C94F435da168` | 8 | 1 | 225.71941 | none in docs |
| 134 | HUTc | Hut 8 Corp. | `0xb2000000000000000000006Ee1C139a723872e09` | 8 | 1 | not minted | none in docs |
| 135 | HYMCc | Hycroft Mining Holding Corporation | `0xb200000000000000000000fbC17101E786511A5E` | 8 | 1 | not minted | none in docs |
| 136 | IBMc | International Business Machines … | `0xb2000000000000000000009DB9ea88c3583B1EC8` | 8 | 1 | not minted | none in docs |
| 137 | IBRXc | ImmunityBio, Inc. | `0xB20000000000000000000077D13D6c79B6C11c5A` | 8 | 1 | not minted | none in docs |
| 138 | INFQc | Infleqtion, Inc. | `0xb200000000000000000000b387255897C96fA9B1` | 8 | 1 | not minted | none in docs |
| 139 | INFYc | Infosys Limited | `0xb200000000000000000000F6b0417af5F52341FC` | 8 | 1 | 2824 | none in docs |
| 140 | INTCc | Intel Corporation | `0xB2000000000000000000004AFF16039bA04bdFBc` | 8 | 1 | 2213.4 | none in docs (API has nav_price) |
| 141 | INTUc | Intuit Inc. | `0xb200000000000000000000989432cD85947EE845` | 8 | 1 | not minted | none in docs |
| 142 | IONQc | IonQ, Inc. | `0xb20000000000000000000058F143099d5F79b0ec` | 8 | 1 | not minted | none in docs |
| 143 | IRONc | Disc Medicine, Inc. | `0xb200000000000000000000bfeaBea0524c94AF03` | 8 | 1 | not minted | none in docs |
| 144 | ISRGc | Intuitive Surgical, Inc. | `0xB2000000000000000000002F7Bd112b645574214` | 8 | 1 | not minted | none in docs |
| 145 | ITc | Gartner, Inc. | `0xB20000000000000000000042CBbae483635C3774` | 8 | 1 | not minted | none in docs |
| 146 | JACKc | Jack in the Box Inc. | `0xb200000000000000000000B44f193b3fFdF17037` | 8 | 1 | not minted | none in docs |
| 147 | JNJc | Johnson & Johnson | `0xb20000000000000000000090658e3f9b29E2f5C2` | 8 | 1 | not minted | none in docs |
| 148 | JPMc | JPMorgan Chase & Co. | `0xB200000000000000000000FDe956536A25725156` | 8 | 1 | not minted | none in docs |
| 149 | KDc | Kyndryl Holdings, Inc. | `0xB200000000000000000000A8fff5B07C6c45a5d2` | 8 | 1 | not minted | none in docs |
| 150 | KLACc | KLA Corporation | `0xB200000000000000000000DBa9e310296C1066C0` | 8 | 1 | not minted | none in docs |
| 151 | KOc | The Coca-Cola Company | `0xb200000000000000000000ffef181DB6dC5ed6A3` | 8 | 1 | not minted | none in docs |
| 152 | KODKc | Eastman Kodak Company | `0xb200000000000000000000a63E35E673e3776B88` | 8 | 1 | not minted | none in docs |
| 153 | KRMNc | Karman Holdings Inc. | `0xB200000000000000000000A70e43DfF7aCC203B0` | 8 | 1 | not minted | none in docs |
| 154 | KSSc | Kohl's Corporation | `0xB200000000000000000000105A1f43ff3605C5De` | 8 | 1 | not minted | none in docs |
| 155 | LCIDc | Lucid Group, Inc. | `0xB20000000000000000000081050Ac3d4395Df527` | 8 | 1 | not minted | none in docs |
| 156 | LEUc | Centrus Energy Corp. | `0xB200000000000000000000fab55ad3773F2c8eF1` | 8 | 1 | not minted | none in docs |
| 157 | LFMDc | LifeMD, Inc. | `0xB200000000000000000000db15c02E133a9dAB99` | 8 | 1 | not minted | none in docs |
| 158 | LIc | Li Auto Inc. | `0xb200000000000000000000D61eFD9F54A23ef9eB` | 8 | 1 | 2852 | none in docs |
| 159 | LITEc | Lumentum Holdings Inc | `0xB200000000000000000000eDA6C2c6F11E0F838f` | 8 | 1 | 209.79422 | none in docs |
| 160 | LLYc | Eli Lilly & Co | `0xB200000000000000000000f1a0F91e34892E4718` | 8 | 1 | 139.66136 | none in docs |
| 161 | LOVEc | The Lovesac Company | `0xb200000000000000000000C3e498043bb44E8CbF` | 8 | 1 | not minted | none in docs |
| 162 | LRCXc | Lam Research Corporation | `0xB20000000000000000000034975347FF1848AAb9` | 8 | 1 | not minted | none in docs |
| 163 | LULUc | lululemon athletica inc. | `0xB200000000000000000000989dc22D3656717734` | 8 | 1 | not minted | none in docs |
| 164 | LUNRc | Intuitive Machines, Inc. | `0xB200000000000000000000674E1325DBdF06B309` | 8 | 1 | not minted | none in docs |
| 165 | LUVc | Southwest Airlines Company | `0xb200000000000000000000d5c0393796E92FCAB0` | 8 | 1 | not minted | none in docs |
| 166 | LYFTc | Lyft, Inc. | `0xB20000000000000000000005717Baa337022c782` | 8 | 1 | not minted | none in docs |
| 167 | LYVc | Live Nation Entertainment, Inc. | `0xb2000000000000000000001347ccD9e83d5Bf3e0` | 8 | 1 | not minted | none in docs |
| 168 | MARAc | MARA Holdings, Inc. | `0xB200000000000000000000a310e034E09186Fb2d` | 8 | 1 | not minted | none in docs |
| 169 | MCDc | McDonald's Corporation | `0xb200000000000000000000d2f4cf2f7DEBB244BB` | 8 | 1 | not minted | none in docs |
| 170 | MDBc | MongoDB, Inc. | `0xB20000000000000000000086ffFb23cBfbb1F1D8` | 8 | 1 | not minted | none in docs |
| 171 | MDGLc | Madrigal Pharmaceuticals, Inc. | `0xB2000000000000000000008D426f3543BaBeE7bB` | 8 | 1 | not minted | none in docs |
| 172 | MEDc | Medifast, Inc. | `0xb200000000000000000000C7d6120C543159aC73` | 8 | 1 | not minted | none in docs |
| 173 | METAc | Meta Platforms Inc. | `0xb2000000000000000000008bC8786B856E61707C` | 8 | 1.000313792289598 | 8884.3594 | `0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D` |
| 174 | MNSTc | Monster Beverage Corporation | `0xb2000000000000000000005BCdE0a6926919FEF9` | 8 | 1 | not minted | none in docs |
| 175 | MPc | MP Materials Corp. | `0xB2000000000000000000003958003d801724F9d3` | 8 | 1 | not minted | none in docs |
| 176 | MRKc | Merck & Co., Inc. | `0xb200000000000000000000241fe94fe97FcBf034` | 8 | 1 | not minted | none in docs |
| 177 | MRNAc | Moderna, Inc. | `0xB200000000000000000000e215e9B76ecBA02468` | 8 | 1 | 557.67168 | none in docs |
| 178 | MRVLc | Marvell Technology, Inc. | `0xB200000000000000000000eC3c4c7395Cc609813` | 8 | 1.00000186504828 | 1027.3198 | none in docs |
| 179 | MSFTc | Microsoft Corporation | `0xB200000000000000000000Ab99cFa739E253872B` | 8 | 1 | 2737.4412 | `0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c` |
| 180 | MSTRc | Strategy Inc. | `0xb2000000000000000000004884b426556b92883d` | 8 | 1 | 20418.985 | `0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a` |
| 181 | MUc | Micron Technology Inc. | `0xb200000000000000000000Fd2f87532B90095211` | 8 | 1.000100681176479 | 1214.396 | none in docs |
| 182 | MVISc | MicroVision, Inc. | `0xB2000000000000000000001BCf8E5022d7f61919` | 8 | 1 | not minted | none in docs |
| 183 | NDSNc | Nordson Corporation | `0xb2000000000000000000005B1E5aD3c6aeaBedDd` | 8 | 1 | not minted | none in docs |
| 184 | NEMc | Newmont Corporation | `0xb2000000000000000000003AA0410688bAf4Da88` | 8 | 1 | not minted | none in docs |
| 185 | NFLXc | Netflix Inc | `0xb20000000000000000000058B8c947e44011dFE6` | 8 | 1 | 7894.5872 | none in docs |
| 186 | NIOc | NIO Inc. | `0xb2000000000000000000002D2B5dc53c61f1bA06` | 8 | 1 | 15319 | none in docs |
| 187 | NKEc | NIKE, Inc. | `0xB20000000000000000000071F6c75C5892b09Beb` | 8 | 1 | not minted | none in docs |
| 188 | NNEc | NANO Nuclear Energy Inc. | `0xB20000000000000000000069d694d397b9388dAC` | 8 | 1 | not minted | none in docs |
| 189 | NOKc | Nokia Corporation | `0xB2000000000000000000005ac674f707E357409c` | 8 | 1.001960475625609 | 5799.0002 | none in docs |
| 190 | NOWc | ServiceNow, Inc. | `0xB20000000000000000000082Cd2C7801305808Df` | 8 | 1 | not minted | none in docs |
| 191 | NTLAc | Intellia Therapeutics, Inc. | `0xB20000000000000000000054a4a3659B55272125` | 8 | 1 | not minted | none in docs |
| 192 | NVAXc | Novavax Inc | `0xB200000000000000000000C597c476FCf9Aed3a8` | 8 | 1 | 2.2693075 | none in docs |
| 193 | NVDAc | NVIDIA Corporation | `0xb20000000000000000000078ee7ce2fE4908108C` | 8 | 1.00053793957637 | 42035.615 | `0x04689a41629776563E6822F76f2e57D148d28513` |
| 194 | NVOc | Novo Nordisk A/S | `0xb2000000000000000000008D5328e9208773dC58` | 8 | 1 | 818 | none in docs |
| 195 | NVTSc | Navitas Semiconductor Corporation | `0xb2000000000000000000002a0EC8F8861cE98983` | 8 | 1 | not minted | none in docs |
| 196 | OKLOc | Oklo Inc. | `0xB2000000000000000000009188EDFd2FCc8cc81e` | 8 | 1 | not minted | none in docs |
| 197 | OKTAc | Okta, Inc. | `0xb2000000000000000000002570652530A5E0F771` | 8 | 1 | not minted | none in docs |
| 198 | OMERc | Omeros Corporation | `0xb200000000000000000000178D4c37485ea47eF6` | 8 | 1 | not minted | none in docs |
| 199 | ONc | ON Semiconductor Corporation | `0xB20000000000000000000085367ee92c15B5F613` | 8 | 1 | not minted | none in docs |
| 200 | ONDSc | Ondas Inc. | `0xB200000000000000000000e7137cA231c5e35f25` | 8 | 1 | not minted | none in docs |
| 201 | OPADc | Offerpad Solutions Inc. | `0xB2000000000000000000003086b1355bd43e25Da` | 8 | 1 | not minted | none in docs |
| 202 | OPENc | Opendoor Technologies Inc. | `0xb200000000000000000000259694B27Bf052E7d7` | 8 | 1 | not minted | none in docs |
| 203 | OPNWc | OpenWorld, Inc. | `0xb2000000000000000000002a3E91E59fFc3CeD94` | 8 | 1 | not minted | none in docs |
| 204 | OPRAc | Opera Limited | `0xB200000000000000000000fE6b283199e6BD432d` | 8 | 1 | not minted | none in docs |
| 205 | ORCLc | Oracle Corporation | `0xb200000000000000000000347AFbA223D7B6b63C` | 8 | 1.000039988323339 | 2977.1975 | none in docs |
| 206 | OUSTc | Ouster, Inc. | `0xB200000000000000000000314B9f5F580168766a` | 8 | 1 | not minted | none in docs |
| 207 | PANWc | Palo Alto Networks, Inc. | `0xb2000000000000000000008b934a18e189efe90f` | 8 | 1 | not minted | none in docs |
| 208 | PATHc | UiPath, Inc. | `0xB2000000000000000000006D02167C4864e72bD2` | 8 | 1 | not minted | none in docs |
| 209 | PDDc | PDD Holdings Inc. | `0xB200000000000000000000c8A7223510467D8563` | 8 | 1 | 400 | none in docs |
| 210 | PENGc | Penguin Solutions, Inc. | `0xb200000000000000000000EF65AFE26a07bab24e` | 8 | 1 | not minted | none in docs |
| 211 | PEPc | PepsiCo, Inc. | `0xB2000000000000000000006d1bC7Faa266Eb099D` | 8 | 1 | not minted | none in docs |
| 212 | PFEc | Pfizer Inc | `0xB20000000000000000000018FE7eC7d6DfeeB528` | 8 | 1 | 9.8662783 | none in docs |
| 213 | PINSc | Pinterest, Inc. | `0xB2000000000000000000001dFD8c413Ecd6EC630` | 8 | 1 | not minted | none in docs |
| 214 | PLAYc | Dave & Buster’s Entertainment, I… | `0xB20000000000000000000087d144F2C70cd1A5F6` | 8 | 1 | not minted | none in docs |
| 215 | PLc | Planet Labs PBC | `0xB200000000000000000000cB6B2f4e33f0471556` | 8 | 1 | not minted | none in docs |
| 216 | PLNTc | Planet Fitness, Inc. | `0xb20000000000000000000011b20aebe0Bd567F1c` | 8 | 1 | not minted | none in docs |
| 217 | PLTRc | Palantir Technologies Inc. | `0xb2000000000000000000007d16372840dF4dAbbe` | 8 | 1 | 2757.1015 | none in docs |
| 218 | PLUGc | Plug Power Inc. | `0xB200000000000000000000C6dbAe193C95C4E056` | 8 | 1 | not minted | none in docs |
| 219 | PMc | Philip Morris International Inc. | `0xB2000000000000000000008FC2A8C23cf5937b66` | 8 | 1.558821201905387 | 0.2513925 | none in docs |
| 220 | PRc | Permian Resources Corporation | `0xB200000000000000000000a0390525880C1ac72B` | 8 | 1 | not minted | none in docs |
| 221 | PTONc | Peloton Interactive, Inc. | `0xB2000000000000000000009272A491812842Aa84` | 8 | 1 | 17.831662 | none in docs |
| 222 | PUMPc | ProPetro Holding Corp. | `0xB200000000000000000000E1b0b17fD671771813` | 8 | 1 | not minted | none in docs |
| 223 | PURRc | Hyperliquid Strategies Inc | `0xB20000000000000000000065ca0F772a5502E976` | 8 | 1 | not minted | none in docs |
| 224 | PYPLc | PayPal Holdings, Inc. | `0xb200000000000000000000450ad3abE5d4846c6E` | 8 | 1 | 161.06828 | none in docs |
| 225 | PZZAc | Papa John’s International, Inc. | `0xb20000000000000000000068987dacde1dB79Cd4` | 8 | 1 | not minted | none in docs |
| 226 | QBTSc | D-Wave Quantum Inc. | `0xb2000000000000000000000d46361d597f543d06` | 8 | 1 | not minted | none in docs |
| 227 | QCOMc | Qualcomm Incorporated | `0xB2000000000000000000005672D78eFF30D24665` | 8 | 1 | not minted | none in docs |
| 228 | QNTc | Quantinuum Inc. | `0xb2000000000000000000003963C3bEAA3eba9bfc` | 8 | 1 | not minted | none in docs |
| 229 | QSc | QuantumScape Corporation | `0xb200000000000000000000bD938fa95e3E20c5A1` | 8 | 1 | not minted | none in docs |
| 230 | QUBTc | Quantum Computing Inc. | `0xb200000000000000000000CA425ab42e07C35bC3` | 8 | 1 | 287.2101 | none in docs |
| 231 | QXOc | QXO, Inc. | `0xB2000000000000000000000Cd31253817b36f88a` | 8 | 1 | not minted | none in docs |
| 232 | RBLXc | Roblox Corporation | `0xB2000000000000000000005bd7AE89b9E6189Bb5` | 8 | 1 | 73.400463 | none in docs |
| 233 | RBRKc | Rubrik, Inc. | `0xb200000000000000000000B6354bC256DbCD93a8` | 8 | 1 | not minted | none in docs |
| 234 | RCATc | Red Cat Holdings, Inc. | `0xB200000000000000000000a67C3271F0584F6C1D` | 8 | 1 | not minted | none in docs |
| 235 | RDDTc | Reddit, Inc. | `0xb20000000000000000000066242d4067724cB7A1` | 8 | 1 | 651.79872 | none in docs |
| 236 | RDWc | Redwire Corporation | `0xB200000000000000000000cd7dFaef0423F1f103` | 8 | 1 | not minted | none in docs |
| 237 | REGNc | Regeneron Pharmaceuticals, Inc. | `0xb2000000000000000000006377b3C06A3e3e9ae5` | 8 | 1 | not minted | none in docs |
| 238 | RGTIc | Rigetti Computing, Inc. | `0xb200000000000000000000C22fFF2785Bb27b39A` | 8 | 1 | not minted | none in docs |
| 239 | RHc | RH | `0xB20000000000000000000080bAE0f654B5cC762C` | 8 | 1 | not minted | none in docs |
| 240 | RIOTc | Riot Platforms, Inc. | `0xb200000000000000000000bd0C7627b663c581A6` | 8 | 1 | not minted | none in docs |
| 241 | RIVNc | Rivian Automotive, Inc. | `0xB2000000000000000000003e4249C65bd6c037d9` | 8 | 1 | 2232.4266 | none in docs |
| 242 | RKLBc | Rocket Lab Corporation | `0xb200000000000000000000e8E50CBbb9a3861a3C` | 8 | 1 | 51.502082 | none in docs |
| 243 | RKTc | Rocket Companies, Inc. | `0xb200000000000000000000000D3176ee4af1102d` | 8 | 1 | not minted | none in docs |
| 244 | ROKc | Rockwell Automation, Inc. | `0xb200000000000000000000252C42b75F49DacF59` | 8 | 1 | not minted | none in docs |
| 245 | ROOTc | Root, Inc. | `0xB2000000000000000000004AA2B559CA0a0bbF5D` | 8 | 1 | not minted | none in docs |
| 246 | RRc | Richtech Robotics Inc. | `0xB20000000000000000000020790305A981E88a67` | 8 | 1 | not minted | none in docs |
| 247 | RTXc | RTX Corporation | `0xB200000000000000000000e6Eb8A05D09d73DAD5` | 8 | 1 | not minted | none in docs |
| 248 | RUMc | RUM Group Inc. | `0xb2000000000000000000000F28146Eb28ea2835B` | 8 | 1 | not minted | none in docs |
| 249 | RUNc | Sunrun Inc. | `0xb200000000000000000000b1b9200405Fb52A8cF` | 8 | 1 | not minted | none in docs |
| 250 | RXRXc | Recursion Pharmaceuticals, Inc. | `0xb200000000000000000000501Ef81F911eB57656` | 8 | 1 | not minted | none in docs |
| 251 | SAMc | The Boston Beer Company, Inc. | `0xb200000000000000000000e410ae30ABDdA3Aee0` | 8 | 1 | not minted | none in docs |
| 252 | SANc | Banco Santander, S.A. | `0xB20000000000000000000017BB66E9301E913A99` | 8 | 1.010571078868727 | 2491 | none in docs |
| 253 | SAPc | SAP SE | `0xb200000000000000000000da6F64c306234127E0` | 8 | 1 | 148 | none in docs |
| 254 | SBETc | Sharplink, Inc. | `0xb200000000000000000000559eC0BEdaacf436eA` | 8 | 1 | not minted | none in docs |
| 255 | SBUXc | Starbucks Corporation | `0xb200000000000000000000C3dE197eAC6faA1e64` | 8 | 1 | not minted | none in docs |
| 256 | Sc | SentinelOne, Inc. | `0xb2000000000000000000008CaE79B36e9269Eb86` | 8 | 1 | not minted | none in docs |
| 257 | SEc | Sea Limited | `0xB2000000000000000000003088798F6d0722AaAC` | 8 | 1 | 447 | none in docs |
| 258 | SERVc | Serve Robotics Inc. | `0xB2000000000000000000001A114de6d32433F3C0` | 8 | 1 | not minted | none in docs |
| 259 | SEZLc | Sezzle Inc. | `0xb2000000000000000000000C1F8aCD3c4496a762` | 8 | 1 | not minted | none in docs |
| 260 | SGc | Sweetgreen, Inc. | `0xB200000000000000000000b57f99Acec3A7490D0` | 8 | 1 | not minted | none in docs |
| 261 | SHAZc | SharonAI Holdings Inc. | `0xB2000000000000000000000D9947c759429e7fE5` | 8 | 1 | not minted | none in docs |
| 262 | SIDUc | Sidus Space, Inc. | `0xb2000000000000000000002B9AC07a0544688079` | 8 | 1 | not minted | none in docs |
| 263 | SKHYc | SK hynix Inc. | `0xb200000000000000000000187f7071D6E321a7d2` | 8 | 1 | 2287.7041 | none in docs |
| 264 | SKYDc | Skydance Corporation | `0xB200000000000000000000a21B5ae62fEA392B73` | 8 | 1 | not minted | none in docs |
| 265 | SLDPc | Solid Power, Inc. | `0xb200000000000000000000dF3EB2AF7316B29122` | 8 | 1 | not minted | none in docs |
| 266 | SLSc | SELLAS Life Sciences Group, Inc. | `0xB2000000000000000000000C431e2a7c0CE7Ea31` | 8 | 1 | not minted | none in docs |
| 267 | SMCIc | Super Micro Computer, Inc. | `0xB20000000000000000000065F11d53A1e442bB84` | 8 | 1 | not minted | none in docs |
| 268 | SMPLc | The Simply Good Foods Company | `0xB2000000000000000000001409f816682b7772b7` | 8 | 1 | not minted | none in docs |
| 269 | SMRc | NuScale Power Corporation | `0xb200000000000000000000978546Fe604b8dcbC6` | 8 | 1 | not minted | none in docs |
| 270 | SNAPc | Snap Inc. | `0xb2000000000000000000003F265aB1f74Dd89AC0` | 8 | 1 | not minted | none in docs |
| 271 | SNDKc | Sandisk Corporation | `0xb200000000000000000000397293Cb8cda9a10c5` | 8 | 1 | 1774.9502 | `0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA` |
| 272 | SNOWc | Snowflake Inc. | `0xB2000000000000000000004AcDC9A922FCfBCc7f` | 8 | 1 | not minted | none in docs |
| 273 | SOFIc | SoFi Technologies, Inc. | `0xB2000000000000000000003eF37a7c863DC1482A` | 8 | 1 | not minted | none in docs |
| 274 | SONYc | Sony Group Corporation | `0xb200000000000000000000a26326a922FFA87f6C` | 8 | 1 | 1705 | none in docs |
| 275 | SOUNc | SoundHound AI, Inc. | `0xB2000000000000000000002137743D4a01Fe4e88` | 8 | 1 | 3.9324326 | none in docs |
| 276 | SPBc | Spectrum Brands Holdings, Inc. | `0xb200000000000000000000Ec3cD781ACaD151fDC` | 8 | 1 | not minted | none in docs |
| 277 | SPCEc | Virgin Galactic Holdings, Inc. | `0xb200000000000000000000d65c9253b025Af8C56` | 8 | 1 | not minted | none in docs |
| 278 | SPCXc | Space Exploration Technologies C… | `0xb2000000000000000000007b9fcbd005511aCBd5` | 8 | 1 | 24478.229 | `0x6A634B235903C4ad6376892180d6fF8612e3Fa68` |
| 279 | SRPTc | Sarepta Therapeutics, Inc. | `0xB200000000000000000000964b7F3f335d7e70B5` | 8 | 1 | not minted | none in docs |
| 280 | STZc | Constellation Brands, Inc. | `0xB2000000000000000000001AC12227a8aE0Ef3Ac` | 8 | 1 | not minted | none in docs |
| 281 | SWBIc | Smith & Wesson Brands, Inc. | `0xb2000000000000000000003FE90a64263B7F9E74` | 8 | 1 | not minted | none in docs |
| 282 | SYMc | Symbotic Inc. | `0xb20000000000000000000047984EcaE84db5fcF9` | 8 | 1 | not minted | none in docs |
| 283 | TAPc | Molson Coors Beverage Company | `0xb200000000000000000000e0B9460c97F38f412F` | 8 | 1 | not minted | none in docs |
| 284 | TDOCc | Teladoc Health, Inc. | `0xB200000000000000000000A49b5EED0c1CF792BA` | 8 | 1 | not minted | none in docs |
| 285 | TEAMc | Atlassian Corporation | `0xB2000000000000000000004217B9b4f6f6aCb7B8` | 8 | 1 | not minted | none in docs |
| 286 | TEMc | Tempus AI, Inc. | `0xb200000000000000000000d033253ABB1104107b` | 8 | 1 | not minted | none in docs |
| 287 | TERc | Teradyne, Inc. | `0xB2000000000000000000006BC65AF32d24870A2d` | 8 | 1 | not minted | none in docs |
| 288 | TGTc | Target Corporation | `0xb200000000000000000000c715439d0CC5A8c67d` | 8 | 1 | not minted | none in docs |
| 289 | TGTXc | TG Therapeutics, Inc. | `0xb2000000000000000000003A67b9f116f25513d6` | 8 | 1 | not minted | none in docs |
| 290 | TKOc | TKO Group Holdings, Inc. | `0xB200000000000000000000b8f841940325DB6B2c` | 8 | 1 | not minted | none in docs |
| 291 | TKRc | The Timken Company | `0xB20000000000000000000049B9fC3b3c8C9402ff` | 8 | 1 | not minted | none in docs |
| 292 | TRONc | Tron Inc. | `0xb2000000000000000000000A22ac22D031B657DA` | 8 | 1 | not minted | none in docs |
| 293 | TSLAc | Tesla Inc. | `0xb2000000000000000000001e800a7f5189430cD0` | 8 | 1 | 6425.218 | `0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4` |
| 294 | TTDc | The Trade Desk, Inc. | `0xB2000000000000000000008baF7bb82e4C37743f` | 8 | 1 | not minted | none in docs |
| 295 | TTMIc | TTM Technologies, Inc. | `0xB2000000000000000000007292D3D91c6b559058` | 8 | 1 | not minted | none in docs |
| 296 | TTWOc | Take-Two Interactive Software, I… | `0xB200000000000000000000f720C26062Bc3067Da` | 8 | 1 | 1245.4757 | none in docs |
| 297 | TWSTc | Twist Bioscience Corporation | `0xB200000000000000000000A15628dCEA6934EDE0` | 8 | 1 | not minted | none in docs |
| 298 | UAAc | Under Armour, Inc. | `0xb200000000000000000000879A74C76C73a27d71` | 8 | 1 | not minted | none in docs |
| 299 | UBERc | Uber Technologies, Inc. | `0xb200000000000000000000cAE20cb1446462e24c` | 8 | 1 | not minted | none in docs |
| 300 | Uc | Unity Software Inc. | `0xB200000000000000000000902F48CBa1f39149F7` | 8 | 1 | not minted | none in docs |
| 301 | ULc | Unilever Plc | `0xB200000000000000000000349ef3Aa93a0897476` | 8 | 1 | 564 | none in docs |
| 302 | ULTAc | Ulta Beauty, Inc. | `0xb20000000000000000000053d000bAC95662D1e4` | 8 | 1 | not minted | none in docs |
| 303 | UMACc | Unusual Machines, Inc. | `0xb2000000000000000000003aE0817C304acBB1DE` | 8 | 1 | not minted | none in docs |
| 304 | UNHc | UnitedHealth Group Incorporated | `0xb200000000000000000000c367d37d07150182A2` | 8 | 1 | 67.004189 | none in docs |
| 305 | UPSTc | Upstart Holdings, Inc. | `0xB2000000000000000000007A8a3Ab2d3b319036D` | 8 | 1 | not minted | none in docs |
| 306 | USARc | USA Rare Earth, Inc. | `0xB200000000000000000000D80D163781a37A20F6` | 8 | 1 | not minted | none in docs |
| 307 | USDEc | StablecoinX Inc. | `0xB2000000000000000000009426B660396eBCf343` | 8 | 1 | not minted | none in docs |
| 308 | VALEc | Vale S.A. | `0xB20000000000000000000063376b142C0764B489` | 8 | 1 | 3503 | none in docs |
| 309 | Vc | Visa Inc. | `0xB20000000000000000000054b11Fd279a4f7D4EF` | 8 | 1 | not minted | none in docs |
| 310 | VKTXc | Viking Therapeutics, Inc. | `0xb200000000000000000000979eF4Dd6A001b58b1` | 8 | 1 | not minted | none in docs |
| 311 | VOYGc | Voyager Technologies, Inc. | `0xb2000000000000000000004F13a2441D3C82eE54` | 8 | 1 | not minted | none in docs |
| 312 | VPGc | Vishay Precision Group, Inc. | `0xb20000000000000000000051B531471096C5CAf6` | 8 | 1 | not minted | none in docs |
| 313 | VRTc | Vertiv Holdings Co | `0xB200000000000000000000b2E8dBA585B1ffB158` | 8 | 1 | not minted | none in docs |
| 314 | VRTXc | Vertex Pharmaceuticals Incorpora… | `0xb200000000000000000000B92922f6d0c592a456` | 8 | 1 | not minted | none in docs |
| 315 | VSTc | Vistra Corp. | `0xB20000000000000000000079DC24fe2FBD09110f` | 8 | 1 | not minted | none in docs |
| 316 | VSXYc | Victoria's Secret & Co. | `0xB200000000000000000000a9dabFD3F0c5f21304` | 8 | 1 | not minted | none in docs |
| 317 | VVVc | Valvoline Inc | `0xb200000000000000000000FEC679b39992F67627` | 8 | 1 | not minted | none in docs |
| 318 | Wc | Wayfair Inc. | `0xb20000000000000000000089BC72C3E637a02AdB` | 8 | 1 | not minted | none in docs |
| 319 | WDCc | Western Digital Corporation | `0xb2000000000000000000008fde21a1F5c69FeC0b` | 8 | 1 | 0.02405338 | none in docs |
| 320 | WENc | Wendy's Co | `0xB20000000000000000000044E3CD7a0E1028E57a` | 8 | 1 | 241.76559 | none in docs |
| 321 | WGSc | GeneDx Holdings Corp. | `0xB200000000000000000000c6F4B26Bd2BE77F18D` | 8 | 1 | not minted | none in docs |
| 322 | WINGc | Wingstop Inc. | `0xB200000000000000000000281C973bf2555dD94B` | 8 | 1 | not minted | none in docs |
| 323 | WKHSc | Workhorse Group Inc. | `0xb200000000000000000000DfA6C77AEa5329D187` | 8 | 1 | not minted | none in docs |
| 324 | WMTc | Walmart Inc. | `0xb2000000000000000000008a7508619c717A7106` | 8 | 1 | not minted | none in docs |
| 325 | WOLFc | Wolfspeed, Inc. | `0xB2000000000000000000008Df9Bc22Db1d7dA2a5` | 8 | 1 | not minted | none in docs |
| 326 | WOOFc | Petco Health and Wellness Compan… | `0xB200000000000000000000b5e07d13B2D68D60Dd` | 8 | 1 | not minted | none in docs |
| 327 | WRDc | WeRide Inc. | `0xb200000000000000000000e88EFe88D8aDE3f0dA` | 8 | 1 | 7504 | none in docs |
| 328 | WTIc | W&T Offshore, Inc. | `0xb200000000000000000000d2f94f19Aa759f4690` | 8 | 1 | not minted | none in docs |
| 329 | WULFc | TeraWulf Inc. | `0xb200000000000000000000432a1d2Bd864ACEc82` | 8 | 1 | not minted | none in docs |
| 330 | WWc | WW International, Inc. | `0xb20000000000000000000089221e238277d52515` | 8 | 1 | not minted | none in docs |
| 331 | XOMc | ExxonMobil Holdings Corporation | `0xb20000000000000000000065F7d0D6aac5fD4Bfd` | 8 | 1 | not minted | none in docs |
| 332 | XXIc | Twenty One Capital, Inc. | `0xB200000000000000000000115bf2283265FB04Db` | 8 | 1 | not minted | none in docs |
| 333 | XYZc | Block, Inc. | `0xB20000000000000000000067C8C151f24E1c9924` | 8 | 1 | not minted | none in docs |
| 334 | YETIc | YETI Holdings, Inc. | `0xb200000000000000000000613C15F118DF2b189B` | 8 | 1 | not minted | none in docs |
| 335 | YUMc | YUM! Brands, Inc. | `0xB2000000000000000000005C8324136dE0f4134a` | 8 | 1 | not minted | none in docs |
| 336 | ZBRAc | Zebra Technologies Corporation | `0xb200000000000000000000e2C4CB0F18B68Cc776` | 8 | 1 | not minted | none in docs |
| 337 | ZMc | Zoom Communications, Inc. | `0xB2000000000000000000000E63b7B0b6BC5B9213` | 8 | 1 | not minted | none in docs |
| 338 | ZSc | Zscaler, Inc. | `0xB20000000000000000000076A288B15B61Ec78F6` | 8 | 1 | not minted | none in docs |
