# Shipping the iOS app: TestFlight, then the App Store

What has to be true, in order, to go from "runs on Ramit's iPhone from Xcode" to "anyone eligible can download it".
Items marked **(Ramit)** need his Apple account, his signature or a business decision; the rest can be done in a
session. Written 8 Dec 2026 for build `0.1.0`; check Apple's current pages for anything that looks off, the rules move.

## In short: from a TestFlight build to live

A build that is in TestFlight is the same binary the App Store ships. "Going live" doesn't mean uploading again: you
attach that build to a version and send it for review. What has to exist first:

1. A paid Apple Developer Program team (organisation), and the app record in App Store Connect (steps 1 and 3).
2. A processed build in TestFlight (step 5).
3. The version page filled in:
   - Screenshots (6.9").
   - Description, keywords, and support and privacy URLs.
   - Age rating, App Privacy answers, export compliance.
   - Availability that excludes the US, the UK and sanctioned regions.
   - Review notes.
   (Steps 7–8.)
4. **Add for Review → Submit.** Approval usually takes 1–3 days. Then release it by hand or automatically, ideally as a
   phased release (step 9).

Steps 2 and 4 hold up the first submission most: the trading question, the privacy and support pages and the privacy
manifest.

## 0. Status today

- The app builds and runs on a simulator and on Ramit's iPhone (Xcode 27.2, team `8Y6UQT92XH`).
- Product-flow UI tests (`InphinityUITests`) walk every tab and stop at the wallet hand-off; run them with ⌘U.
- The app now **trades in-app** through WalletConnect (DECISIONS §47): buy, sell, redeem, create and claim, each signed
  in the user's own wallet. That changes the App Store picture from the read-only v1 (§45): see step 2.

## 1. Apple Developer Program, as an organisation **(Ramit)**

TestFlight and the App Store both need the paid program ($99 a year). A free "Personal Team" can't upload builds, and
it can't use App Groups, which the wallet code needs (`group.trade.inphinity.app`).

Enrol as an **organisation**, not an individual:
- Guideline 3.1.5 says apps that facilitate crypto storage or transactions must come from a developer enrolled as an
  organisation, and trading apps are expected to come from the business that provides the service.
- Organisation enrolment needs a legal entity and a free **D-U-N-S number**, which takes about 1–2 weeks to get.
- If the team `8Y6UQT92XH` is a personal team, the bundle IDs move to the new team later. Keep
  `trade.inphinity.app` free by not registering it elsewhere.

## 2. Decide what the first public version does **(Ramit, with counsel)**

The biggest review risk is in-app trading of tokenized stocks:
- **Guideline 3.1.5(iii):** apps may facilitate crypto transactions only where the developer has the licences and
  permissions to do so.
- **Guideline 3.2.1(viii):** apps for financial trading and investing should be submitted by the institution that
  performs the service.

Choose one for 1.0:

| Option | Review risk | Notes |
|---|---|---|
| **A. Ship read-only first** (indexes, charts, Feed, watch-only Portfolio, widgets, Live Activity; trading opens inphinity.trade) | Low | Switch the wallet off with a build flag for 1.0. Turn it on in 1.1 once the organisation, licences and counsel's view are in place |
| **B. Ship with in-app trading** | Higher | Needs the organisation account and a clear answer to "under what licence or permission does this app facilitate trading, and where?" in the review notes. Expect questions; possibly a rejection loop |

We recommend **A for 1.0, B for 1.1**. TestFlight can carry the trading build to internal testers meanwhile, since
internal builds aren't reviewed.

## 3. App Store Connect record **(Ramit)**

At appstoreconnect.apple.com, go to Apps → **+** → New App:
- **Platform:** iOS.
- **Name:** "Inphinity", or a variant if that name is taken.
- **Primary language:** English.
- **Bundle ID:** `trade.inphinity.app`. The widget extension `trade.inphinity.app.widgets` is registered automatically.
- **SKU:** anything, for example `inphinity-ios`.
- **Category:** Finance.

## 4. Things the build still needs (a session can do these)

- [ ] **Version numbers.** Set `MARKETING_VERSION` to `1.0.0` in `project.yml`. Raise `CURRENT_PROJECT_VERSION` on
      every upload (1, 2, 3…), because App Store Connect refuses a repeated build number.
- [ ] **Privacy manifest** (`PrivacyInfo.xcprivacy`) in the app and the widget extension. The app reads
      `UserDefaults`, which is a "required reason" API, so declare reason `CA92.1`. It also tracks nothing and
      collects nothing. Without the manifest, the upload gets warnings or rejections (ITMS-91053).
- [ ] **Privacy policy URL.** Every app must link one. `inphinity.trade/privacy` doesn't exist yet: today it shows
      the home page. Add a short privacy page to the site. Disclosures has a "Data" section that can be its basis; add
      the app's specifics (a watched or connected address goes to `/api/pnl`, WalletConnect's relay sees session
      metadata, and nothing is tracked).
- [ ] **Support URL.** `inphinity.trade/support` also falls through to the home page. Add a real support page, or
      use a contact email.
- [ ] **Export compliance.** The app sets `ITSAppUsesNonExemptEncryption: false`. WalletConnect encrypts messages
      with standard algorithms on top of HTTPS. That usually still qualifies for the mass-market exemption, but answer
      Apple's export questions on that basis, and check with counsel whether a yearly self-classification report is
      needed. If it is, set the key to `true` and provide the documentation.
- [ ] **App icon.** Replace the 1024 px upscale of the web logo with a crisp export. It must have no transparency and
      no rounded corners; Apple rounds them.
- [ ] **Reown project ID.** `Config/Secrets.xcconfig` (git-ignored) must hold the production `REOWN_PROJECT_ID`
      on the Mac that archives. In the Reown dashboard, allow-list the bundle ID `trade.inphinity.app`.
- [ ] **Release checks on a real phone.** Do at least one small real buy, sell and redeem with MetaMask and with
      the Base app, from an eligible location, before external testers or review see it.
- [ ] **Turn off debug-only things.** Nothing is known today; re-check `#if DEBUG` paths before archiving.

## 5. Upload a TestFlight build **(Ramit, or a session on his Mac)**

1. In Xcode, pick **Any iOS Device (arm64)** as the destination, then choose **Product → Archive**.
2. In the Organizer, select the archive, then **Distribute App → App Store Connect → Upload**. Keep automatic
   signing; Xcode creates the distribution certificate and profiles.
3. Wait about 5–30 minutes. Processing ends with an email. The build appears under TestFlight.
4. Answer the export-compliance question if App Store Connect asks.

The command-line equivalent, for a session on the Mac, needs an App Store Connect API key, which you create in App
Store Connect → Users and Access → Integrations:

```bash
xcodebuild -project Inphinity.xcodeproj -scheme Inphinity -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/Inphinity.xcarchive archive -allowProvisioningUpdates
xcodebuild -exportArchive -archivePath build/Inphinity.xcarchive -exportPath build/export \
  -exportOptionsPlist ExportOptions.plist -allowProvisioningUpdates   # method: app-store-connect, destination: upload
```

## 6. TestFlight testers

- **Internal testers.** These are people on your App Store Connect team, up to 100. They can install as soon as the
  build is processed; there's no review. Add them under TestFlight → Internal Testing.
- **External testers.** Up to 10,000, by email or public link. The first build of each version goes through **Beta
  App Review**, which usually takes about a day. It needs:
  - "What to Test" notes.
  - A beta description and feedback email.
  - Review notes (same as step 8).
- **Who can install.** TestFlight follows the App Store availability you set. If the US and UK are excluded, testers
  there can't install. That's consistent with the app's rules.

## 7. App Store listing **(Ramit to approve the words)**

- **Screenshots.** The 6.9" iPhone size is required (1320 × 2868). The UI tests can produce them: run them on the
  iPhone 18 Pro Max simulator and export the attachments. Don't show company logos, and don't imply endorsement
  by Coinbase, Base, Bankr or any company.
- **Text:**
  - Description, subtitle (30 characters) and keywords (100 characters).
  - Promotional text, optional.
  - "Not available to US persons" and the disclosures, in plain words.
- **URLs:** privacy policy (required), support (required), and marketing (`https://inphinity.trade`).
- **Age rating.** Answer the questionnaire. Because the Disclosures require users to be 18+, pick the highest rating
  offered.
- **App Privacy ("nutrition label").** Revisit it now that wallets connect. If nothing is linked to identity or used
  for tracking, "Data Not Collected" may still hold, but the wallet address sent to `/api/pnl` and to the
  WalletConnect relay should be reviewed against Apple's definitions before you answer.
- **Availability.** In Pricing and Availability:
  - Untick the **United States** (and its territories) and the **United Kingdom**.
  - Untick every sanctioned country or region.
  - Price: Free.

## 8. Review notes (draft)

> Inphinity shows indexes of tokenized stocks on Base (a public blockchain) and lets eligible users trade them from
> their own wallet. The app is non-custodial: it holds no keys or funds, and every transaction is prepared by the app
> and signed in the user's wallet app via WalletConnect. Trading is not offered in the United States or the United
> Kingdom (the app is not distributed there, and the service geo-restricts trading). Read-only features (prices,
> charts, news, watch-only portfolio, widgets) work without a wallet. [If option B: licence / permission statement
> and a screen recording of a buy from an eligible location.]

## 9. Submit and release

1. On the version page, choose the processed build and fill in steps 7–8, then **Add for Review → Submit**.
2. Review usually takes 1–3 days. Answer questions in App Store Connect's Resolution Center.
3. Choose **manual release**, so you publish when you're ready, and turn on **phased release** (rolls out over 7 days
   to people with automatic updates).
4. After it's live, run the production check from AGENTS.md (the app reads the same `/api/*` routes), and add a
   BUILD_LOG row.

## What a session can do next, in order

1. Add the privacy manifests, bump the version to 1.0.0, and add `/privacy` and `/support` pages to the website.
2. Add the build flag that switches in-app trading off (option A), if chosen.
3. Generate 6.9" screenshots from the UI tests.
4. With an App Store Connect API key on the Mac, archive and upload builds to TestFlight from the command line.
