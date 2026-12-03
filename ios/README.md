# Inphinity for iOS (v1)

A native SwiftUI app for Inphinity: the stock indexes on Base, their prices and baskets, the news Feed, a watch-only
Portfolio, a native **Create** tab to design your own index, and the iOS showcase: **Home Screen and Lock Screen
widgets** and a **Live Activity / Dynamic Island** that follows an index's NAV. The app holds no keys and signs nothing:
buying, selling and redeeming open inphinity.trade in an in-app Safari view, and Create hands the finished design to
inphinity.trade's Create page, pre-filled, where your wallet signs. Why it's built this way: `docs/DECISIONS.md` §45
(the app) and §46 (Create).

![Intended look, rendered from live data](docs/mock.png)

*`docs/mock.png` is an HTML stand-in (`docs/mock.html`) for the SwiftUI screens, made in a Linux session with no
simulator. Run the app to see the real thing.*

## What's in here

| Path | What |
|---|---|
| `project.yml` | XcodeGen spec: the app target, the widget extension, the local package. The `.xcodeproj` is generated, not committed |
| `InphinityKit/` | Swift package with no UIKit: API models and client, formatters, NAV / P&L / Feed maths, compliance text, and the Create rules (`CreateDraft`, `CreateRules`, `BankrAPI`, `Mag7`, `Geo`, `IndexCreating`). **Unit tests** against saved live responses and the web's own answers (`Tests/InphinityKitTests/Fixtures`) |
| `Inphinity/` | The app: tabs Indexes, Feed, Create, Portfolio, About; index page with Swift Charts; Live Activity controller; fonts and assets |
| `InphinityWidgets/` | WidgetKit extension: small + Lock Screen widget (index picked via App Intents), medium "top three", the Live Activity UI |
| `Shared/` | Compiled into both targets: theme (colours, fonts), small views (sparkline, change, basket bar), the Live Activity's attributes, deep links |
| `docs/` | The HTML mock and its data |

Data comes from inphinity.trade's public, CDN-cached routes (`/api/indexes`, `/api/index-detail`,
`/api/nav-history`, `/api/nav-change`, `/api/feed`, `/api/pnl`). The Create tab adds free reads only: Bankr's public API
(`/indexes/components`, `/indexes/create-config`, `/indexes/ticker`, `/indexes/quote-create`, as the web calls them), the
Mag 7 Chainlink prices through our `/api/rpc`, and a `HEAD /create` on inphinity.trade to read the location cookie.

## Build and run on your Mac

You need Xcode 16 or newer (iOS 17 SDK or later) and Homebrew.

```bash
brew install xcodegen
cd ios
xcodegen                 # writes Inphinity.xcodeproj from project.yml
open Inphinity.xcodeproj
```

In Xcode: pick the **Inphinity** scheme and an iPhone simulator (iOS 17+), then Run (⌘R). The first build resolves the
local `InphinityKit` package; nothing is downloaded.

Run `xcodegen` again whenever you add or remove files (the project is generated from the folders). Don't edit the
`.xcodeproj` by hand; change `project.yml`.

### Tests

```bash
cd ios/InphinityKit
swift test               # 66 tests, no simulator needed (also runs on Linux)
```

They decode real responses saved from www.inphinity.trade on 1 Dec 2026 and check the formatters against the web
app's `src/lib/format.ts`, the P&L maths against a live position, and the Feed's index matching. The Create tests compare
the Swift rules with the web's own answers in `Fixtures/create-web.json` (equal splits, Mag 7 cap weights to the bps,
validation messages, the fee split, first-buy parsing, blocker text, geo rules, the request JSON and the hand-off URL),
and decode Bankr answers saved on 2 Dec 2026. After changing any of `src/lib/create-form.ts`, `mag7.ts`, `geo.ts` or
`describeBlocker`, regenerate the fixture and run the tests again:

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
5. **Create onchain** opens inphinity.trade's Create page in Safari View with everything filled in and on its Review
   step (`/create?basket=…&review=1`). Connect a wallet there to sign; the website checks location, eligibility and
   Bankr's transaction again. Nothing is sent onchain by the app.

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

## Signing (your Apple team)

1. In `project.yml`, set `DEVELOPMENT_TEAM` to your 10-character team ID (Xcode → Settings → Accounts, or
   developer.apple.com → Membership), then run `xcodegen`. Or set the team in Xcode on both targets (Signing &
   Capabilities); it is lost on the next `xcodegen`, so prefer the YAML.
2. Bundle IDs: `trade.inphinity.app` and `trade.inphinity.app.widgets`. Change both in `project.yml` if you want
   another prefix; the extension's must start with the app's.
3. Automatic signing creates the App IDs and profiles. No extra capabilities are needed in v1: no App Group, no push,
   no Keychain sharing. Live Activities need only `NSSupportsLiveActivities` (already in the Info.plist).
4. A simulator run needs no team. A phone needs the team (a free personal team works for testing on your own device).

## App Store notes

- **Guideline 3.1.5 (cryptocurrencies).** v1 is a viewer: no wallet, no keys, no in-app trading or signing; it links
  to inphinity.trade in Safari View. That keeps review simple. Say so in the review notes ("non-custodial; the app
  displays public onchain data and links to our website; it does not facilitate transactions"). Apps that *do* let
  people trade must come from the developer *organisation* that provides the service and be offered only where it is
  licensed or allowed. Enrol as an organisation (D-U-N-S number) before the WalletConnect phase.
- **Availability.** Inphinity is not for US persons. In App Store Connect → Pricing and Availability, leave the
  **United States** (and its territories) and the **United Kingdom** unticked, and every sanctioned country or region.
  The web app still checks location for trading. Note the restriction in the description and the review notes.
- **Age rating:** the Disclosures say users must be 18 or older, so pick the highest age rating App Store Connect
  offers when you fill in the questionnaire, and say 18+ in the description.
- **Privacy label:** "Data Not Collected": the app sends no analytics, and a watched wallet address stays on the
  device (sent to inphinity.trade to read public positions, and to Bankr's public API for a Create quote). The Create
  tab reads an approximate country from inphinity.trade (IP-based, not stored off the device). Camera use is for QR
  scanning only (the purpose string says so). Re-check the label answers with this in mind before submitting.
- **Create tab (guideline 3.1.5):** the app designs an index and hands it to the website; it does not sign or send
  transactions, so the review notes can still say "the app does not facilitate transactions; creating happens on our
  website from the user's own wallet". This changes when the wallet work signs in the app (DECISIONS §46).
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

## Known limits of v1

- Built in a Linux session: `InphinityKit` was compiled and tested there (Swift 6.0.3, also in Swift 6 language
  mode), but the SwiftUI app and widget code was only syntax-checked, never compiled against the iOS SDK, and
  `xcodegen` was not run. Expect a few small fixes on the first Xcode build.
- Live Activity updates only while the app is open (no push server yet).
- Create hands off to the website: the app can't sign yet, and Safari View doesn't share Safari's storage, so the
  website asks for the attestation again. The Create tab was syntax-checked only (no iOS SDK in the session).
- No ENS names in Portfolio; no creator fees; English only; iPhone only.
