import ActivityKit
import Foundation
import Observation
import InphinityKit

/// Starts, refreshes and ends the "follow an index" Live Activity. v1 updates it from the app only: every minute while
/// the app is in front, and once when it comes back. Away from the app the Lock Screen keeps the last figure and
/// marks it stale after 20 minutes; iOS ends it after 8 hours at most. Push updates are a later phase (DECISIONS §45).
@MainActor
@Observable
final class LiveActivityController {
    static let refreshSeconds: UInt64 = 60
    static let staleAfter: TimeInterval = 20 * 60

    private(set) var following: Set<String> = []
    private var loop: Task<Void, Never>?

    init() {
        following = Set(Activity<NavActivityAttributes>.activities.map { $0.attributes.address.lowercased() })
    }

    /// False when the user turned Live Activities off for the app (Settings → Inphinity).
    var isAvailable: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }

    func isFollowing(_ address: String) -> Bool { following.contains(address.lowercased()) }

    func toggle(address: String, api: InphinityAPI) async {
        if isFollowing(address) { await stop(address) } else { await start(address, api: api) }
    }

    func start(_ address: String, api: InphinityAPI) async {
        guard isAvailable, let s = try? await api.snapshot(address) else { return }
        let attributes = NavActivityAttributes(address: s.address.lowercased(), symbol: s.symbol, name: s.name)
        let content = ActivityContent(state: NavActivityAttributes.ContentState(s), staleDate: Date().addingTimeInterval(Self.staleAfter))
        do {
            _ = try Activity.request(attributes: attributes, content: content, pushType: nil)
            following.insert(attributes.address)
            resume(api: api)
        } catch {
            // Too many activities, or the user turned them off since the check: nothing to show.
        }
    }

    func stop(_ address: String) async {
        for a in Activity<NavActivityAttributes>.activities where a.attributes.address == address.lowercased() {
            await a.end(nil, dismissalPolicy: .immediate)
        }
        following.remove(address.lowercased())
        if following.isEmpty { pause() }
    }

    /// Refresh now, then every minute while the app is in front.
    func resume(api: InphinityAPI) {
        following = Set(Activity<NavActivityAttributes>.activities.map { $0.attributes.address })
        guard !following.isEmpty, loop == nil else { return }
        loop = Task { [weak self] in
            while !Task.isCancelled {
                await self?.refreshAll(api: api)
                try? await Task.sleep(nanoseconds: Self.refreshSeconds * 1_000_000_000)
            }
        }
    }

    func pause() {
        loop?.cancel()
        loop = nil
    }

    private func refreshAll(api: InphinityAPI) async {
        for activity in Activity<NavActivityAttributes>.activities {
            guard let s = try? await api.snapshot(activity.attributes.address) else { continue }
            let content = ActivityContent(state: NavActivityAttributes.ContentState(s), staleDate: Date().addingTimeInterval(Self.staleAfter))
            await activity.update(content)
        }
    }
}
