# Inphinity for iOS

A native SwiftUI app for Inphinity: the stock indexes on Base, their prices and baskets, the news Feed, Portfolio, a
native **Create** tab to design your own index, and the iOS showcase: **Home Screen and Lock Screen widgets** and a
**Live Activity / Dynamic Island** that follows an index's NAV. **Connect a wallet** (WalletConnect, through Reown
AppKit) to buy, sell, redeem, create an index and claim creator fees: the app prepares each transaction exactly as
inphinity.trade does and your wallet app signs it; the app holds no keys. Without a wallet, Portfolio watches any
address and Create hands the finished design to inphinity.trade, pre-filled. Why it's built this way:
`docs/DECISIONS.md` §45 (the app), §46 (Create) and §47 (wallet and trading).

![Intended look, rendered from live data](docs/mock.png)

*`docs/mock.png` is an HTML stand-in (`docs/mock.html`) for the SwiftUI screens, made in a Linux session with no
simulator. Run the app to see the real thing.*

## What's in here

| Path | What |
|---|---|
| `project.yml` | XcodeGen spec: the app target, the widget extension, the local package, Reown AppKit (pinned 2.4.0). The `.xcodeproj` is generated, not committed |
| `Config/` | `Base.xcconfig` (committed) and `Secrets.xcconfig` (git-ignored: the Reown project ID; copy `Secrets.example.xcconfig`) |
| `InphinityKit/` | Swift package with no UIKit: API models and client, formatters, NAV / P&L / Feed maths, compliance text, the Create rules (`CreateDraft`, `CreateRules`, `BankrAPI`, `Mag7`, `Geo`, `IndexCreating`), and `Chain/`: ABI encoding, Keccak, Bankr swap / approval / redeem / claim encoding, `TxRunner` (simulate → estimate + 35% → send with the Builder Code), `CreateCheck`, the trade sheet's geo gate. **Unit tests** against saved live responses and against fixtures generated from the web code |
| `Inphinity/` | The app: tabs Indexes, Feed, Create, Portfolio, About; index page with Swift Charts; `Wallet/` (Reown AppKit, eligibility, the Create tab's native signer); `Trade/` (trade sheet, creator fees, stepper); Live Activity controller; fonts and assets |
| `InphinityWidgets/` | WidgetKit extension: small + Lock Screen widget (index picked via App Intents), medium "top three", the Live Activity UI |
| `Shared/` | Compiled into both targets: theme (colours, fonts), small views (sparkline, change, basket bar), the Live Activity's attributes, deep links |
| `docs/` | The HTML mock and its data |

Data comes from inphinity.trade's public routes (`/api/indexes`, `/api/index-detail`, `/api/nav-history`,
`/api/nav-change`, `/api/feed`, `/api/pnl`, `/api/geo`), Base reads through `/api/rpc` (read methods only; also the Mag 7
Chainlink prices), a `HEAD /create` on inphinity.trade for the Create tab's location cookie, and Bankr's public API for
Create (`/indexes/components`, `/indexes/create-config`, `/indexes/ticker`, `/indexes/quote-create`, and, when a wallet
signs, `/indexes/build-create`). Transactions are sent by the wallet app, never through our servers.

## Build and run on your Mac

You need Xcode 16 or newer (iOS 17 SDK or later) and Homebrew.

```bash
brew install xcodegen
cd ios
xcodegen                 # writes Inphinity.xcodeproj from project.yml
open Inphinity.xcodeproj
```

In Xcode: pick the **Inphinity** scheme and an iPhone simulator (iOS 17+), then Run (⌘R). The first build resolves the
local `InphinityKit` package and downloads Reown's packages (reown-swift 2.4.0 and what it depends on: Yttrium,
QRCode, the Coinbase SDK); that first resolve takes a few minutes.

Run `xcodegen` again whenever you add or remove files (the project is generated from the folders). Don't edit the
`.xcodeproj` by hand; change `project.yml`.

### Tests

```bash
cd ios/InphinityKit
swift test               # 95 tests, no simulator needed (also runs on Linux); 2 live ones skip
INPHINITY_LIVE=1 swift test --filter LiveSimulationTests   # Swift-built trades simulated on Base (eth_call, no key)
```

They decode real responses saved from www.inphinity.trade on 1 Dec 2026 and check the formatters against the web
app's `src/lib/format.ts`, the P&L maths against a live position, and the Feed's index matching. `WebParityTests`
compares every transaction encoder, the gas buffer, slippage, Permit2 approvals, the cost guard, the geo gate, revert
decoding and 44 build-create cases with fixtures generated from the web code (`Fixtures/web-tx.json`). Regenerate
them after changing `src/lib/bankr.ts`, `funding.ts`, `tradecost.ts`, `create-check.ts` or `geo.ts`:

```bash
bun scripts/ios-fixtures.ts     # from the repo root; reads Base, sends nothing
```

The live test gives a fresh address USDC, shares and allowances only inside an `eth_call` (state overrides), then
runs the Swift-built buy, sell, redeem and claim calldata with the Builder Code against Base mainnet.

The Create tests compare the Swift rules with the web's own answers in `Fixtures/create-web.json` (equal splits, Mag 7
cap weights to the bps, validation messages, the fee split, first-buy parsing, blocker text, geo rules, the request
JSON and the hand-off URL), and decode Bankr answers saved on 2 Dec 2026. After changing any of
`src/lib/create-form.ts`, `mag7.ts`, `geo.ts` or `describeBlocker`, regenerate that fixture too:

```bash
bun scripts/ios-create-fixtures.ts   # from the repo root
```

On Linux without a toolchain: `docker run --rm -v "$PWD":/pkg -w /pkg swift:6.0-noble swift test` in `InphinityKit`.

### Try the Create tab on a simulator

1. Run the app (above) and open **Create**. The stock tiles load from Bankr; each shows its pool depth at 2%.
2. **Basket:** tap tiles, or **Mag 7, live market cap** (weights from live Chainlink prices × shares outstanding;
   rebalancing switches to Manual) or **Mag 7, equal**. Adjust weights with − / + (1%), by typing a percent, or with
   VoiceOver (swipe up or down on a weight). Next stays off until there are 2–20 stocks, each ≥ 1%, totalling 100%;
   the bar says why.
3. **Rules:** name and ticker (checked on Bankr 0.4 s after you stop typing), rebalancing (drift slider for "when a
   weight drifts"), the index fee and holders' share, with the Bankr / you / holders split.
4. **Review:** the summary, the first buy (Bankr's floor, $100 today), and Bankr's quote if a wallet is watched in
   Portfolio (tokens you get, and blockers in plain words; a watched wallet without USDC shows a balance note, which
   doesn't stop a hand-off). Then the eligibility box: a location from inphinity.trade (a simulator on a US network is
   blocked, as the website would be; use a VPN outside the US/UK to try the rest) and the attestation.
5. **Create onchain:** with no wallet connected, it opens inphinity.trade's Create page in Safari View with everything
   filled in and on its Review step (`/create?basket=…&review=1`), where your wallet signs. With a wallet connected
   (Portfolio → Connect wallet), the app signs natively instead: a fresh quote for the connected wallet, the
   "your wallet may show a warning" sheet, then Bankr's build-create, checked transaction by transaction
   (`CreateCheck`), and one wallet prompt per step (see "Wallet connection" below).

### See the widgets

- **Simulator:** run the app once, go to the Home Screen, touch and hold → Edit → Add Widget → Inphinity. Small:
  touch and hold it → Edit Widget → pick an index. Lock Screen widgets: Lock (⌘L), touch and hold → Customize.
- **Faster loop:** run the **InphinityWidgets** scheme; Xcode asks which app to launch and shows the small widget
  (`_XCWidgetFamily` in the scheme). Or open `InphinityWidgets/IndexWidgets.swift` / `IndexLiveActivity.swift` and use
  the canvas: there are `#Preview`s for small, rectangular, medium, the Lock Screen activity and the expanded island.
- **Live Activity:** open an index → **Follow on Lock Screen**, then lock the simulator (⌘L). On an iPhone 14 Pro or
  later it also shows in the Dynamic Island. It updates every minute while the app is open; when the app is closed it
  keeps the last figure, says "Stale" after 20 minutes, and iOS ends it after 8 hours.

### Add a widget

1. Write the view and a `Widget` in `InphinityWidgets/` (copy `TopIndexesWidget` for a static one, `IndexWidget` for
   a configurable one; providers are in `Providers.swift`).
2. Add it to `InphinityWidgetsBundle` in `IndexWidgets.swift`.
3. Put any data shape or maths in `InphinityKit` with a test; put shared views in `Shared/`.
4. Run `xcodegen` if you added files, then build.

## Wallet connection (WalletConnect / Reown)

The app connects to wallet apps over WalletConnect v2 with **Reown AppKit for Swift 2.4.0**. MetaMask, Rainbow, Trust,
the Base app (Coinbase Wallet), Zerion and any WalletConnect wallet work: the app opens the wallet by deep link, the
wallet shows the transaction, and comes back to `inphinity://`. Base (8453) only.

### 1. Project ID (once)

The web app already has a Reown project (Vercel env `VITE_WALLETCONNECT_PROJECT_ID`). Reuse it, or make one for iOS:

```bash
cd ios
cp Config/Secrets.example.xcconfig Config/Secrets.xcconfig   # git-ignored
# edit Config/Secrets.xcconfig: REOWN_PROJECT_ID = <the project ID>
xcodegen
```

The ID reaches the app through `Info.plist` → `ReownProjectID`. Never commit `Secrets.xcconfig`. Without it the app
runs and **Connect wallet** says the build has no project ID.

### 2. Reown dashboard (dashboard.reown.com → the project)

- **Project type / platforms:** make sure the project allows iOS (add an iOS app if the dashboard asks).
- **iOS bundle ID:** `trade.inphinity.app` (Reown checks it for mobile apps).
- **Redirect / deep link:** native `inphinity://` (the app's URL scheme). No universal link yet; if you add one later
  (e.g. `https://inphinity.trade/ios`), set it in `AppMetadata.Redirect` in `Inphinity/Wallet/WalletStore.swift`.
- **Allowed domains:** keep `inphinity.trade` (the metadata URL the app shows to wallets).

### 3. Try it

- **On an iPhone with MetaMask (the real test):** install MetaMask from the App Store, import or create a wallet,
  and add a little USDC and ETH on Base. Run the app on the phone (needs your team, see Signing). Portfolio → **Connect
  wallet** → MetaMask → approve the connection on Base. Open an index → **Buy** → confirm the eligibility box → type
  $2–5 → **Buy**: MetaMask opens for each step (approve USDC, allow the router, buy); after each, it returns to the
  app. Check on Basescan that the calldata ends with `…62635f633876627963696b0b0080218021802180218021802180218021`
  (the Builder Code). Then **Sell** a little and **Redeem** a little. Real money: start small.
- **On a simulator:** wallet apps can't be installed on the simulator. Connect wallet → pick a wallet → the picker
  shows a **QR code**; scan it with MetaMask (or any wallet) on your phone. Requests then appear on the phone. Good
  for checking the flow; the return to the app is manual on a simulator.
- **Create** (the Create tab, with a wallet connected): design the index, then **Create onchain**. Before the wallet opens, a sheet
  explains MetaMask's "high-risk approval" warning; the app checks every transaction Bankr's build-create returns
  and stops (nothing sent) if any differs from what you asked for.
- **Creator fees:** Portfolio shows "Earned as a creator" for a connected wallet with fees to claim.

What every transaction does before your wallet opens: `eth_call` simulation (a revert stops it with a plain message),
`eth_estimateGas` + 35% as the gas limit, the Builder Code `bc_c8vbycik` at the end of the calldata, one
`eth_sendTransaction` per step (no batching). Buy and Create need the eligibility gate (location from
`/api/geo`, plus the attestation stored on the device); Sell, Redeem and claims are open everywhere.

## Signing (your Apple team)

1. In `project.yml`, set `DEVELOPMENT_TEAM` to your 10-character team ID (Xcode → Settings → Accounts, or
   developer.apple.com → Membership), then run `xcodegen`. Or set the team in Xcode on both targets (Signing &
   Capabilities); it is lost on the next `xcodegen`, so prefer the YAML.
2. Bundle IDs: `trade.inphinity.app` and `trade.inphinity.app.widgets`. Change both in `project.yml` if you want
   another prefix; the extension's must start with the app's.
3. Automatic signing creates the App IDs and profiles. The app has one capability: the **App Group**
   `group.trade.inphinity.app` (WalletConnect keeps its session there); Xcode registers it with automatic signing.
   Live Activities need only `NSSupportsLiveActivities` (already in the Info.plist).
4. A simulator run needs no team. A phone needs the team (a free personal team works for testing on your own device).

## App Store notes

- **Guideline 3.1.5 (cryptocurrencies).** With wallet connection the app *facilitates transactions*, so 3.1.5(b)(iii)
  applies: it must come from the developer **organisation** that offers the service (enrol with a D-U-N-S number,
  not as an individual) and be offered only where that is licensed or allowed. Review notes: "Non-custodial: the app
  holds no keys; it connects to the user's own wallet app over WalletConnect, which shows and signs every transaction.
  It prepares trades of Bankr index tokens on Base; buying and creating are blocked in the US, the UK and sanctioned
  regions (IP check) and need a self-attestation everywhere else; selling and redeeming stay open." Have counsel
  confirm before submitting (DECISIONS §47). The read-only v1 (branch `claude/ios-app`) can ship first.
- **Availability.** Inphinity is not for US persons. In App Store Connect → Pricing and Availability, leave the
  **United States** (and its territories) and the **United Kingdom** unticked, and every sanctioned country or region.
  The storefront is not where someone is, so the app also checks location (`GET /api/geo`, the same rules as the web)
  before Buy and Create. Note the restriction in the description and the review notes.
- **Age rating:** the Disclosures say users must be 18 or older, so pick the highest age rating App Store Connect
  offers when you fill in the questionnaire, and say 18+ in the description.
- **Privacy label:** the app sends no analytics. A connected or watched wallet address goes to inphinity.trade to read
  public positions; after a create, redeem or claim the transaction hash goes to `/api/activity`; `/api/geo` reads
  the connection's IP location on the server. None of this is linked to an identity or used for tracking; declare
  it as Apple's questionnaire asks (likely "Financial info → Other financial info: not linked, not tracking", and
  coarse location used for app functionality). Camera use is for QR scanning only (the purpose string says so).
- **Create tab:** without a wallet it hands the design to the website; with a wallet connected the app signs the
  create, so the 3.1.5(b)(iii) note above applies to it too.
- **Wording:** keep the footer and Disclosures (`InphinityKit/Sources/InphinityKit/Compliance.swift`). Never imply
  endorsement by Coinbase, Base, Bankr, Apple or any company, or rights in the companies. Screenshots must not show
  company logos.
- **Encryption:** `ITSAppUsesNonExemptEncryption` is `false` (HTTPS only).

## Design

The web app's ledger look, made native: ink `#0A0A0A` on paper `#FFFFFF`, wash `#F4F4F4`, muted `#5F5F5F`, signal
blue `#1A1AFF`, gain `#17794A`, loss `#B3372B`; dark tokens in `Shared/Theme.swift`. Hairline rules, square corners,
tabular numbers. **Space Grotesk** (text) and **JetBrains Mono** (numbers) are bundled as static Regular / Medium /
Bold instances cut from the Google Fonts variable files; both are SIL Open Font License 1.1 (licences in
`Inphinity/Resources/Fonts`), which allows bundling. Every custom font is `relativeTo:` a text style, so Dynamic Type
works; if a font fails to load, SwiftUI falls back to SF Pro / SF Mono. Native patterns throughout: TabView,
NavigationStack, SF Symbols, pull to refresh with a haptic, VoiceOver labels on rows, charts and widgets.

The app icon is `public/logo.png` scaled to 1024 px; swap in a vector export before submitting.

## Known limits

- Built in Linux sessions: `InphinityKit` was compiled and tested there (Swift 6.0.3, also in Swift 6 language
  mode), but the SwiftUI app, widget and Reown code was only parsed (and the non-UI app files type-checked against
  stubs), never compiled against the iOS SDK. The Reown calls were checked against the reown-swift 2.4.0 sources.
  `xcodegen` (2.48.0, built on Linux) does generate the project from `project.yml`.
  Expect a few small fixes on the first Xcode build.
- No wallet transaction has been sent from the app yet: Ramit's first small buy on a real iPhone is the end-to-end
  test.
- Live Activity updates only while the app is open (no push server yet).
- Without a wallet, Create hands off to the website: Safari View doesn't share Safari's storage, so the website asks
  for the attestation again.
- No ENS names in Portfolio; English only; iPhone only. The trade sheet has no funding panel (no "get USDC / ETH"
  links yet).

## Checklist for Ramit (wallet phase)

On the Mac:
- [ ] `brew install xcodegen`, copy `Config/Secrets.example.xcconfig` to `Config/Secrets.xcconfig`, set
      `REOWN_PROJECT_ID`, set `DEVELOPMENT_TEAM` in `project.yml`, run `xcodegen`, open, build. Fix what the first
      iOS-SDK compile finds (most likely small SwiftUI or Reown API names).
- [ ] Run `cd InphinityKit && swift test` (95 pass, 2 live skip) and `INPHINITY_LIVE=1 swift test --filter LiveSimulationTests`.
- [ ] Simulator: Connect wallet → QR → scan with your phone's MetaMask; open an index, check the quote, the minimum
      buy, the eligibility box and the steps (cancel in the wallet to see "Cancelled in your wallet.").
- [ ] iPhone + MetaMask, small amounts: buy ($2–5), sell a little, redeem a little; check each on Basescan (Builder
      Code at the end of the input data, gas limit ≈ estimate × 1.35). Optionally claim creator fees, and create a
      test index from the Create tab with the wallet connected only if you mean to ($100+ first buy).
- [ ] Try the Base app (Coinbase Wallet) and Rainbow too; disconnect and reconnect; put MetaMask on another network
      and check the switch prompt.

In the Reown dashboard:
- [ ] On the project whose ID you used: add the iOS bundle ID `trade.inphinity.app` and the redirect `inphinity://`;
      keep `inphinity.trade` in the allowed domains.

Before the App Store:
- [ ] Enrol as an organisation (D-U-N-S); counsel confirms 3.1.5(b)(iii) and the country list; App Store availability
      without the US, its territories, the UK and sanctioned countries; review notes as above.
