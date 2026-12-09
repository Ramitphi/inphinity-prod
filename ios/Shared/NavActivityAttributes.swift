import ActivityKit
import Foundation
import InphinityKit

/// A Live Activity that follows one index's NAV per token on the Lock Screen and in the Dynamic Island.
/// v1 is local: the app updates it while it runs (no push server yet; DECISIONS §45 has the push plan).
struct NavActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var navPerShare: Double?
        var change24h: Double?
        /// Hourly NAV for the sparkline, at most 24 values (an activity's state must stay under 4 KB).
        var spark: [Double]
        var updatedAt: Date
    }

    var address: String
    var symbol: String
    var name: String
}

extension NavActivityAttributes.ContentState {
    init(_ s: IndexSnapshot) {
        self.init(navPerShare: s.navPerShare, change24h: s.change24h,
                  spark: NavMath.downsample(s.points, to: 24).map(\.nav), updatedAt: s.asOf)
    }
}

/// The app's deep links (`inphinity://index/0x…`), opened by widget taps and the Live Activity.
enum DeepLink {
    static func index(_ address: String) -> URL { URL(string: "inphinity://index/\(address.lowercased())")! }

    /// The index address in a deep link, or nil.
    static func indexAddress(_ url: URL) -> String? {
        guard url.scheme == "inphinity", url.host == "index" else { return nil }
        return Address.normalized(url.lastPathComponent)
    }
}
