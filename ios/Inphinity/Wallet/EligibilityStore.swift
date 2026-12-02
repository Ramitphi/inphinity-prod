import Foundation
import Observation
import InphinityKit

/// The eligibility gate in front of Buy and Create (the web's `useEligibility`, DECISIONS §20 and §47): the location
/// restriction from inphinity.trade's `GET /api/geo` (Vercel's IP geolocation; only the restriction comes back), and
/// the self-attestation, stored on this device. Sell, Redeem and fee claims never pass through it.
@MainActor
@Observable
final class EligibilityStore {
    /// The server's answer; nil until loaded, or when it couldn't be read (then the location counts as unknown).
    private(set) var answer: Geo.Answer?
    private(set) var attested: Bool
    private(set) var loaded = false
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        attested = !(defaults.string(forKey: Eligibility.storageKey) ?? "").isEmpty
    }

    var gates: (entry: Geo.Gate, exit: Geo.Gate) { Geo.gates(answer, attested: attested) }
    func gate(_ side: Trade.Side) -> Geo.Gate { Geo.gate(for: side, gates) }

    /// Asks the server once per launch (and again on pull to refresh): a phone moves.
    func load(api: InphinityAPI, force: Bool = false) async {
        if loaded && !force { return }
        answer = try? await api.geo()
        loaded = true
    }

    func confirm() {
        defaults.set(ISO8601DateFormatter().string(from: Date()), forKey: Eligibility.storageKey)
        attested = true
    }
}
