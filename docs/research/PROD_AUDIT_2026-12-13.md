# Production audit: www.inphinity.trade (13 Dec 2026)

Read-only audit of the production app (`main` at `324b932`: email login with Privy, Log in chooser, Profile, one-click
mode, recurring buys, analytics events #115), asked by Ramit. Times are IST with UTC in brackets. Checks ran
01:00–02:30 IST, 13 Dec (19:30–21:00 UTC, 12 Dec).

**Ground rules kept:** no transaction sent or signed; no key used or requested; no write to production data beyond
malformed-body probes and one probe with a made-up transaction hash; a handful of requests per endpoint. This report
changes no app code: every fix below is a proposal.

## Summary

| # | Severity | Finding |
|---|---|---|
| H-1 | **High** | Email-wallet gas sponsorship is requested from the browser with no contract allowlist or per-user cap: any email user can spend the sponsorship balance on any transaction |
| H-2 | **High (ops)** | The 12 Dec review's "do now" steps look undone: the keeper key flagged as exposed is still the relay's operator, and the relay is owned by a plain hot wallet |
| M-1 | Medium | Send out: one click with no review step for the email wallet, checksum not enforced, and the token-contract guard only covers tokens the wallet holds |
| M-2 | Medium | `/api/rpc` lets anyone without an Origin header use the paid private RPC (per-instance limit only; not in the WAF rule) |
| M-3 | Medium | `/api/campaign-check` is unsigned in production (`GIFTEDSTOCK_TASK_KEY` not set) |
| M-4 | Medium | Open items from the 12 Dec recurring-buys review (findings 3, 5, 7, 8, 9 registration half, 10, 11) are still in the code |
| L-1 | Low | `/api/activity` holds a function for 20 s on any made-up hash |
| L-2 | Low | HSTS has no `includeSubDomains` / `preload` |
| L-3 | Low | `bun audit`: 1 critical, 5 high advisories in runtime dependencies (none reachable as used) |
| L-4 | Low | `/api/recurring?account=…&history=1` and `registered` / `paused` are public per wallet |
| I-x | Info | What was checked and is fine: cron auth, RPC allowlist, headers, bundle, analytics privacy, scripts, keeper health |

Functional and product findings from the browser run are in section 2 and section 3.

FUNCTIONAL_PLACEHOLDER
