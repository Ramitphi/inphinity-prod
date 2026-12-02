import Foundation

/// Where buying and creating are off, and the eligibility gate in front of Buy and Create: a port of the web's
/// `src/lib/geo.ts` and `src/lib/compliance.tsx` (DECISIONS §20). Sell and Redeem stay open everywhere.
public enum Geo {
    /// ISO 3166-1 alpha-2 codes (geo.ts `RESTRICTED_COUNTRIES`).
    public static let restrictedCountries: [String: String] = [
        "US": "the US", "PR": "the US", "GU": "the US", "VI": "the US", "AS": "the US", "MP": "the US", "UM": "the US",
        "GB": "the UK",
        "CU": "a sanctioned country", "IR": "a sanctioned country", "KP": "a sanctioned country", "SY": "a sanctioned country",
    ]
    /// Sanctioned regions inside otherwise allowed countries (ISO 3166-2 subdivisions, no country prefix).
    public static let restrictedRegions: [String: [String]] = ["UA": ["43", "40", "14", "09"]]

    /// Why buying and creating are off for this location, or nil when allowed (or unknown).
    public static func restriction(country: String?, region: String?) -> String? {
        guard let cc = country?.trimmingCharacters(in: .whitespaces).uppercased(), !cc.isEmpty else { return nil }
        if let r = restrictedCountries[cc] { return r }
        if let rg = region?.trimmingCharacters(in: .whitespaces).uppercased(), !rg.isEmpty,
           restrictedRegions[cc]?.contains(rg) == true { return "a sanctioned region" }
        return nil
    }

    /// `GET /api/geo`: the server's reading of Vercel's IP geolocation, the restriction only (no country is sent).
    public struct Answer: Codable, Equatable, Sendable {
        /// "the US", "the UK", "a sanctioned country", "a sanctioned region", or nil.
        public var blocked: String?
        /// Vercel had no country for this request.
        public var unknown: Bool
        public init(blocked: String?, unknown: Bool) { self.blocked = blocked; self.unknown = unknown }
    }

    public struct Gate: Equatable, Sendable {
        public let ok: Bool
        public let blocked: String?
        public let unknown: Bool
        public let needsAttestation: Bool
    }

    /// `entry` (Buy and Create): not restricted, and the attestation confirmed. When the location could not be read at
    /// all (offline, server error), `answer` is nil: treated as unknown, so the attestation is still required.
    /// `exit` (Sell and Redeem): always open.
    public static func gates(_ answer: Answer?, attested: Bool) -> (entry: Gate, exit: Gate) {
        let blocked = answer?.blocked
        let unknown = answer?.unknown ?? true
        return (
            Gate(ok: blocked == nil && attested, blocked: blocked, unknown: unknown, needsAttestation: blocked == nil && !attested),
            Gate(ok: true, blocked: blocked, unknown: unknown, needsAttestation: false)
        )
    }

    /// The gate for one action: Buy and Create need eligibility; Sell, Redeem and fee claims never do.
    public static func gate(for side: Trade.Side, _ g: (entry: Gate, exit: Gate)) -> Gate { side.isEntry ? g.entry : g.exit }
}

extension InphinityAPI {
    /// `GET /api/geo` (not cached: per request).
    public func geo() async throws -> Geo.Answer {
        try await get("api/geo", as: Geo.Answer.self)
    }
}

/// The eligibility wording, the same as the web's `EligibilityBox` and `ExitNotice`.
public enum Eligibility {
    public static let title = "Before you trade"
    public static let unknownNote = "We couldn't detect your location, so please confirm where you are before buying or creating."
    public static let notice = "Tokenized stocks are not available to US persons or to anyone in the US, the UK or a sanctioned country or region. They are tokens issued by a third party, not shares: index tokens give no ownership, voting or other rights in the companies in the basket. You can lose money."
    public static let attestation = "I am 18 or older, I am not a US person, I am not in the US, the UK or a sanctioned country or region, and I have read the disclosures."
    public static let blockedTitle = "Not available where you are"
    public static func blocked(_ place: String) -> String {
        "You appear to be in \(place). Buying and creating indexes are not available there; you can still browse, and sell or redeem index tokens you already hold."
    }
    public static func exitAllowed(_ place: String) -> String {
        "You appear to be in \(place). You can still sell or redeem index tokens you hold; buying and creating indexes are not available there."
    }
    /// The device key for the attestation (the web stores `inphinity.eligibility.v2` per browser).
    public static let storageKey = "inphinity.eligibility.v2"
}

/// The notice before Create opens the wallet (the web's `ApprovalNotice.tsx`, DECISIONS §43).
public enum ApprovalNoticeText {
    public static let title = "Your wallet may show a warning"
    public static func first(factoryShort: String) -> String {
        "The first step approves Bankr's IndexFactory (\(factoryShort)), the contract that creates every Inphinity index, to take your first buy. MetaMask may label it a high-risk approval."
    }
    public static func second(firstBuy: String) -> String {
        "It can take only $\(firstBuy) plus about $1.20 that Bankr locks in every new index. Inphinity checks the spender and the amount before your wallet opens, and stops if either is different."
    }
    public static let continueLabel = "Continue to wallet"
    public static let cancelLabel = "Cancel"
}
