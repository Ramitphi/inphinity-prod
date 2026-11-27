# Security review of `staging` before the production release (26 Nov 2026)

Scope: everything live on https://base.inphinity.trade (branch `staging` at `7a01225`, which includes P&L PR #6). Read-only
checks only: GET/HEAD against staging and production, a few JSON-RPC calls to `/api/rpc` (`eth_chainId`, a refused
`eth_sendRawTransaction`, a malformed `eth_call`). No load testing, no transactions, nothing tried against the location gate beyond reading the code.
Fixes are in the branch `claude/staging-security-review` (draft PR to `staging`).

## Findings

| ID | Severity | Where | What's wrong | Failure scenario | Fix | Who |
|---|---|---|---|---|---|---|
| R-1 | Medium | `api/pnl.ts`, `api/stats.ts` | Public, unauthenticated, and not covered by the Vercel WAF rule (that rule covers the Feed and RPC only). Every wallet and every query-string variant is a separate CDN cache entry, so each miss runs a function and a Postgres query; `/api/stats` runs full-table `count(distinct)` aggregates over `idx_moves`. | A script loops `/api/stats?x=<n>` or `/api/pnl?wallet=<random>`: function invocations, Neon compute hours (the database never idles) and a slower P&L for real users. Sync-on-read is already capped at about one per minute globally (lease plus `synced_at`), so RPC cost stays bounded. | **Code (done):** per-IP limit of 60/min per instance on both routes; `/api/stats` keeps its answer 30 s per instance, so cache-busting variants reuse it; 503s are `no-store`. **Ramit:** add `/api/pnl` and `/api/stats` to the WAF rate-limit rule (e.g. 60/min per IP). | Code + Ramit |
| R-2 | Low | `src/lib/create-check.ts` | `quotedShares` was optional: with no quote, the minimum-shares check only required a minimum above 0, so a minimum of 1 wei passed. | `create()` runs while `quote.data` is undefined (e.g. a refetch error clears it after the button was enabled). Then a buggy or compromised build-create can set `creatorBuyMinShares = 1`, and the first buy can fill at any price. | **Done:** no quote (or a zero quote) means refuse. Test added. | Code |
| R-3 | Low | `src/pages/Create.tsx` `create()` | Create relied on the button's `disabled` state for the eligibility gate. Buy's `submit()` also checks `gate.ok`; Create's handler did not. | A re-render race or a future change that enables the button leaves Create callable without the location and attestation gate. | **Done:** `create()` returns early unless `elig.buy.ok`. | Code |
| R-4 | Low | `src/components/Trade.tsx` | The cost check against NAV (fee + 1.5 %) ran only on the quote shown on screen (refreshed every 15 s). The fresh quote taken right before the wallet opens set the minimum but was not checked against NAV again. | Prices move between the last poll and the click: the user signs a trade that costs more than the app's own limit (the 1 % minimum still holds). | **Done:** the fresh quote is checked with the same rule, and the step fails with "The price moved…" before the wallet opens. Logic moved to `src/lib/tradecost.ts`, with tests. | Code |
| R-5 | Low | `vercel.json` / production | **Production (`www.inphinity.trade`) currently has no CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy` or `Permissions-Policy`** (live `curl`: only HSTS; the deployment's `last-modified` is 24 Nov). Staging has all of them. | Today production can be framed (clickjacking of the trade buttons), and it has no script-src restriction. | Promote staging. Afterwards, check `curl -sI https://www.inphinity.trade/` for `content-security-policy` and `x-frame-options: DENY`. | Ramit (release) |
| R-6 | Low | HSTS (Vercel default) | `strict-transport-security: max-age=63072000` without `includeSubDomains`/`preload`. | First visits to a new subdomain over HTTP aren't covered; there's no preload. Low risk because Vercel redirects HTTP to HTTPS. | Decide whether every `*.inphinity.trade` host is HTTPS-only. If so, add `includeSubDomains` (and `preload` later) in `vercel.json`. Not changed here, because it affects every subdomain. | Ramit |
| R-7 | Low | `server/sync.ts` `maybeSync`, `server/db.ts` (`max: 1`) | A read request that wins the lease runs a sync (up to 7 s and 60 transactions) before it answers. The pair lookups before the deadline check have no time limit. With one connection per instance and Fluid concurrency, other requests on that instance queue behind the sync. | Once a minute, one P&L or stats request takes several seconds. While Bankr's feed is slow, that request can take longer. Not a security hole. | Partly addressed by PR #37 (merged into this branch): a read now syncs inline for at most about 6 s and continues in the background with `waitUntil`, and pair lookups run in parallel. Remaining follow-up: answer before any inline sync, and put the pair lookups under the deadline. | Code (follow-up) |
| R-8 | Low | dependencies | `postgres` was `^4.1.1`, while viem and @vercel/blob are pinned exactly. The package itself checks out: porsager/postgres, published by `porsager` on 11 Nov 2026, no dependencies, no install scripts. `bun audit` reports 5 transitive advisories: zod <4.6.6 (memory DoS, via viem/ox/abitype, @vercel/blob CLI config, @coinbase/cdp-sdk), decode-uri-component (DoS, WalletConnect), uuid (MetaMask SDK), elliptic (vite node polyfills). All are in client or wallet libraries, or only reachable with attacker-sized input, which is not the case here. | Low: a DoS against the user's own browser at most. | **Done:** pinned `postgres` to `4.1.1`. Follow-up: `bun audit fix` in its own change, then retest wallets. | Code (follow-up) |
| R-9 | Info | `server/sync.ts` | The Bankr pair id was put into the feed URL without encoding. | A malformed pair id from Bankr's feed changes the query. Info only: the data comes from Bankr and only read requests are made. | **Done:** `encodeURIComponent`. | Code |
| R-10 | Info | `src/lib/create-check.ts` | The quote's `sharesOut` and the build's `creatorBuyMinShares` both come from Bankr's API, so the minimum-shares bound is only as trustworthy as Bankr's quote. | A compromised Bankr API returns a matching low quote and a low minimum. Targets, spenders, amounts and recipients are still pinned, so only the creator's first-buy price is exposed. | Follow-up option: an independent floor (first buy ÷ onchain NAV of the basket) as a second bound. | Code (option) |
| R-11 | Info | `src/lib/tx.tsx` `writeBatch` | EIP-5792 batches are not simulated by the app (the wallet simulates them). The calls are the same app-built calls as the sequential path. | None found. | — | — |
| R-12 | Info | `/api/pnl` | Any wallet's P&L is public. | Same data as onchain, so nothing new is exposed. | Optional sentence in Disclosures. | Ramit |

## Checked and fine

- **Cron routes:** `/api/sync`, `/api/cron/ingest` and `/api/metrics` answer 401 without `Bearer $CRON_SECRET` (live, both hosts),
  with a constant-time compare, and are refused when no secret is set.
- **SQL:** every query is a `postgres` tagged template or `sql(rows)` helper; the only `sql.unsafe` is the static
  migration. `wallet` is regex-checked (`^0x[0-9a-fA-F]{40}$`) and parameterised. No injection found.
- **Errors:** P&L/stats/sync return generic errors; details go to logs only. `/api/rpc` scrubs URL, host, key and
  Basic secret; `/api/recommend` scrubs the key. `/api/cron/ingest` returns a scrubbed message to the authorised caller only.
- **CORS:** no `access-control-allow-origin` on the API routes; `/api/rpc` refuses foreign `Origin` (live: 403 "Origin not
  allowed"), refuses `eth_sendRawTransaction` (live), caps the body (64 KB) and batch (50) and rate-limits per IP.
- **Headers on staging** (live): enforced CSP (`script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`,
  `base-uri 'none'`, `form-action 'none'`), `X-Frame-Options: DENY`, `nosniff`, Referrer- and Permissions-Policy, HSTS.
  The new routes didn't weaken them.
- **Transactions:** every transaction the user signs is built by the app or decoded and pinned by `checkBuildCreate`. Buy and Sell
  go through the Universal Router with a pool key read from Bankr's hook onchain, a minimum 1 % below a fresh quote, a 10-minute
  deadline, output to the sender, an exact-amount ERC-20 approval to Permit2 and a 30-minute Permit2 allowance. Redeem
  goes to the vault with a 0.5 % per-token minimum from a fresh `previewRedeem`. The chain is switched to Base and pinned on every
  call, sequential calls are simulated (`simulateContract`/`eth_call`), and the one-click lock holds through every step (M-2).
- **Compliance:** the middleware sets `inphinity_geo` from Vercel IP geolocation (live: `US-OH` from this session's
  egress). Buy and Create need an allowed location plus the attestation, and the attestation is also required when the location is unknown. Sell and
  Redeem stay open (Playwright on a local build with live Base data: Buy shows the attestation, Sell and Redeem show Connect).
  The cookie can be deleted or spoofed in the browser. That is by design: the attestation is the second layer (DECISIONS §8, §20).
- **Secrets:** `dist/` has no `postgres://`, `DATABASE_URL`, `POSTGRES_URL`, `RPC_URL`, `RPC_SECRET`, `CRON_SECRET`,
  `BANKR_*`, `bk_…`, Infura or Alchemy keys. The only `*_RPC_URL` match is WalletConnect's public constant. The only `VITE_`
  variables are the Builder Code, the WalletConnect project id and the Onramp app id, all public. `.env.example` has placeholders only.

## Earlier review findings, status on `staging`

| ID | Status | Evidence |
|---|---|---|
| H-1 build-create signed unchecked | Fixed | `checkBuildCreate` in `Create.tsx`; 30+ tests; hardened further here (R-2) |
| M-1 no security headers | Fixed on staging; **still open on production until promotion** (R-5) | live `curl -sI` |
| M-2 one click, many prompts | Fixed | `src/lib/txlock.ts`, `txlock.test.ts`, `useFlow` in Trade, Create and Redeem |
| M-3 any address got the TradeBox | Fixed | `isStockOnly` in `src/pages/Indices.tsx` |
| M-4 Redeem depended on Bankr's API | Fixed | `src/components/RedeemOnchain.tsx` (chain reads only) |
| M-5 exits gated by location | Fixed | `gateFor` in Trade; Playwright check above |
| S-0 … S-10 | **Not found** | No `S-n` IDs in `docs/`, commit messages or PR bodies; Ramit to point to their source |
