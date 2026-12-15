import Foundation

/// Small status snapshot shared with the widget through the App Group (if the signing team supports it).
struct SharedSnapshot: Codable, Equatable {
    var active: Bool
    var modeTitle: String
    var modeSymbol: String
    var output: String      // app | sent | verified
    var lat: Double?
    var lng: Double?
    var placeName: String?
    var startedAt: Date?
    var updatedAt: Date

    static let empty = SharedSnapshot(active: false, modeTitle: "Neaktivní", modeSymbol: "location.slash", output: "app", lat: nil, lng: nil, placeName: nil, startedAt: nil, updatedAt: .distantPast)

    static var appGroupID: String? {
        (Bundle.main.object(forInfoDictionaryKey: "GPSTornerAppGroup") as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    static var defaults: UserDefaults? { appGroupID.flatMap { UserDefaults(suiteName: $0) } }

    static func load() -> SharedSnapshot {
        guard let d = defaults?.data(forKey: "snapshot"), let s = try? JSONDecoder().decode(SharedSnapshot.self, from: d) else { return .empty }
        return s
    }

    func save() {
        guard let d = try? JSONEncoder().encode(self) else { return }
        SharedSnapshot.defaults?.set(d, forKey: "snapshot")
    }
}

extension SharedSnapshot {
    /// The running app rewrites the snapshot every 30 s; older than this means GPSTorner is closed or suspended.
    static let maxAge: TimeInterval = 120

    func expiredIfOld(now: Date = .now) -> SharedSnapshot {
        guard active, now.timeIntervalSince(updatedAt) > SharedSnapshot.maxAge else { return self }
        var s = self; s.active = false; s.output = "app"; return s
    }
}
