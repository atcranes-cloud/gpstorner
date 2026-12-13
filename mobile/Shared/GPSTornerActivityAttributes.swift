import ActivityKit
import Foundation

/// Live Activity / Dynamic Island payload. Contains only what the lock screen shows – never history.
struct GPSTornerActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var modeTitle: String
        var modeSymbol: String
        var status: String
        var speedKmh: Double
        var travelledM: Double
        var lat: Double
        var lng: Double
        var progress: Double?
        /// "app" = only inside GPSTorner, "sent" = sent to iOS, not yet verified, "verified" = iOS reports it
        var output: String
    }

    var startedAt: Date
}

extension GPSTornerActivityAttributes.ContentState {
    var outputLabel: String {
        switch output {
        case "verified": "Poloha iPhonu změněna · ověřeno"
        case "sent": "Odesláno do iOS · ověřuji"
        default: "Jen v aplikaci"
        }
    }
}
