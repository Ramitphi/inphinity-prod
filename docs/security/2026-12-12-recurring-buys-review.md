# Security review: recurring buys, live on Base (12 Dec 2026)

Asked by Ramit: "run a good security analysis… how people can misuse these things or try to steal funds… then think
like every key has been compromised."

**Scope:**
- **Contracts, live on Base:**
  - RecurringBuy `0xBbdE50fB1Dc9D8Cd9A00093270359bFff868fb1b`
  - KeeperRelay `0xf2EC0e0b1c36d4bb7A77cB9877597A0E1B4EC4E4`
- **Server:** the keeper cron, the recurring API, the database and the RPC.
- **App:** the setup, cancel and edit flows.
- **Around them:** deployment, supply chain and every key.

**Code:** staging at 3954dea (after #100). The deployed bytecode is identical to that commit.

**How:**
- Three independent reviewers, each on one area: onchain, server and keeper, app and wallet flows.
- Proofs of concept on a Base fork at block 69,249,035. Coinbase's stock tokens can't run in a local EVM, so the PoCs mock only the Universal Router and Bankr's NAV for COMPUTE. Server PoCs run on a local Postgres.
- Every finding below was re-checked in the code, and the PoCs were re-run by hand.

**Nothing was sent onchain, and nothing was written to the live sites**, except two `POST {buyTx}` calls that recorded Ramit's own buys.

## Bottom line

- **Nobody can steal USDC a user has approved to RecurringBuy.** This holds for an outsider, a malicious user, our keeper, the relay owner, and every key we hold together.
  - A buy always pulls exactly the plan's amount, at most once per period.
  - The index tokens always go to the plan's owner, above a NAV floor (the plan's cost cap, 2% by default, 10% at most).
  - Nothing is left behind in the contract: no balance and no Permit2 allowance, checked live.
  - Reentrancy, fake indexes, donations, hostile smart-account code, strangers cancelling or closing plans, and early buys all fail in PoCs.
- **The catastrophic path is the website, not the contracts.** Anyone who controls what `inphinity.trade` serves (Vercel, GitHub, DNS or an npm dependency) can ask *new* visitors to approve USDC to an attacker. That's true of every dapp; the defences are account security and pinning the spender address.
- **The real problems found are in the keeper and operations:**
  - The documented kill switch doesn't work.
  - The keeper key now sits in staging deployments, next to a leaked `CRON_SECRET`.
  - A cheap trick can stall the keeper for every plan on an index.
  - The keeper runs everything when the database is down.
  - The app has one approval bug that will start closing users' plans in about a year.

## Do now (Ramit)

1. **Take the keeper key out of staging, and rotate it.**
   - **Why:** Vercel copies variables into each deployment when it's built. Removing `RECURRING_KEEPER_KEY` from settings doesn't remove it from deployments already built. The staging deployments built during the test still hold the key and the `CRON_SECRET` that was shown in a screenshot. Anyone holding that secret can trigger buys from them. The damage is bounded (only due buys, within each cap), but it's live.
   - **Steps:**
     1. Make a new keeper wallet.
     2. From `phlux-admin`: `relay.setOperator(new, true)`, then `relay.setOperator(0xde6e…9Bb6, false)`.
     3. Set the new key on Production only.
     4. Rotate `CRON_SECRET` (Production and Preview) and redeploy.
     5. Delete the old staging deployments in Vercel, or keep Deployment Protection on.
   - I'll prepare and simulate the two relay transactions.
2. **Correct the runbook's kill switch.** "Unset the key in Vercel" does not stop a running deployment. The real kill switch is `setOperator(keeper, false)` from the relay owner, which takes effect in the next block.
3. **Move relay ownership to a Safe or a hardware wallet.** This is the key that adds keepers. Today it's a hot keystore.

## Findings

Severity: **High** = users can lose money or the service can be stopped cheaply; **Medium** = bounded loss, cheap denial of service, or a compliance gap; **Low** / **Info** = hardening.

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | Kill switch doesn't work; keeper key + leaked cron secret live in staging deployments | High (ops) | confirmed (Vercel behaviour, code) |
| 2 | One fee plan stalls the keeper for every plan on an index | Medium | PoC; **fixed in #103** |
| 3 | Approval for a new plan can fall below what other plans need, so anyone can close them | Medium | PoC (eth_call on live code) |
| 4 | Keeper fails open when the database is down | Medium | PoC; **fixed (prod-ready)** |
| 5 | Registration spam: cheap permanent entries, total cap not serialised | Medium | PoC |
| 6 | A Vercel variable can change the spender the app asks users to approve | Medium | code; **fixed (prod-ready)** |
| 7 | Keeper ETH can be drained by many tiny real plans (fee 0) | Medium | estimate |
| 8 | A wrong but "complete" Bankr NAV makes the floor useless | Medium (trust) | PoC |
| 9 | The location check is on whoever registers, not the plan's owner; Edit skips the gate | Medium (compliance) | PoC; **Edit gate fixed (prod-ready)**; registration part open |
| 10 | Keeper sends `minShares = 0` | Low | code |
| 11 | Plan scan can skip a plan for about 17 hours at 20,000 registrations | Low | PoC |
| 12 | Smaller items (see list) | Low/Info | mixed |

### 1. The kill switch doesn't work, and the keeper key is in staging deployments (High, ops)
- **What:** DECISIONS §50's runbook says "stop the keeper: unset `RECURRING_KEEPER_KEY`".
  - Vercel applies a variable change only to new deployments. The running Production deployment keeps the key, and the cron keeps sending.
  - Every staging deployment built while the key was scoped to `staging` still holds it at its own URL, together with `CRON_SECRET`, which was exposed in a screenshot on 12 Dec.
  - Once the addresses are hard-coded, unsetting `RECURRING_ADDRESS` won't stop it either: the server falls back to the constant (`src/lib/recurring-server.ts:115-116`).
- **Impact:** anyone holding the secret can trigger the keeper from those deployments at a moment of their choice. Only due buys, within each cap, so no theft. It does let them choose the timing for a sandwich (see #10).
- **Fix:** under "Do now". The kill switch is `KeeperRelay.setOperator(keeper, false)`. Keep `RECURRING_KEEPER_KEY` and `CRON_SECRET` on Production only, and use a separate `KEEPER_CRON_SECRET` (the other cron endpoints share `CRON_SECRET` today).

### 2. One fee plan stalls the keeper for every plan on an index (Medium; fixed in #103)
- **How:**
  - An attacker creates their own plan: 5 USDC on a popular index, `keeperFee` 0.10 USDC (the contract's maximum), cap equal to Bankr's fee. Then they register it; registration doesn't check the fee.
  - The fee comes out before the swap, but the floor is on the full amount, so this plan always reverts with `V4TooLittleReceived`.
  - The keeper reads that revert as "this index costs about 2.6% right now" (`impliedCostBps`, `recurring-server.ts:242`; the `seenCost` shortcut, `:419-458`). It then skips every other plan on the index with a lower cap, which includes every default plan (2%).
  - Each skip counts as a try, so after 4 tries victims are only retried hourly.
  - Daily attacker plans that are "urgent" go to the front of the queue and poison every run.
- **Impact:** buys are delayed or skipped for everyone on the index, and history falsely says "cost above your cap". In the worst case the delay pushes buys into the last-2-hours open window, where anyone may trigger them at a moment they choose (bounded by the cap). Capital needed: 5 USDC, never spent.
- **Evidence:** `contracts/test/attack/LiveAttack.t.sol::test_feePlan_fakesHighImpliedCost_forKeeperSeenCost` ("true cost bps 60, implied 259"). `docs/security/pocs/keeper-poison.test.ts.txt` has 3 tests.
- **Fix:**
  - Reject `keeperFee ≠ KEEPER_FEE` at registration, and in the keeper.
  - Subtract the fee in `impliedCostBps`.
  - Use the shortcut only from plans with fee 0 and an amount at least the victim's, or drop it, since simulations are free.
  - Don't count shortcut skips as tries.

### 3. An approval for a new plan can be lower than other plans need (Medium)
- **What:** setup approves `committed − endedLeft + budget` (`src/components/Recurring.tsx`, the approve step). When the wallet has a plan that has ended but isn't closed, with leftover greater than the new plan's budget, that's below `committed`.
  - Between the approve and the save, anyone can call `closeUnderApproved(owner)` and close all the user's active plans. Our keeper does this on its next run if the user abandons the save, and the app's own "close stopped plans" step does it on a retry.
  - The contract itself is fine: `createPlan` closes ended plans first. Only the window between the two transactions is exposed.
- **When:** plans end after about a year, and only plans with skipped buys have leftover, so roughly from late 2027 on. Edit has the same issue.
- **Evidence:** the reviewer's run against the real app plus `eth_call` on the live contract:
  - committed 6,900, of which 2,000 belongs to an ended plan; new plan 5 USDC weekly; the app approves 5,160.
  - A stranger's `closeUnderApproved` succeeds at 5,160 and reverts at 6,900.
- **Fix:** close ended plans first (`closeEnded(id)`, open to anyone) and approve `committed + budget`. Or approve `max(committed, committed − endedLeft + budget)`. Add a unit test.

### 4. The keeper fails open when the database is down (Medium)
- **What:** if `migrate`, the run lease or the listing throws, the cron drops the database and runs "from the chain only" (`api/cron/recurring.ts:88-91`). That means:
  - no lease, so overlapping runs can double-send, revert and clash on nonces;
  - no quarantine and no back-off;
  - every plan that names the relay is run, including plans never registered: no location or stock-only check.
- **Evidence:** server PoC (unregistered plans 1–3 all queued).
- **Fix:** when the database is down, dry run only and log loudly.

### 5. Registration spam (Medium)
- **Cheap permanent entries:** a plan that has bought once no longer needs USDC to register. That's my change from earlier on 12 Dec, made for the background registration. A spammer buys once, sells the tokens back, and holds a registration slot for about $0.20 each; about $4k fills `MAX_TOTAL` (20,000), and new users then see "recurring buys are full". The keeper drops such plans, but they re-register at once.
- **Total cap not enforced under concurrency:** the lock is per wallet. 40 saves at once from 40 wallets with 10 slots left stored 16–17.
- **Evidence:** server PoC.
- **Fix:**
  - Require a buy's USDC (or a buy in the last period) at registration.
  - Add a cooldown before a dropped plan can re-register.
  - Lock the total count per contract.
  - Cap per index or per funding source.

### 6. A Vercel variable decides the spender (Medium; needs Vercel access)
- **What:** `VITE_RECURRING_ADDRESS` and `VITE_RECURRING_RELAY` override the constants whenever set, with no check of code hash or `relay.target()`.
- **Impact:** anyone who can edit Vercel variables, with no PR or review, can point the app's USDC approval at their own contract. A wrong spender takes everything approved: 52× (or 365×) the buy amount, per user. This matters even after the addresses are hard-coded.
- **Fix:**
  - Hard-code both addresses and ignore the variables once they're set, in the app and on the server.
  - At load, and in the cron, check `relay.target() == RECURRING_BUY` and the bytecode hash.
  - Show the spender address with a Basescan link in the approve step.

### 7. Keeper ETH can be drained (Medium)
- **What:** with `KEEPER_FEE = 0`, Inphinity pays about 3.1–3.3M gas per buy, about 0.00002 ETH today. 0.0054 ETH covers about 270 buys. Someone with 54 wallets × 5 daily $5 plans keeps the tokens and costs the keeper all its ETH in a few days, for about $10/day in index fees. There's no gas-price ceiling either (`estimateFeesPerGas` is used as is).
- **Impact:** buys stop for everyone until the keeper is topped up.
- **Fix:**
  - Alert on the keeper balance.
  - Add a `maxFeePerGas` ceiling.
  - Set a per-owner daily gas budget in the keeper.
  - Raise the minimum amount for daily plans, or turn on a small keeper fee.

### 8. A wrong Bankr NAV makes the price floor useless (Medium, trust in Bankr)
- **What:** the floor and the fill use the same oracle. A NAV that is 10× wrong but marked `complete` lets a buy deliver 10% of fair value and still pass.
- **Who controls it:** Bankr's registry, whose guardian is a 2-of-2 Safe `0x5f8D…`, plus Bankr's price signer and Chainlink feeds.
- **Impact:** bounded to one buy per plan per period; the rest of the approval is unreachable. But the keeper runs every due buy within 15 minutes, so one bad period hits every plan quickly.
- **Evidence:** `LiveAttack.t.sol::test_wrongNav_floorFollowsOracle_lossBoundedToOneBuyPerPeriod`.
- **Fix:**
  - A keeper-side sanity check: NAV per share against the last fill or Chainlink directly, plus a circuit breaker on large moves between runs.
  - Pass `minShares` from that check (see #10).

### 9. Compliance gaps (Medium, compliance)
- **Registration:** the location check is on whoever registers a plan, not on its owner. A US user can create a plan on the contract directly, and anyone (or Portfolio's auto-sync on another device) can register it. Unknown country passes. Server PoC.
- **Edit:** skips the eligibility gate. In a blocked region, Edit still runs cancel → approve → create. App PoC.
- **Fix:**
  - Gate Edit with `gateFor(elig, 'buy')`.
  - For registration, either require a signature by the owner, made from an allowed location, or record the gap as an accepted risk in DECISIONS (the app already turns buying off in blocked regions).

### 10. The keeper sends `minShares = 0` (Low)
- `recurring-server.ts:377`. The plan's NAV floor still applies, but anyone who sees the keeper's transaction before inclusion can take up to the cap.
- Base has no public mempool (the sequencer is private), which makes this hard today.
- **Fix:** pass the simulated shares minus a small tolerance, and send through a private RPC.

### 11. Plan scan coverage (Low)
- The scan rotation moves 200 ids per run, whatever the 30-second budget covered. At 20,000 registrations a plan can go about 17 hours unread.
- **Fix:** keep a cursor where the last run stopped.

### 12. Smaller items (Low / Info)
- **Shared RPC key:** the keeper shares the RPC key with the public `/api/rpc` (no Origin needed, limited per IP per instance), which can use up its quota. Use a separate keeper RPC key, plus a Vercel WAF rule.
- **One failing read skips the run's bookkeeping:** fixed in #101 (merged): each send is now recorded on its own, and the block time is read again on a lagging node. Use `allSettled` per send and record attempts first.
- **Preview builds share production's database** (if `POSTGRES_URL` is scoped to Preview). Dry runs write attempts and remove registrations. Fix: a DB role without DDL rights, and dry runs that write nothing.
- **Schema setup on cold starts:** `migrate()` runs on every cold start and can queue behind long transactions. Set a `lock_timeout`, or migrate at deploy.
- **Edit text doesn't match the wallet:** Edit shows one approval amount in the app (e.g. 7,500) while the wallet asks for less (2,600). That trains users to ignore mismatches. Fix the text.
- **Spender not shown:** the approve step doesn't show the spender's address. Show it with a Basescan link.
- **Creator text by the buy boxes:** index creators' free-text names and descriptions appear next to them (descriptions folded). Rendering is safe, but they could carry social-engineering text. Hide descriptions on the index page too.
- **Unlimited approvals:** cancelling leaves an unlimited approval in place without saying so.
- **Stopped plans:** "stops your plans for good" isn't exact. Plans stopped by a lowered approval come back if the approval is raised before someone closes them.
- **Plans made elsewhere:** Portfolio doesn't flag plans made outside the app (another executor, 10% cap, a non-stock index). Show a warning.
- **Fee plans and blacklisting:** Circle blacklisting the relay would make fee plans revert. Fee 0 today; if fees come, accrue them instead.

## What was tried and fails (assurance)

**Onchain** (PoCs in `contracts/test/attack/LiveAttack.t.sol`; all 11 pass on a fork):
- **A stranger against live plans 4 and 5:** cancel (`NotOwner`), `closeUnderApproved` (`BadPlan`), `closeEnded` (`BadPlan`), a second buy in the period (`NotDue`), a buy in the executor window (`ExecutorOnly`), and the relay from a non-operator (`NotOperator`).
- **Open-window trigger by a stranger:** exactly the plan amount leaves the victim, every share reaches the victim, and the caller gets nothing.
- **Reentrancy during a buy:** from the index, hook or router, into `buyPlan`, close, cancel, Permit2 or a direct `transferFrom`. All fail, and allowances are cleared afterwards.
- **Fake index** (a plain ERC20, USDC or WETH): rejected by Bankr's `poolsOf`.
- **Donations:** stuck forever, nobody can take them, and buys are unaffected.
- **A 7702 owner re-delegated to hostile code:** its code never runs during a buy.
- **Relay owner compromise:** it can only add operators and choose when buys happen. It can't move user USDC (no allowance), and the two-step ownership handover is safe.

**Server** (PoCs in `docs/security/pocs/server-sec-poc.test.ts.txt`; all 7 pass):
- **Spoofing location headers:** Vercel overwrites them.
- **Cron auth:** a missing or wrong secret, or `Bearer undefined`, gets 401, and the comparison is constant-time.
- **Forged `buyTx`:** only `RecurringBought` events from RecurringBuy itself, in successful receipts, are stored.
- **SQL injection:** every query uses tagged templates.
- **Secret leaks:** API errors are generic, and the RPC proxy scrubs keys and refuses `sendRawTransaction`, `getLogs`, `debug_` and `trace_`.
- **Two runs at once:** the lease is atomic and only its holder releases it, and the contract refuses a second buy in a period.

**App:**
- **Script injection:** CSP `script-src 'self'` (live), no `innerHTML` or `eval`, Bankr data escaped, PostHog in safe mode.
- **Approving the wrong contract:** the app only ever approves RecurringBuy for plans; the trade flow approves Permit2.
- **Two tabs or a retried save:** the contract reverts and the retry reuses the saved plan.
- **Supply chain:** 832 lockfile entries, all with sha512 hashes and none from git or tarballs. None of the compromised versions from the 2025 npm incidents (debug/chalk, Shai-Hulud) are present. Install scripts are blocked by bun.
- **Privacy:** no addresses, hashes or exact amounts reach analytics.

## If every key were compromised

Checked live on 12 Dec:
- **RecurringBuy:** no owner, admin, upgrade or pause, and it holds 0 USDC, 0 tokens and 0 ETH, with no standing approvals.
- **KeeperRelay:** holds nothing. Owner `phlux-admin` `0x9f90…f967`, a plain key account; operator the keeper `0xde6e…9Bb6`.
- **Bankr's hook, lens and index implementation:** none is a proxy, and none has an `owner()`. They read a Bankr registry run by a 2-of-2 Safe.

| Key or access | Where it lives | What an attacker can do | Steal approved USDC? | Worst case | Recovery |
|---|---|---|---|---|---|
| Keeper key `RECURRING_KEEPER_KEY` | Vercel (Prod; staging deployments from the test) | Trigger any due app plan, once per period, at a moment of its choice, with `minShares` 0; close plans that are already under-approved; spend the keeper's ETH | **No.** Tokens always go to the owner; the amount is fixed; the price is within the cap | Sandwich each due buy up to its cap (2% default) once per period; about 0.005 ETH | `setOperator(old,false)` + new key: one transaction, no plan changes |
| Relay owner `phlux-admin` | Ramit's hot keystore | Add itself as an operator (same as the keeper key, permanently); remove our keeper (stops app buys); take ownership | **No.** The relay has no user allowance; `sweep` only moves the relay's own tokens (0) | Same as the keeper key, for good, plus stopping app buys. Owners can still buy themselves, and anyone can in the last 2 hours of each period | None for the relay: deploy a new relay; users cancel and set up again. **Move it to a Safe now** |
| `CRON_SECRET` (shown in a screenshot) | Vercel | Run the keeper whenever it wants | No | Picks the moment for #10 | Rotate; use a separate keeper secret |
| Database `POSTGRES_URL` | Vercel; prod and staging share it | Register any plan (skipping location and stock checks), delete registrations, hold the run lease, fake or erase history, pause or unpause wallets; also all other app data | **No.** The keeper re-checks onchain: relay, clone code, paused status, NAV | Keeper stopped, false history, compliance bypass | Rotate credentials; rebuild registrations from `PlanCreated` events and Portfolio's re-sync |
| RPC `RPC_URL` / `RPC_SECRET` | Vercel | Use up our quota. A compromised *provider* can lie to the keeper and the app | No. Lies can only change the size of the approval to RecurringBuy, or make keeper sends revert | Keeper ETH; a confusing screen | Rotate; cross-check with a second RPC |
| Vercel account, team or token | Vercel | Read every secret above; change `VITE_RECURRING_ADDRESS` or deploy any code | **Yes, for new approvals** made on the site after the change. Existing RecurringBuy approvals: no | Everything users approve or sign on the site | Hardware-key 2FA, a small team, alerts on settings changes, hard-coded addresses (#6) |
| GitHub write access to `main`/`staging` | GitHub | Push code that deploys automatically | **Yes, for new approvals** | Same as Vercel | Branch protection, required reviews, no direct pushes |
| Domain / DNS `inphinity.trade` | Registrar | Serve a clone on our own domain | **Yes, for new approvals** | Same | Registrar lock, 2FA, CAA records |
| An npm dependency (wagmi, viem, ConnectKit…) | Supply chain | Malicious code in the site's bundle | **Yes, for new approvals** | Same | Lockfile, careful upgrades, CSP |
| Bankr LLM / recommend keys | Vercel | Spend the AI budget | No | That key's daily budget (set at bankr.bot) | Rotate |
| Blob store token | Vercel | Rewrite Feed stories and proposals | No | Misleading Feed content | Rotate; content is rendered as text |
| PostHog key, WalletConnect ID, Builder Code | Public by design | Spam analytics | No | Noise | Rotate if abused |
| A user's own wallet key | The user | Everything in that wallet anyway | n/a: the approval adds nothing | n/a | The user revokes approvals |
| Bankr (oracle, guardian, hook), Coinbase (stock issuer), Circle (USDC) | Third parties | Wrong NAV (#8); pause buys; freeze stock tokens; blacklist or pause USDC | Wrong NAV: up to one buy per plan per period | A bad oracle period costs each plan's buy once | Keeper sanity check and circuit breaker; users cancel or revoke |

**All of our keys at once** (keeper, relay owner, cron secret, database, RPC, Vercel, GitHub, DNS):
- **Existing approvals to RecurringBuy are still safe.** The most an attacker can do to them is time each due buy within its cost cap (2% by default), once per period, until users cancel or revoke, plus stop the service and fake history.
- **New visitors are not safe.** Anything approved or signed on a site the attacker controls can be stolen. This is the path to protect hardest: Vercel, GitHub, the domain, and pinned addresses.
- **Recovery:**
  1. Take the site down or post a banner, through DNS or Vercel.
  2. Tell users to check approvals (revoke.cash).
  3. Rotate every secret.
  4. Move the relay to a new owner, or replace it if the owner key is lost.
  5. Re-deploy from a clean commit.

## Suggested fix order

1. "Do now" steps 1–3: rotate the keeper key and the cron secret, correct the runbook, move the relay owner to a Safe.
2. Keeper hardening:
   - fee check at registration (#2), and a database-down dry run (#4);
   - pass `minShares` from the simulation, plus a NAV sanity check (#8, #10);
   - a gas ceiling and a balance alert (#7).
3. App: fix the approval target (#3), pin the addresses and stop the variable override (#6), gate Edit (#9), show the spender, fix the edit text.
4. Registration: require USDC, add a cooldown, lock the total cap (#5); keep a scan cursor (#11).
5. Operations: a separate keeper secret and RPC key, a database role without DDL rights, Vercel and GitHub 2FA with hardware keys, branch protection.
