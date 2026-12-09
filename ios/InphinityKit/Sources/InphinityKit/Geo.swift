import Foundation

/// Where Inphinity does not allow buying or creating, and the eligibility gate: a port of src/lib/geo.ts.
/// The app learns its location the way the web does: inphinity.trade's middleware tags any page response with the
/// `inphinity_geo` cookie from Vercel's IP geolocation (`CC` or `CC-REGION`); the app asks for one page (HEAD) and
/// reads the cookie. Unknown location still needs the self-attestation, as on the web.
public enum Geo {
    public static let cookie = "inphinity_geo"

    /// ISO 3166-1 alpha-2 → how the notice names it.
    public static let restrictedCountries: [String: String] = [
        "US": "the US", "PR": "the US", "GU": "the US", "VI": "the US", "AS": "the US", "MP": "the US", "UM": "the US",
        "GB": "the UK",
        "CU": "a sanctioned country", "IR": "a sanctioned country", "KP": "a sanctioned country", "SY": "a sanctioned country",
    ]
    /// Crimea, Sevastopol, Donetsk and Luhansk.
    public static let restrictedRegions: [String: [String]] = ["UA": ["43", "40", "14", "09"]]

    public struct Location: Sendable, Equatable {
        public let country: String?
        public let region: String?
        public init(country: String?, region: String?) { self.country = country; self.region = region }
        public static let unknown = Location(country: nil, region: nil)
    }

    /// Why buying and creating are off here, or nil (allowed, or unknown).
    public static func restriction(country: String?, region: String?) -> String? {
        guard let cc = country?.trimmingCharacters(in: .whitespaces).uppercased(), !cc.isEmpty else { return nil }
        if let r = restrictedCountries[cc] { return r }
        if let rg = region?.trimmingCharacters(in: .whitespaces).uppercased(), !rg.isEmpty,
           restrictedRegions[cc]?.contains(rg) == true { return "a sanctioned region" }
        return nil
    }

    /// The cookie value `CC` or `CC-REGION` (percent-encoded or not).
    public static func parse(_ value: String?) -> Location {
        guard let value, !value.isEmpty else { return .unknown }
        let decoded = value.removingPercentEncoding ?? value
        let parts = decoded.split(separator: "-", omittingEmptySubsequences: false).map(String.init)
        let country = parts[0].isEmpty ? nil : parts[0]
        let region = parts.dropFirst().joined(separator: "-")
        return Location(country: country, region: region.isEmpty ? nil : region)
    }

    /// The location from a response's `Set-Cookie` header (one or several cookies, comma-joined by Foundation).
    public static func fromSetCookie(_ header: String?) -> Location {
        guard let header else { return .unknown }
        let prefix = cookie + "="
        for piece in header.components(separatedBy: CharacterSet(charactersIn: ",;")) {
            let t = piece.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix(prefix) { return parse(String(t.dropFirst(prefix.count))) }
        }
        return .unknown
    }

    /// What the visitor may do (the web's `gates`): `entry` is Buy and Create.
    public struct Gate: Sendable, Equatable {
        public let ok: Bool
        public let blocked: String?
        public let unknown: Bool
        public let needsAttestation: Bool
    }

    public static func entryGate(_ location: Location, attested: Bool) -> Gate {
        let blocked = restriction(country: location.country, region: location.region)
        let unknown = (location.country?.trimmingCharacters(in: .whitespaces) ?? "").isEmpty
        return Gate(ok: blocked == nil && attested, blocked: blocked, unknown: unknown, needsAttestation: blocked == nil && !attested)
    }

    /// The attestation's words, the web's EligibilityBox.
    public static let attestationIntro = "Tokenized stocks are not available to US persons or to anyone in the US, the UK or a sanctioned country or region. They are tokens issued by a third party, not shares: index tokens give no ownership, voting or other rights in the companies in the basket. You can lose money."
    public static let attestation = "I am 18 or older, I am not a US person, I am not in the US, the UK or a sanctioned country or region, and I have read the disclosures."
    public static let unknownNote = "We couldn't detect your location, so please confirm where you are before creating."

    public static func blockedText(_ place: String) -> String {
        "You appear to be in \(place). Creating indexes is not available there; you can still browse, and sell or redeem index tokens you already hold on inphinity.trade."
    }
}
