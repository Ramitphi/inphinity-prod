// swift-tools-version:5.10
// InphinityKit: the app's models, API client, formatters and NAV / P&L / Feed maths. No UIKit or SwiftUI, so it
// builds and tests on macOS and Linux (`swift test`), and the app and the widget extension both link it.
import PackageDescription

let package = Package(
    name: "InphinityKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "InphinityKit", targets: ["InphinityKit"]),
    ],
    targets: [
        .target(
            name: "InphinityKit",
            swiftSettings: [.enableExperimentalFeature("StrictConcurrency")]
        ),
        .testTarget(
            name: "InphinityKitTests",
            dependencies: ["InphinityKit"],
            resources: [.copy("Fixtures")]
        ),
    ]
)
