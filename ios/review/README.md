# Submitting the trading build to Apple: honest, and worded to be approved

Everything to paste into App Store Connect for **external TestFlight** (Beta App Review), plus the demo video script and
replies to the questions reviewers usually ask. The rule throughout: describe exactly what the build does, in the terms
App Review uses, and put the compliance features where a reviewer will see them. Nothing is hidden or switched on later.
DECISIONS §51 has the reasoning.

## Before you submit (checklist)

- [ ] **Build settings**
  - `INPHINITY_IN_APP_CREATE` is `"NO"` in `project.yml`. That's the default: Create hands off to inphinity.trade,
    and buy, sell, redeem and claim stay in the app.
  - Bump `CURRENT_PROJECT_VERSION` for every upload.
- [ ] **Website live with `/privacy` and `/support`.** Both serve the "Privacy and support" page, added in this
      change. Promote the deployment, then check both URLs open.
- [ ] **The mailbox `support@inphinity.trade` exists and you read it.** Apple and testers will write to it.
- [ ] **Availability:** in App Store Connect → Pricing and Availability, **untick the United States and its
      territories, the United Kingdom, and Cuba, Iran, North Korea and Syria**. Untick Russia too, for Crimea, Donetsk
      and Luhansk, if you want to match the app's region block exactly. TestFlight follows these settings.
- [ ] **Demo video recorded** (script below) and uploaded somewhere Apple can open without signing in, such as an
      unlisted YouTube link.
- [ ] **Real buy, sell and redeem done once on your iPhone** from an eligible location, with a small amount.
- [ ] **App Privacy answers** in App Store Connect match `PrivacyInfo.xcprivacy` and the privacy page. Recommended:
      no data used for tracking. For "data collected", see the note at the end.

## TestFlight → Test Information

**Beta App Description** (the external testers see this too)

> Inphinity shows indexes of tokenized stocks on Base and lets eligible users trade them from their own wallet.
> Browse each index's basket, price chart and fees, read a news feed that links stories to the indexes that hold the
> companies, watch any wallet's positions and profit and loss, and add Home Screen and Lock Screen widgets.
>
> Trading is non-custodial: the app holds no keys or funds. You connect your own wallet (MetaMask, Rainbow, the Base
> app and others, via WalletConnect) and approve every transaction there. Buying uses USDC on Base; selling returns USDC;
> redeeming swaps an index token for the tokenized stocks it holds.
>
> Not available to US persons or in the US, the UK or sanctioned countries and regions. Index tokens are third-party
> tokens, not shares: they give no ownership, voting or dividend rights in any company. Not an offer or advice.

**What to Test**

> Please try: browsing indexes and their charts; the Feed and "Edit rules"; watching a wallet in Portfolio; the
> widgets and the Lock Screen follow. If you are eligible and have a wallet with a little USDC on Base, try a small buy,
> then sell or redeem, and tell us anything confusing. Use small amounts: trades are real and final onchain.

**Feedback email:** support@inphinity.trade
**Marketing URL:** https://inphinity.trade
**Privacy Policy URL:** https://inphinity.trade/privacy

**Beta App Review Information**
- Contact: Ramit Agarwal · support@inphinity.trade · (your phone number)
- Sign-in required: **No**. There's no account; a wallet is optional.
- Notes: paste the section below.

## Review notes (paste as is)

> Thank you for reviewing Inphinity.
>
> **What the app is.** Inphinity is a non-custodial interface to index tokens on the Base blockchain. Each index token
> is a smart contract (deployed through Bankr's public index-token contracts) that holds a basket of tokenized stocks
> issued by a third party. Inphinity does not issue, custody, hold or redeem any token, holds no user funds or private
> keys, and has no accounts.
>
> **How trading works.** Users connect their own existing wallet app through WalletConnect. The app prepares a standard
> transaction (for example, swap USDC for an index token through a public Uniswap pool) and the user reviews and approves
> it in their wallet app, which signs and sends it. Inphinity never transmits funds itself, and nothing is bought or
> sold with in-app purchase. Prices come from public onchain sources.
>
> **Where it is offered.** The app is not distributed in the United States, the United Kingdom or sanctioned
> countries (set in App Store availability). In addition, the app checks the user's approximate location from their IP
> address through our server and turns buying off in restricted places, and every user must confirm they are 18 or
> older, not a US person and not in a restricted place before a first buy. Selling and redeeming stay available
> everywhere so people can always exit.
>
> **Testing from the US.** Because App Review is usually in the US, you will see buying shown as "not available where
> you are". That is the restriction working. Everything else works without a wallet: browsing, charts, the Feed, the
> watch-only Portfolio (tap Portfolio, then paste 0xf76210db42f16d422cea31945f1e82b8ff350abb, a public wallet that holds
> an index) and the widgets. A screen recording of a complete buy, sell and redeem from an eligible location is here:
> (video link).
>
> **Disclosures in the app.** About → Disclosures, and the footer of every screen: not available to US persons; not an
> offer or advice; index tokens give no rights in the underlying companies; not affiliated with or endorsed by
> Coinbase, Base, Bankr or any listed company. The news Feed only links stories to the indexes that hold the companies
> mentioned, following rules the user sets, and is labelled "Not advice".
>
> **Creating indexes** is not done in the app: the Create screen designs a basket and hands it to our website to
> finish.
>
> We're happy to answer any questions in Resolution Center: support@inphinity.trade.

## Demo video script (about 90 seconds, screen recording on your iPhone)

Record with iOS Screen Recording, from an eligible location, with a small amount (for example $5 of USDC).

1. Open Inphinity. Scroll the Indexes list, then open **MAG7** to show the price chart, basket and fees (10 s).
2. Tap **Buy $5**. Show the eligibility confirmation, the "Where it goes" breakdown and the minimum received (10 s).
3. Tap **Connect wallet**, pick your wallet app, approve the connection, and return to Inphinity (15 s).
4. Tap **Buy**. The wallet opens with the transaction. Show it, approve it, and return. The success screen shows the
   transaction (20 s).
5. Open **Portfolio** to show the new position (5 s).
6. Open the index again, tap **Sell** (or **Redeem**), approve it in the wallet, and show the result (20 s).
7. Open **About → Disclosures** and scroll through them (10 s).

Speak or caption nothing more than "non-custodial; my own wallet signs every transaction; not available in the US/UK".

## If App Review asks (draft replies)

**"Your app facilitates trading of securities. Under 3.2.1(viii) it must be submitted by the financial institution."**

> Inphinity is not a broker or exchange and does not execute, custody or settle trades. It is a front end that
> prepares standard blockchain transactions which the user signs in their own wallet; settlement happens in public smart
> contracts. Could you tell us what documentation would help? We can provide [licence / legal opinion, if available].

**"Guideline 3.1.5: cryptocurrency apps must be offered where the developer has the appropriate licensing."**

> The app is not available in the US, the UK or sanctioned countries, and additionally restricts buying by location
> inside the app. It does not hold user funds or keys and does not offer token sales. We can adjust availability further
> if you'd like; please let us know which territories are a concern.

**"We couldn't test the purchase flow."**

> That's because buying is blocked in the US by design. The screen recording at (video link) shows a full buy, sell and
> redeem from an eligible location. Everything else can be tested without a wallet; the watch-only Portfolio works with
> the public address in the notes.

**If rejected:** don't resubmit the same build unchanged. Reply in Resolution Center, change what they name, or
appeal to the App Review Board. The fallback for external testers is a build with trading handed off to
inphinity.trade (like Create today).

## Note on "data collected" (App Privacy)

Apple counts data as "collected" when it leaves the device and is kept by you or a partner longer than needed to serve
the request. The app sends wallet addresses to our servers only to answer the request (positions and P&L) and doesn't
keep them, and it sends no analytics. "Data Not Collected" is defensible for the app. If you'd rather be conservative,
declare "Other Data / Financial Info → not linked to identity, not used for tracking, App Functionality". Whichever you
choose, keep `PrivacyInfo.xcprivacy` (`NSPrivacyCollectedDataTypes`) in step with it.

## Internal TestFlight builds (trading and in-app Create on)

For your own team only, set `INPHINITY_IN_APP_CREATE: "YES"` in `project.yml`, run `xcodegen`, archive and upload,
and **add that build only to the internal group**. Don't add it to an external group. External groups get the build
with `NO`.
