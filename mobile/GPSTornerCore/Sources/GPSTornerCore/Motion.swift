import Foundation

/// Every movement mode GPSTorner offers (same set as the desktop app).
public enum SimulationMode: String, Codable, CaseIterable, Sendable, Identifiable {
    case teleport, walking, running, cycling, driving, flight, joystick, walkAround, route
    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .teleport: "Teleport"
        case .walking: "Chůze"
        case .running: "Běh"
        case .cycling: "Kolo"
        case .driving: "Auto"
        case .flight: "Let"
        case .joystick: "Joystick"
        case .walkAround: "Procházka v oblasti"
        case .route: "Trasa"
        }
    }

    public var symbol: String {
        switch self {
        case .teleport: "location.fill"
        case .walking: "figure.walk"
        case .running: "figure.run"
        case .cycling: "bicycle"
        case .driving: "car.fill"
        case .flight: "airplane"
        case .joystick: "gamecontroller.fill"
        case .walkAround: "point.bottomleft.forward.to.arrow.triangle.scurvepath.fill"
        case .route: "point.topleft.down.to.point.bottomright.curvepath.fill"
        }
    }

    /// Default cruise speed (km/h) and acceleration (m/s²) – identical to the desktop engine profiles.
    public var defaultSpeedKmh: Double {
        switch self {
        case .walking, .walkAround, .joystick: 5
        case .running: 10
        case .cycling: 24
        case .driving, .route: 50
        case .flight: 850
        case .teleport: 0
        }
    }

    public var acceleration: Double {
        switch self {
        case .walking, .walkAround, .joystick: 0.5
        case .running: 0.8
        case .cycling: 0.6
        case .driving, .route: 2.0
        case .flight: 1.5
        case .teleport: .infinity
        }
    }

    /// Modes that follow a road/footpath geometry from a routing service.
    public var routing: RoutingProfile? {
        switch self {
        case .walking, .running: .foot
        case .cycling: .bike
        case .driving: .car
        default: nil
        }
    }
}

public enum RoutingProfile: String, Codable, Sendable { case foot, bike, car }

public extension Double {
    var kmhToMs: Double { self / 3.6 }
    var msToKmh: Double { self * 3.6 }
}
