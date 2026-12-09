import XCTest

/// Product-flow tests: each one walks a path a person takes through the app, against live data from
/// www.inphinity.trade, and saves a screenshot at every step (Xcode → Report navigator → the test → Attachments).
///
/// Read-only by design. Nothing here connects a wallet or signs anything: each money flow is walked up to the point
/// where the app would hand over to a wallet app, and stops there. Run: Product → Test (⌘U), or
/// `xcodebuild test -scheme Inphinity -destination 'platform=iOS Simulator,name=iPhone 18 Pro'`.
@MainActor
final class ProductFlowTests: XCTestCase {
    var app: XCUIApplication!

    /// A public wallet that holds MAG7 (its creator), used to check the watch-only Portfolio.
    static let watchedWallet = "0xf76210db42f16d422cea31945f1e82b8ff350abb"
    /// Live data can take a while on a cold simulator.
    static let wait: TimeInterval = 30

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
        // No launch-argument overrides: they would shadow the settings the tests change (watched wallet, theme).
        // Tests that care about starting state reset it through the UI instead.
        app.launch()
    }

    // MARK: - Indexes

    func test01_IndexesList_loadsLiveCards_andSorts() {
        XCTAssertTrue(app.staticTexts["One token, a whole basket."].waitForExistence(timeout: Self.wait))
        let firstCard = app.otherElements.matching(NSPredicate(format: "label CONTAINS 'per token'")).firstMatch
        XCTAssertTrue(firstCard.waitForExistence(timeout: Self.wait), "index cards from the live API")
        XCTAssertTrue(anyText(containing: "indexes of tokenized stocks").exists, "the count line")
        snap("Indexes · most held")

        for sort in ["Biggest move", "Newest", "Most held"] {
            app.buttons[sort].firstMatch.tap()
            XCTAssertTrue(firstCard.waitForExistence(timeout: 5))
            snap("Indexes · \(sort.lowercased())")
        }
        // Every card has its weights once details load (SPACE's half-bps fee split once dropped its detail).
        sleep(3)
        XCTAssertFalse(app.otherElements.matching(NSPredicate(format: "label BEGINSWITH 'Basket:' AND label CONTAINS '0.01%'")).firstMatch.exists,
                       "no placeholder weights left")
        XCTAssertTrue(scrollTo(app.staticTexts["MAG7"]), "the MAG7 card, further down")
        snap("Indexes · MAG7 card")
        app.swipeUp(); app.swipeUp(); app.swipeUp()
        XCTAssertTrue(anyText(containing: "a listing is not a recommendation").waitForExistence(timeout: 5), "the listing note")
        XCTAssertTrue(anyElement(containing: "Not available to US persons").exists, "the compliance footer")
        snap("Indexes · footer")
    }

    func test02_IndexPage_chart_basket_and_details() {
        openMAG7()
        snap("MAG7 · top")

        for range in ["Day", "Week", "Hour"] {
            let b = app.buttons[range].firstMatch
            if b.waitForExistence(timeout: 5) { b.tap(); sleep(2); snap("MAG7 · chart \(range)") }
        }

        app.swipeUp()
        tapButton(containing: "Weights, prices and how it works")
        XCTAssertTrue(app.navigationBars["Weights"].waitForExistence(timeout: 10), "the weights page")
        XCTAssertTrue(anyElement(containing: "Fee split").exists, "the fee split row")
        snap("MAG7 · weights")
        back()

        tapButton(containing: "About this index")
        XCTAssertTrue(anyText(containing: "not a recommendation").waitForExistence(timeout: 10))
        snap("MAG7 · about this index")
        back()
    }

    /// SPACE (half-basis-point fee split) opens and shows its fee split, the case that used to fail to decode.
    func test02b_SpacePage_withHalfBasisPointFees() {
        XCTAssertTrue(app.staticTexts["One token, a whole basket."].waitForExistence(timeout: Self.wait))
        let ticker = app.staticTexts["SPACE"]
        XCTAssertTrue(scrollTo(ticker), "the SPACE card")
        let insides = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'What'")).allElementsBoundByIndex
        let below = insides.filter { $0.frame.minY > ticker.frame.minY }.min { $0.frame.minY < $1.frame.minY }
        if let b = below, !b.isHittable { app.swipeUp() }
        below?.tap()
        XCTAssertTrue(app.staticTexts["What one token holds"].waitForExistence(timeout: Self.wait), "the SPACE page loads")
        snap("SPACE · top")
        app.swipeUp()
        tapButton(containing: "Weights, prices and how it works")
        XCTAssertTrue(anyText(containing: "0.195%").waitForExistence(timeout: 10) || anyElement(containing: "0.195%").exists,
                      "the creator's 0.195% share in the fee split")
        snap("SPACE · weights & fees")
    }

    // MARK: - Money flows, up to the wallet hand-off

    func test03_Buy_stopsAtEligibilityAndWallet() {
        openMAG7()
        let buy = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Buy $'")).firstMatch
        XCTAssertTrue(buy.waitForExistence(timeout: Self.wait), "the Buy button on the index page")
        buy.tap()
        XCTAssertTrue(app.navigationBars["Buy MAG7"].waitForExistence(timeout: 10), "the buy sheet")
        snap("Buy · sheet")

        // Eligibility first (once per device), then the wallet. The sheet must never offer to sign without both.
        if app.buttons["Confirm"].waitForExistence(timeout: 5) {
            snap("Buy · eligibility gate")
            XCTAssertFalse(app.buttons["Confirm"].isEnabled, "Confirm stays off until the box is ticked")
            app.switches.firstMatch.tap()
            app.buttons["Confirm"].tap()
        }
        XCTAssertTrue(app.buttons["Connect wallet"].waitForExistence(timeout: 10), "no wallet: the sheet asks to connect one")
        snap("Buy · connect wallet")
        app.buttons["Close"].tap()
    }

    func test04_Sell_and_Redeem_sheets() {
        openMAG7()
        app.swipeUp()
        for (button, title) in [("Sell", "Sell MAG7"), ("Redeem", "Redeem MAG7")] {
            let b = app.buttons[button].firstMatch
            XCTAssertTrue(b.waitForExistence(timeout: Self.wait), "\(button) link on the index page")
            b.tap()
            XCTAssertTrue(app.navigationBars[title].waitForExistence(timeout: 10))
            snap("\(button) · sheet")
            app.buttons["Close"].tap()
            sleep(1)
        }
    }

    // MARK: - Feed

    func test05_Feed_stories_rules_and_reading() {
        app.tabBars.buttons["Feed"].tap()
        XCTAssertTrue(app.navigationBars["Feed"].waitForExistence(timeout: 10) || app.staticTexts["Feed"].exists)
        let story = app.buttons["Read all"].firstMatch
        XCTAssertTrue(story.waitForExistence(timeout: Self.wait), "at least one story with Read all")
        snap("Feed · stories")
        story.tap()
        snap("Feed · story opened")

        let rules = app.buttons["Edit rules"].firstMatch
        if rules.waitForExistence(timeout: 5) {
            rules.tap()
            XCTAssertTrue(app.navigationBars["Your rules"].waitForExistence(timeout: 10))
            snap("Feed · your rules")
            app.buttons["Cancel"].tap()
        }
    }

    // MARK: - Create, up to the review step

    func test06_Create_basket_rules_review_withoutCreating() {
        app.tabBars.buttons["Create"].tap()
        XCTAssertTrue(app.navigationBars["Build an index"].waitForExistence(timeout: 10))
        let preset = app.buttons["Mag 7 · equal"].firstMatch
        XCTAssertTrue(preset.waitForExistence(timeout: Self.wait), "the Mag 7 equal preset")
        preset.tap()
        snap("Create · basket")

        app.buttons["Next: rules →"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Name & rules"].waitForExistence(timeout: 10))
        let name = app.textFields["Index name"]
        if name.waitForExistence(timeout: 5) { name.tap(); name.typeText("UI Test Seven") }
        let ticker = app.textFields["Ticker"]
        if ticker.exists { ticker.tap(); ticker.typeText("UITST") }
        snap("Create · name & rules")

        app.buttons["Next: review →"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Review & create"].waitForExistence(timeout: 10))
        sleep(4) // Bankr's quote
        snap("Create · review")
        app.swipeUp()
        snap("Create · review (bottom)")
        // Deliberately stops here: "Create … onchain" would open a wallet or inphinity.trade.
    }

    // MARK: - Portfolio

    func test07_Portfolio_watchWallet_positions_and_forget() {
        app.tabBars.buttons["Portfolio"].tap()
        // A wallet left watched by an earlier run: forget it first.
        if app.staticTexts["WATCHING"].waitForExistence(timeout: 5) {
            app.buttons["Wallet options"].firstMatch.tap()
            app.buttons["Forget this wallet"].tap()
        }
        XCTAssertTrue(app.staticTexts["Your indexes, in one place."].waitForExistence(timeout: 10))
        snap("Portfolio · empty")

        let field = app.textFields["Wallet address"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap(); field.typeText("0x123")
        app.buttons["Watch this wallet"].tap()
        XCTAssertTrue(anyText(containing: "isn't a 0x address").waitForExistence(timeout: 5), "a bad address is refused")
        snap("Portfolio · bad address")

        field.tap()
        field.clear()
        field.typeText(Self.watchedWallet)
        app.buttons["Watch this wallet"].tap()
        XCTAssertTrue(app.staticTexts["WATCHING"].waitForExistence(timeout: Self.wait))
        XCTAssertTrue(app.staticTexts["MAG7"].waitForExistence(timeout: Self.wait), "the watched wallet's MAG7 position")
        snap("Portfolio · watching")
        app.swipeUp()
        snap("Portfolio · holdings")

        app.buttons["Wallet options"].firstMatch.tap()
        app.buttons["Forget this wallet"].tap()
        XCTAssertTrue(app.staticTexts["Your indexes, in one place."].waitForExistence(timeout: 10), "back to empty")
    }

    // MARK: - Stocks

    func test08_Stocks_list_and_buildFromAStock() {
        app.tabBars.buttons["Stocks"].tap()
        XCTAssertTrue(app.staticTexts["The stocks you can index."].waitForExistence(timeout: 10))
        let build = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Build an index with'")).firstMatch
        XCTAssertTrue(build.waitForExistence(timeout: Self.wait), "a Build button per stock")
        snap("Stocks · list")
        build.tap()
        XCTAssertTrue(app.navigationBars["Build an index"].waitForExistence(timeout: 10), "Build hands the stock to Create")
        snap("Stocks → Create")
    }

    // MARK: - About, disclosures, appearance

    func test09_More_about_disclosures_and_darkMode() {
        let more = app.buttons["More"].firstMatch
        XCTAssertTrue(more.waitForExistence(timeout: 10))
        more.tap()
        snap("More menu")
        app.buttons["About & disclosures"].tap()
        XCTAssertTrue(app.staticTexts["Inphinity"].waitForExistence(timeout: 10))
        snap("About")
        app.buttons["Disclosures"].firstMatch.tap()
        XCTAssertTrue(anyText(containing: "not available to US persons").waitForExistence(timeout: 10))
        XCTAssertTrue(anyText(containing: "no ownership, voting, dividend").exists || anyText(containing: "shareholder rights").exists)
        snap("Disclosures")
        back()
        app.buttons["Done"].tap()

        let toggle = app.buttons["Switch to dark"].firstMatch
        if toggle.waitForExistence(timeout: 5) {
            toggle.tap(); sleep(1)
            snap("Indexes · dark mode")
            app.buttons["Switch to light"].firstMatch.tap()
        }
    }

    // MARK: - Helpers

    /// Scrolls the list to MAG7's card and taps its "What's inside" button (the first one below the ticker).
    private func openMAG7() {
        XCTAssertTrue(app.staticTexts["One token, a whole basket."].waitForExistence(timeout: Self.wait))
        let ticker = app.staticTexts["MAG7"]
        XCTAssertTrue(scrollTo(ticker), "the MAG7 card")
        let insides = app.buttons.matching(NSPredicate(format: "label == %@", "What\u{2019}s inside")).allElementsBoundByIndex
            + app.buttons.matching(NSPredicate(format: "label == %@", "What's inside")).allElementsBoundByIndex
        let below = insides.filter { $0.frame.minY > ticker.frame.minY }.min { $0.frame.minY < $1.frame.minY }
        XCTAssertNotNil(below, "MAG7's What's inside button")
        if let b = below, !b.isHittable { app.swipeUp() }
        below?.tap()
        XCTAssertTrue(app.staticTexts["What one token holds"].waitForExistence(timeout: Self.wait), "the MAG7 page")
    }

    /// Swipes up until `element` is on screen and tappable; false after `tries` swipes.
    @discardableResult
    private func scrollTo(_ element: XCUIElement, tries: Int = 8) -> Bool {
        for _ in 0..<tries {
            if element.exists && element.isHittable { return true }
            app.swipeUp()
        }
        return element.exists && element.isHittable
    }

    private func back() {
        let b = app.navigationBars.buttons.element(boundBy: 0)
        if b.exists { b.tap() }
        sleep(1)
    }

    private func tapButton(containing text: String) {
        let b = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        let alt = app.buttons[text].firstMatch
        if alt.waitForExistence(timeout: 5) { alt.tap() } else {
            XCTAssertTrue(b.waitForExistence(timeout: 5), "a button with \(text)")
            b.tap()
        }
    }

    private func anyText(containing text: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    private func anyElement(containing text: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    private func snap(_ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }
}

extension XCUIElement {
    /// Deletes whatever the text field holds.
    func clear() {
        guard let v = value as? String, !v.isEmpty else { return }
        typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: v.count))
    }
}
