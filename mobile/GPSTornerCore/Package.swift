// swift-tools-version: 6.0
// GPSTorner Mobile – platform-independent simulation core (no UIKit/MapKit), unit-tested with `swift test`.
import PackageDescription

let package = Package(
    name: "GPSTornerCore",
    defaultLocalization: "cs",
    platforms: [.iOS(.v18), .macOS(.v14)],
    products: [.library(name: "GPSTornerCore", targets: ["GPSTornerCore"])],
    targets: [
        .target(name: "GPSTornerCore"),
        .testTarget(name: "GPSTornerCoreTests", dependencies: ["GPSTornerCore"]),
    ],
    swiftLanguageModes: [.v5]
)
