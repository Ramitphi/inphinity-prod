# Production audit: www.inphinity.trade (13 Dec 2026)

Read-only audit of production, asked by Ramit. Production runs `main` at `324b932`, which has email login with Privy,
the Log in chooser, Profile, one-click mode, recurring buys and the analytics events from #115. Times are IST with UTC
in brackets. Checks ran 01:00–02:30 IST, 13 Dec (19:30–21:00 UTC, 12 Dec), from a cloud container whose IP is in the
US (Virginia).

**Ground rules kept:**
- No transaction sent or signed, and no key used or requested.
- No write to production data. The only probes were malformed bodies and one made-up transaction hash (L-1).
- A handful of requests per endpoint.
- No app code is changed in this PR: every fix below is a proposal.

## Summary

| # | Severity | Finding |
|---|---|---|
| H-1 | **High** | Email-wallet gas sponsorship is requested from the browser, with no list of allowed contracts and no per-user cap. Any email user can spend the sponsorship balance on any transaction. |
| H-2 | **High (ops)** | The 12 Dec review's "do now" steps look undone. The keeper key that was exposed in staging deployments is still the relay's operator and still sending production buys. The relay is owned by an EOA, not a Safe. |
| M-1 | Medium | Send out on Profile: one click with no review step for the email wallet, the address checksum is not enforced, and the token-contract guard only covers tokens the wallet holds. |
| M-2 | Medium | Send out "Max" can round up above the balance (Send disabled), or round down and leave dust. |
| M-3 | Medium | `/api/rpc` serves the paid private RPC to any script that sends no Origin header. Its only limit is per instance, and it is not in the WAF rule. |
| M-4 | Medium | `/api/campaign-check` is unsigned in production (`GIFTEDSTOCK_TASK_KEY` is not set). |
| M-5 | Medium | Findings from the 12 Dec recurring-buys review are still open in the code: 3, 5, 7, 8, the registration half of 9, 10 and 11. |
| L-1 | Low | `/api/activity` holds a function for 20 s on any made-up hash. |
| L-2 | Low | HSTS has no `includeSubDomains` or `preload` (already an open item in BUILD_LOG). |
| L-3 | Low | `bun audit` reports 1 critical and 5 high advisories in runtime dependencies; none is reachable as the app uses them. |
| L-4 | Low | Unknown paths are soft 404s (200 status, the landing page's head, no noindex). `/index/<address>` has no route-specific head. |
| L-5 | Low | Email login hangs on "Logging in…" with no timeout when Privy can't be reached. |
| L-6 | Low | Portfolio shows "Unrealised $0.00 / Realised $0.00" when every position's history is incomplete. |
| L-7 | Low | Per-wallet recurring data (`registered`, `paused`, history) is public through `/api/recurring`. |
| L-8 | Low | App pages have no `<h1>`. |
| I | Info | Checked and fine: cron and admin auth, the RPC method allowlist, headers on pages and API routes, the browser bundle, analytics privacy, compliance copy, the geo gate, every route on two viewports, the sitemap, the scripts and keeper health. |

---

## 1. Security

### H-1. Gas sponsorship can be spent on anything by any email user (High)

**Evidence**
- `src/lib/email-wallet-privy.tsx:52-56` sends every email-wallet transaction as
  `sendTransaction({ to, data, value, chainId }, { sponsor: true, uiOptions: { showWalletUIs: false } })`.
  - The request comes from the browser, with Privy's "Allow transactions from the client" turned on.
  - There is no server step that checks `to`, the selector or `value`.
- DECISIONS §57 already says that, before email login goes beyond a preview, it needs "a Privy gas-sponsorship policy
  limited to our contracts … with a per-user daily cap, so free gas can't be farmed". Email login is now in production
  without either.
- Captcha is off (`captchaEnabled: false`, line 91), because Turnstile needs a script host the CSP doesn't allow.
  Creating accounts is limited only by email OTP, so disposable inboxes work.
- The simulate-first step in `useTx` doesn't help here, because it runs in the attacker's own browser.

**How it would be abused**
1. Log in with email on inphinity.trade.
2. Call Privy's `sendTransaction` with `sponsor: true`, either from devtools on our page or from a script holding the
   user's Privy access token.
3. Target any contract with any calldata, for example a gas-burning loop near the block gas limit, or deploying
   contracts.
4. Repeat across many disposable emails.

Privy's relayer pays each time and bills our sponsorship balance.

**Impact**
- Our gas-sponsorship balance can be drained, and sponsored trades for real users fail once it's empty.
- No user funds are at risk.
- Base fees are low, so each transaction is cheap, but nothing bounds the number of transactions.

**Fix**
1. **Now, in the Privy dashboard:**
   - If Privy offers a sponsorship policy (allowed contracts, chain, max gas, per-user limits), set it to the list in
     DECISIONS §57 and §59: USDC `approve`/`transfer`; Permit2 `approve`; Universal Router `execute`; IndexFactory
     `createIndex`; the fee splitter's `claim`/`claimMany`; RecurringBuy `createPlan`/`cancelPlan`/`closeUnderApproved`;
     and each index token's `approve`/`redeem`/`transfer`.
   - Require value 0 and chain 8453.
   - Set a per-user daily cap and a low global spend alert.
2. **Server-side, if the dashboard can't express the policy:** turn off "Allow transactions from the client" and add
   `POST /api/sponsor`. For each request it would:
   - verify the user's Privy access token with `@privy-io/server-auth` `verifyAuthToken`;
   - check that the embedded wallet belongs to that user;
   - decode `to` and the first 4 bytes of `data` against the allowlist above, require `value == 0` and chain 8453, and
     for index tokens check that `to` is a current Bankr stock index (the same check as `allowedIndex`);
   - cap each user per day in Postgres (for example 30 sponsored transactions or $0.50 of gas);
   - only then ask Privy to send the transaction sponsored, using the app secret (Privy's wallet RPC API).
3. **Caveat for option 2:** server-initiated sends from a user's embedded wallet need Privy's signer setup (a session
   signer or key quorum the user grants at login). Confirm with Privy's docs which flow applies before building it.
4. **Either way, set up monitoring:** a daily job that reads Privy's sponsorship spend and alerts above a threshold.

### H-2. The 12 Dec "do now" key rotation looks undone (High, ops)

**Evidence** (Base mainnet reads, 12 Dec, about 19:35 UTC)
- `KeeperRelay 0xf2EC…C4E4`: `isOperator(0xde6e8C99A59d3D1eb031F780E88e38f843939Bb6)` returns `true`.
  `owner()` returns `0x9f90F409384F5c6b49537D4A6d5bD277b1C0f967`, which has no code (an EOA, not a Safe).
- Production's last keeper buy, [`0x9638…d1de`](https://basescan.org/tx/0x9638d3535cfd3136c77a392eba30de0648471914ac650d863611dd02dcc7d1de)
  (block 69,558,296), was sent **from `0xde6e…9Bb6`**, the keeper the review asked to replace.
- `src/lib/recurring.ts:110` still names `0xde6e…9Bb6`.
- `docs/security/2026-12-12-recurring-buys-review.md` "Do now" asks for:
  1. a new keeper wallet, `setOperator(new, true)`, then `setOperator(old, false)`;
  2. rotating `CRON_SECRET` and deleting or protecting the old staging deployments;
  3. moving relay ownership to a Safe or hardware wallet.

**What I could not check:** whether `CRON_SECRET` was rotated and the old staging deployments deleted or protected.
Vercel preview URLs are not reachable from this session.

**Impact (per the review)**
- Anyone holding the leaked `CRON_SECRET` can call an old staging deployment that still holds the keeper key, and
  trigger due buys.
- This is bounded by each plan's amount and cost cap, but it is live.
- The relay owner key, kept as a hot keystore, is the key that adds keepers.

**Fix:** carry out the three steps above, in that order. Then update `RECURRING_KEEPER` in `src/lib/recurring.ts` and
the BUILD_LOG.

### M-1. Send out: no review step, checksum not enforced, partial token guard (Medium)

**Evidence** (Playwright on /profile, mock wallet; `src/pages/Profile.tsx`)
- **Line 141:** `isAddress(dest, { strict: false })`.
  - `0x00A000000000000000000000000000000000dEaD` (mixed case, wrong EIP-55 checksum) was accepted, and "Send 1 USDC"
    was enabled.
  - A typo in a copied checksummed address, which the checksum exists to catch, goes through.
- **Lines 130-133 and 146:** the "token contract" guard checks only USDC and the indexes the wallet holds.
  - The AAPL B20 stock token `0xb200…c2e324d24d7eecd1fb` was accepted with no warning.
  - So would be any index the wallet doesn't hold, Permit2, the Universal Router, RecurringBuy and the relay.
- **One-click mode (DECISIONS §60):** for the email wallet, the Send click is the only confirmation, and Privy shows no
  window. A wrong address pasted from a hijacked clipboard is sent at once.
- **Calldata check passed.** The captured `eth_sendTransaction` for 0.01 USDC to `0x…dEaD` had:
  - `to` = USDC `0x8335…2913`, no `value`;
  - `data` = `transfer(0x000000000000000000000000000000000000dEaD, 10000)`, followed by the ERC-8021 Builder Code
    suffix (`bc_c8vbycik`), which USDC ignores.

**Impact:** users can lose funds to a typo, a bad paste or a contract address. The address check is the only
safeguard.

**Fix:**
- If the input is mixed case, require a valid checksum: `isAddress(dest)` with strict mode on (the default). Accept
  all-lowercase input.
- Extend the guard to every known contract:
  - all Bankr indexes from `useIndexList()`, not only held positions;
  - Permit2, the Universal Router, the IndexFactory, the fee splitter, RecurringBuy and the relay;
  - and any address that has code and is not a 7702 delegation (`eth_getCode` beginning `0xef0100`). For those, warn
    and ask the user to confirm.
- Add a review step for Send out even in one-click mode: "Send X USDC to 0xABCD…1234 on Base. This can't be undone."
  with the full address and the first and last 4 characters highlighted. Sending funds out is the one action that
  should never be one click.

### M-2. Send out "Max" rounds (Medium)

**Evidence:** the Max button (`Profile.tsx:176`) fills `units(balance, decimals)`, and `units()`
(`src/lib/format.ts:22-26`) rounds to 4 decimals under 100 and to 2 decimals above.
- MAG7 balance 45.017472578713600933: Max filled `45.0175`, which showed "More than this wallet holds." and disabled
  Send.
- When it rounds down (SPACE 352.18…, USDC), Max leaves dust behind.
- Related display issues:
  - the input truncates "1.1234567" to 1.123456, but the button reads "Send 1.1235 USDC";
  - "0.0000001" becomes 0 and Send is disabled with no message.

**Fix:**
- Max should set the exact balance: `formatUnits(balance, decimals)`, and keep the bigint, so the transfer sends the
  whole balance.
- The button label should show the amount actually being sent, at full precision or truncated, never rounded up.
- Show "Amount too small" for amounts that round to 0.

### M-3. `/api/rpc` is an open proxy to the private RPC for scripts (Medium)

**Evidence**

```
POST /api/rpc  {"jsonrpc":"2.0","id":1,"method":"eth_chainId"}         (no Origin)   → 200 {"result":"0x2105"}
POST /api/rpc  same, Origin: https://evil.example                                     → 403 "Origin not allowed"
```

- `src/lib/rpc-proxy.ts:66-75`: a request with no Origin and no Referer is allowed by design.
- The limit is 600 calls per IP per minute, per function instance (`CALLS_PER_IP_PER_MIN`).
- `eth_call` (with state overrides) and `eth_estimateGas` are forwarded. They are the heaviest calls on a paid plan.
- BUILD_LOG (28 Nov) lists the WAF rule as covering `/api/feed`, `/api/pnl`, `/api/stats`, `/api/nav-change` and
  `/api/nav-history`. `/api/rpc` is not in it.

**Impact:** anyone can use our Infura quota as a free Base RPC. Quota runs out, and the app's reads then fail for
everyone.

**Fix:**
- Add `/api/rpc` to the Vercel WAF rate-limit rule, for example 300 requests per minute per IP. Batches count once
  there, so keep the in-code call limit too.
- Optionally refuse requests with neither Origin nor Referer. This is spoofable, but it stops casual use.
- Set an Infura daily cap and alert.

### M-4. `/api/campaign-check` is unsigned in production (Medium)

**Evidence**

```
POST /api/campaign-check  {}  (no x-giftedstock-signature)  → 400 {"message":"Send the wallet as accounts.wallet."}
```

With `GIFTEDSTOCK_TASK_KEY` set, an unsigned call answers 401 before the body is read (`api/campaign-check.ts:31`). The
400 shows the key is not set in production.

**Impact:**
- Anyone can query any wallet's qualifying buys. The data is public onchain, so this matters little.
- Each miss runs `catchUp`: up to 6 s of indexer sync with RPC and database work. The route allows 300 calls per
  minute per IP per instance, so this is a cheap way to make the server work.

**Fix:**
- Set `GIFTEDSTOCK_TASK_KEY` in Production, using the key saved in the Gifted Stock task, and redeploy.
- If the campaign is over, remove the route or have it answer 410.

### M-5. Recurring buys: 12 Dec review findings still open (Medium)

From `docs/security/2026-12-12-recurring-buys-review.md`, checked against `main`:

| Finding | State on `main` | Evidence |
|---|---|---|
| 3. The approval for a new plan can fall below what other plans need | open | `src/components/Recurring.tsx:277`: `target = n.committed - n.endedLeft + budget` |
| 5. Registration spam (cheap permanent entries; total cap not serialised) | open | `MAX_TOTAL = 20_000`; the cap is checked outside a transaction |
| 7. Keeper ETH can be drained by many tiny real plans | open (bounded) | keeper balance 0.00534 ETH, about 130 buys at today's fees |
| 8. Trust in Bankr's NAV for the price floor | open (by design) | — |
| 9. Location check is on the registrant, not the plan's owner | registration half open | `registerPlan` checks the caller's IP country only |
| 10. Keeper sends `minShares = 0` | open | `buyPlan(id, 0)` |
| 11. Plan scan coverage at 20,000 registrations | open | — |

No new way to make the keeper spend gas or buy at a bad price was found beyond these:
- Registration requires an open plan that names the relay, has the app's keeper fee, is on a Bankr clone index that is
  stock-only, and whose owner holds the first buy.
- The keeper simulates every buy before sending it.
- Cron routes refuse unauthenticated calls.

Probes:

```
POST /api/recurring "x"                     → 400 "Send JSON."
POST /api/recurring {"plan":"abc"}          → 403 "Recurring buys are not available in the US."   (geo check runs first)
POST /api/recurring {"buyTx":"0x12"}        → 400 "Send { buyTx: 0x… }."
```

**Fix:** follow the review's "Suggested fix order". Finding 3 (approve `max(committed, committed − endedLeft + budget)`,
or close ended plans first) is a small change with a unit test.

### L-1. `/api/activity` waits 20 s on any made-up hash (Low)

**Evidence**

```
POST /api/activity {"kind":"redeem","hash":"0x1111…1111"} → 404 {"error":"transaction not found"} after 20.26 s
```

`api/activity.ts:70` calls `waitForTransactionReceipt({ timeout: 20_000 })` for any well-formed hash. The limit is 30
per minute per IP per instance, so a few clients can keep many functions busy for 20 s each.

**Fix:**
- Look the hash up once, without waiting (`getTransactionReceipt`), and retry after 3 s as `/api/recurring` does for
  `buyTx`.
- Add `/api/activity`, `/api/recurring` and `/api/campaign-check` to the WAF rule.

### L-2. HSTS (Low)

`strict-transport-security: max-age=63072000` has no `includeSubDomains` and no `preload`. This is already open in
BUILD_LOG ("Ramit decides HSTS includeSubDomains").

**Fix:** add `includeSubDomains` once every subdomain (`base.`, `analytics.`) is HTTPS-only, which it is today. Then
consider `preload`.

### L-3. Dependencies (Low)

`bun audit --prod` reports:

| Package | Path | Advisory | Reachable? |
|---|---|---|---|
| cross-spawn 7.0.6 | `@vercel/functions`, `@vercel/blob` → `@vercel/oidc` → `@vercel/cli-exec` → execa | **critical** GHSA-ghv9-86vm-4v8m; high GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f | No: Windows-only, and the CLI exec path isn't used at runtime |
| ws 8.21/8.22, 7.5.13 | viem → isows; WalletConnect; `@vercel/functions`; Privy → Solana | high GHSA-37g9-w4hg-h9qr (pong DoS) | No: browsers use native WebSocket; the server opens no WebSocket to untrusted peers |
| zod 3.x, 4.1.11 | viem → abitype; `@vercel/oidc`; cdp-sdk | high GHSA-mrhx-c7xc-m3w5 | No: no attacker-sized input is validated with these |
| uuid 8/9 | MetaMask SDK, Coinbase wallet SDK | moderate | No |

**Fix:** run `bun audit fix` in a dedicated PR, then `bun run build` and the usual checks.

### L-7. Per-wallet recurring data is public (Low)

```
GET /api/recurring?account=0x02f9…7a22            → {"paused":null,"registered":["plan:7","plan:9"]}
GET /api/recurring?account=0x02f9…7a22&history=1  → buys with tx hashes, amounts and indexes
```

The buys are onchain anyway. `paused` and the failed attempts are not, but they reveal little.

**Fix:** none needed. Optionally drop `attempts` from the public answer.

### Checked and fine (security)

- **Cron and admin auth:** with no `Authorization` header, and with `Bearer x`, all four routes answer 401
  `{"error":"unauthorized"}` on www:
  - `GET /api/cron/ingest`
  - `GET /api/cron/recurring`
  - `GET /api/sync`
  - `GET /api/metrics`

  Staging's `/api/cron/recurring` also answers 401. The comparison is constant-time (`src/lib/cron-auth.ts`).
- **`/api/rpc`:**
  - `eth_sendRawTransaction`, `eth_getLogs` and `debug_traceTransaction` each get `-32601 Method not allowed by this
    proxy`.
  - A batch of 51 gets 413 "Batch too large (max 50)". A GET gets 405. A bad body gets 400 "Parse error".
  - A malformed `eth_call` returns `Invalid params` with no upstream URL or host. Upstream text is scrubbed
    (`scrub()`).
- **Other routes:** bad input gets 400 with a plain message on `/api/pnl`, `/api/nav-history`, `/api/nav-change`,
  `/api/index-detail`, `/api/recommend` and `/api/recurring`.
  - `/api/market` with a `<script>` slug answers 404 "Not found" and reflects nothing.
  - No stack traces or upstream text in any error seen.
- **`/ingest`:** `vercel.json` forwards only to `us-assets.i.posthog.com/static/*`, `us.i.posthog.com/e`, `/i/v0/e` and
  `/batch`. Other paths (for example `/ingest/decide`) answer 404.
- **Headers:** on `/`, `/indexes`, `/profile`, `/api/feed`, `/api/rpc` and `/ingest/*`:
  - CSP with `script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'` and `base-uri 'none'`, including
    `auth.privy.io` and `base-mainnet.rpc.privy.systems`;
  - HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a
    `Permissions-Policy` that turns off camera, microphone, geolocation and payment.
  - **No `Cross-Origin-Opener-Policy`**, so Coinbase Smart Wallet keeps working.
  - Pages carry Vercel's default `access-control-allow-origin: *` on static HTML. This is harmless: the pages carry no
    credentials or secrets.
- **Browser bundle:** I downloaded `app-CD4cSSfp.js` and all 225 chunks (7.5 MB).
  - No API keys, Postgres URLs, `CRON_SECRET`, keeper key, Bankr LLM key, RPC URL with a key, AWS keys or PEM blocks.
  - Infura and Alchemy URLs appear only as library templates without keys.
  - Public ids present, as expected: the PostHog key `phc_…`, the Privy app id `cmxk…`, the Builder Code `bc_c8vbycik`
    and the WalletConnect project id.
  - Source maps: `/assets/app-CD4cSSfp.js.map` answers 403.
- **Analytics:** `track` is the only sender (`src/lib/analytics.ts`).
  - Properties matching `/0x[0-9a-fA-F]{40,}/` are dropped.
  - `failureReason()` returns one of 6 fixed words.
  - Amounts go through `usdBucket`.
  - The email is never passed to `track`; it is shown on Profile only.
  - PostHog runs with `cookieless_mode: 'always'`, `autocapture: false`, session recording off and no `identify`, and
    URL properties lose their query string (`cleanUrl`).
- **Middleware:** it sets the geo cookie (Vercel's country header) and the language cookie, and serves crawler
  previews. It doesn't redirect by country. The cookie can be edited, which is known and by design: the server checks
  the IP for recurring registration, and the app also asks visitors to attest where they are.

---

## 2. Functional (production)

Playwright with Chromium, desktop 1280×900 and phone 390×844. Screenshots were kept in the session's scratch folder,
not committed.

### Routes: 21 routes × 2 viewports = 42 loads

Routes: `/`, `/indexes`, `/index/0x4a2f…591f` (MAG7), `/create`, `/portfolio`, `/profile`, `/feed`, `/stocks`,
`/disclosures`, `/learn`, `/learn/what-is-a-stock-index-token`, `/tokenized-stocks`, `/stock-indexes`, `/es`,
`/es/aprende/que-es-un-token-de-indice-bursatil`, `/pt-br`, `/pt-br/aprenda/o-que-e-um-token-de-indice-de-acoes`, `/id`,
`/id/belajar/apa-itu-token-indeks-saham`, `/es/acciones-tokenizadas` and `/does-not-exist`.

- **Status:** every route answered 200.
- **Errors:** 0 `pageerror`, 0 app console errors, 0 CSP violations.
- **Failed requests:** only to hosts this sandbox blocks (`auth.privy.io`, `explorer-api.walletconnect.com`, and
  `ethereum.reth.rs` once a wallet is connected).
- **Phone overflow:** none on any route (`scrollWidth` 390).
- **Titles and descriptions:**
  - Every title is under 60 characters (longest: `/es` at 57).
  - Every description is 70–160 characters. `/es` is exactly at 160.
- **Robots:** `/portfolio` and `/profile` are `noindex, follow` with their own canonical.
- **Non-US notice:** on every page, in the page's language.
- **"Best on desktop" notice:**
  - It shows on phone on app routes only, and never on `/`, Learn, the language pages or the market pages.
  - After "Continue anyway" it stays dismissed (localStorage `inphinity.mobile-notice.v1`).
- **Other files:**
  - `/api/feed` is JSON with `"tagger"` on www and on `base.`.
  - `/robots.txt`, `/sitemap.xml` (an index of `sitemap-pages.xml` and `sitemap-markets.xml`) and `/llms.txt` answer
    200.
  - All **120 sitemap URLs answer 200**.
- **Hosts:** `inphinity.trade` answers 308 to `https://www.inphinity.trade/`, keeping the path and query. `/`,
  `/indexes`, `/stock-indexes`, `/feed` and `/api/feed` answer 200 on www and on base.

### Connected wallet (mock EIP-1193 provider, address `0x4985…2b2b`, read-only; sends captured, never broadcast)

- **Login:** "Log in" opens the chooser with Email and Wallet. "Wallet", then "Browser Wallet", connects, and the header
  shows Profile plus the address and USDC balance.
- **Geo gate (container in US-VA, cookie `inphinity_geo=US-VA`):**
  - **MAG7 Buy:** "Not available where you are. You appear to be in the US…", with no Buy button. A quote still renders
    ($25 gives 13.0577 MAG7 at −0.52%).
  - **Recurring:** blocked the same way.
  - **Create, step 3:** blocked, and "Create … onchain" is disabled.
  - **Sell stays open:** 1 MAG7 quotes about 1.894 USDC, −0.57% against NAV, with a 1.875 minimum. The button is
    enabled.
  - **Redeem stays open:** 1 MAG7 gives the 7 underlying stocks. The button is enabled.
- **Portfolio:** 7 holdings, $667.37, no errors.
  - Bankr's `/indexes/fees` 404s in the console, which the code expects (`src/lib/bankr.ts:267`).
- **Profile:**
  - The QR renders, and Copy puts the exact checksummed address on the clipboard.
  - Send out validation and the captured calldata are covered in M-1 and M-2.
  - Rejected as expected:
    - garbage text, `0x1234`, non-hex characters and ENS names ("Not a valid address.");
    - the zero address ("That address burns the funds.");
    - the wallet's own address in any case ("That is this wallet.");
    - USDC and a held index, in either case ("That is a token contract…");
    - `-` and `abc` as amounts, and 0;
    - more than the balance ("More than this wallet holds.").

### L-4. Soft 404s and `/index/*` heads (Low)

- `/does-not-exist` answers 200 with the app shell ("Page not found").
  - The served head is the landing page's: title, `og:url https://inphinity.trade/`, no canonical, no noindex.
  - Cause: the `vercel.json` catch-all to `/app.html`.
- `/index/<address>` has no entry in `src/lib/app-pages.ts`.
  - The served HTML carries the landing page's title and description, `og:url /`, and no canonical.
  - The title only becomes "MAG7 · Inphinity" after hydration.
  - Link-preview crawlers do get the index card through middleware (`src/lib/og.ts`), but search engines see the
    generic head.

**Fix:**
- Add `noindex` to the app shell's head by default, and have `app-pages.ts` mark known routes indexable.
- Or have middleware answer 404 for paths that match no app route.
- Give `/index/:address` a canonical (`https://inphinity.trade/index/<address>`) and an index-specific title and
  description, the way middleware already builds them for crawlers.

### L-5. Email login hangs when Privy is unreachable (Low)

"Email" stayed on "Logging in…" (disabled) for over 30 s with no message, because `auth.privy.io` is blocked here.
`waitFor(() => bridge.login, 20_000, …)` only covers Privy *loading*, not the login window failing to open.

**Fix:**
- After about 15 s with no Privy window, show "Email login didn't open. Check your connection, or use a wallet." and
  reset the button.
- Track this as `email_login_failed { reason: 'network' }`.

### L-6. Portfolio shows $0.00 P&L when history is incomplete (Low)

"Unrealised $0.00 / Realised $0.00" sits next to cards that all say "P&L history incomplete, Cost —". This reads as a
real zero.

**Fix:** show "—" with "history incomplete" in the totals when no position is complete.

### L-8. No `<h1>` on app pages (Low)

`/indexes`, `/index/…`, `/create`, `/portfolio`, `/profile`, `/feed`, `/stocks` and `/disclosures` have no `<h1>`. The
static and market pages do.

**Fix:** make each page's main heading an `<h1>`. This helps accessibility and search.

### Scripts and keeper health

- **`bun scripts/bankr-smoke.ts`:** pass.
  - COMPUTE NAV is $1.2688. A 100 USDC buy gets 78.415 shares (cost 0.51%); the round trip is −1.06%.
  - A 0.000001 buy reverts with `BuyTooSmall`.
  - Minimum buys for all 17 indexes are $1.01–$3.28.
- **`bun scripts/bankr-simulate.ts`:** buy, the slippage guard, sell and redeem all succeed in simulation.
- **`bun scripts/recurring-email-simulate.ts`:** passes for a fresh email wallet and for an EIP-7702 one ("All checks
  passed. Nothing was sent.").
- **`bun scripts/pnl-wallet.ts 0x02f9…7a22`:**
  - Every position matches `balanceOf`, except COMPUTE: "history incomplete (ledger 31.8902277 vs onchain
    31.3902277)".
  - This is the known 0.5 COMPUTE transfer case, fixed in PR #112 and not yet in production. Not re-diagnosed.
- **Keeper:**
  - RecurringBuy `0xBbdE…fb1b` `planCount()` is 9.
  - Keeper `0xde6e…9Bb6` holds **0.005337 ETH** (nonce 18). That is above the 0.002 ETH warning line, enough for about
    130 buys.
  - Last keeper buy: plan 9, [`0x9638…d1de`](https://basescan.org/tx/0x9638d3535cfd3136c77a392eba30de0648471914ac650d863611dd02dcc7d1de),
    12 Dec 19:00 UTC, $5 into 3.92 COMPUTE (from `/api/recurring?…&history=1` and the chain).

---

## 3. Product

- **Email-wallet funding and withdrawal:**
  - Profile shows the address, a QR, Copy, Coinbase Onramp (or its guide), exchange and bridge guidance, and the
    warning to send only "USDC on Base".
  - Withdrawal is covered in M-1 and M-2.
  - Gap: no in-app way to tell that a deposit arrived. Balances refresh every 30 s, and there is no toast for an
    incoming transfer.
- **Error messages:**
  - The geo, Send out, RPC and API messages seen were plain and actionable.
  - The exception is L-5: email login never reports a failure.
- **Empty states:** not exercised. The mock wallet holds every index, and there was no empty wallet to test with.
- **Mobile:** no overflow, and the notice behaves as designed.
  - The Buy box still shows a live quote to geo-blocked visitors even though they can't buy. This is not wrong, but it
    could be shown as "price preview".
- **Compliance wording:**
  - Every match for endorse, voting, shareholder or rights is a negation, for example "Not affiliated with or endorsed
    by Coinbase, Base, Bankr…" and "no ownership, voting, dividend or other shareholder rights".
  - The non-US notice is on every page in four languages.
  - Descriptions say "index tokens of Coinbase tokenized stocks", which names the issuer factually.
  - Nothing implied endorsement or rights.
- **Broken links:** none in the sitemap (120 out of 120 answered 200). External links were not crawled.

## Not checked, and why

- **Email login (Privy) end to end, Export wallet and a sponsored send:** `auth.privy.io` is blocked in this sandbox.
- **WalletConnect wallet list and QR:** `explorer-api.walletconnect.com` is blocked.
- **ENS names in the header:** `ethereum.reth.rs` is blocked.
- **The eligible (non-US) Buy, Create and Recurring submits and their calldata:** the container is in the US, and I did
  not fake the geo cookie.
- **Create past step 3:** Bankr's `quote-create` refuses a contract address, and the mock address is one.
- **Whether `CRON_SECRET` was rotated and old staging deployments were removed (H-2), and Privy's dashboard policy
  (H-1):** these need Vercel and Privy dashboard access.
- **`eth_getLogs`-based checks:** our `/api/rpc` refuses `eth_getLogs` by design, and the public RPC rate-limits it.

## Proposed fix order

1. **H-1:** a Privy sponsorship policy plus a per-user cap (the dashboard today; `/api/sponsor` if needed).
2. **H-2:** rotate the keeper key, `CRON_SECRET` and the staging deployments; move the relay owner to a Safe.
3. **M-1 and M-2:** Send out gets a review step, strict checksums, a full contract guard and an exact Max.
4. **M-3, M-4 and L-1:** add `/api/rpc`, `/api/activity`, `/api/recurring` and `/api/campaign-check` to the WAF rule;
   set `GIFTEDSTOCK_TASK_KEY`; stop the 20 s wait.
5. **M-5:** the review's recurring-buy fixes, finding 3 first.
6. **Low items:** HSTS, `bun audit fix`, 404 and index heads, the email-login timeout, the P&L totals and `<h1>`.
