import SwiftUI
import Observation

/// User preferences, persisted in UserDefaults. Nothing here ever leaves the device.
@Observable
@MainActor
final class AppSettings {
    nonisolated(unsafe) static var storeError: String?

    private let d = UserDefaults.standard

    var haptics: Bool { didSet { d.set(haptics, forKey: "haptics") } }
    var liveActivities: Bool { didSet { d.set(liveActivities, forKey: "liveActivities") } }
    /// Keep the app alive in the background with low-accuracy location updates while a device simulation runs.
    var backgroundKeepAlive: Bool { didSet { d.set(backgroundKeepAlive, forKey: "backgroundKeepAlive") } }
    var flightTimeScale: Double { didSet { d.set(flightTimeScale, forKey: "flightTimeScale") } }
    var walkAroundRadius: Double { didSet { d.set(walkAroundRadius, forKey: "walkAroundRadius") } }
    var showRealLocation: Bool { didSet { d.set(showRealLocation, forKey: "showRealLocation") } }
    var mapStyle3D: Bool { didSet { d.set(mapStyle3D, forKey: "mapStyle3D") } }

    init() {
        d.register(defaults: ["haptics": true, "liveActivities": true, "backgroundKeepAlive": true, "flightTimeScale": 1.0,
                              "walkAroundRadius": 200.0, "showRealLocation": true, "mapStyle3D": true])
        haptics = d.bool(forKey: "haptics")
        liveActivities = d.bool(forKey: "liveActivities")
        backgroundKeepAlive = d.bool(forKey: "backgroundKeepAlive")
        flightTimeScale = d.double(forKey: "flightTimeScale")
        walkAroundRadius = d.double(forKey: "walkAroundRadius")
        showRealLocation = d.bool(forKey: "showRealLocation")
        mapStyle3D = d.bool(forKey: "mapStyle3D")
    }
}
