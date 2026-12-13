import Foundation

/// One tick of a running simulation.
public struct SimulationSample: Sendable, Equatable {
    public var position: GeoPoint
    public var heading: Double
    public var speed: Double          // m/s
    public var travelled: Double      // m since start
    public var remaining: Double?     // m, when known
    public var etaSec: Double?
    public var progress: Double?      // 0…1, when known
    public var altitudeM: Double?
    public var status: String         // short human status, Czech
    public var finished: Bool
}

/// The movement source behind a simulation.
public enum SimulationPlan {
    case teleport(GeoPoint)
    case route(points: [GeoPoint], options: RoutePlayerOptions)
    case flight(FlightPlan, timeScale: Double)
    case joystick(JoystickController)
    case walkAround(WalkAround)
}

/// Drives any `SimulationPlan` with a monotonic clock. UI-agnostic and deterministic for tests.
public final class SimulationEngine {
    public let mode: SimulationMode
    public let plan: SimulationPlan
    public private(set) var elapsed = 0.0
    private var route: RoutePlayer?
    public private(set) var last: SimulationSample

    public init(mode: SimulationMode, plan: SimulationPlan) {
        self.mode = mode
        self.plan = plan
        switch plan {
        case let .teleport(p):
            last = SimulationSample(position: p, heading: 0, speed: 0, travelled: 0, remaining: nil, etaSec: nil, progress: nil, altitudeM: nil, status: "Na místě", finished: false)
        case let .route(points, options):
            let rp = RoutePlayer(points: points, options: options)
            route = rp
            let s = rp.state()
            last = SimulationSample(position: s.position, heading: s.bearing, speed: 0, travelled: 0, remaining: s.remaining, etaSec: s.etaSec, progress: 0, altitudeM: nil, status: "Start", finished: false)
        case let .flight(fp, _):
            let s = fp.at(0)
            last = SimulationSample(position: s.position, heading: s.bearing, speed: 0, travelled: 0, remaining: fp.distanceM, etaSec: fp.durationSec, progress: 0, altitudeM: s.altitudeM, status: s.phase.title, finished: false)
        case let .joystick(j):
            last = SimulationSample(position: j.position, heading: j.heading, speed: 0, travelled: 0, remaining: nil, etaSec: nil, progress: nil, altitudeM: nil, status: "Joystick", finished: false)
        case let .walkAround(w):
            last = SimulationSample(position: w.position, heading: w.heading, speed: 0, travelled: 0, remaining: nil, etaSec: nil, progress: nil, altitudeM: nil, status: "Procházka", finished: false)
        }
    }

    /// The polyline to draw (route / flight arc).
    public var drawablePath: [GeoPoint] {
        switch plan {
        case let .route(points, _): points
        case let .flight(fp, _): Geo.greatCirclePath(fp.from, fp.to)
        default: []
        }
    }

    public func setSpeed(_ ms: Double) {
        route?.setSpeed(ms)
        if case let .joystick(j) = plan { j.maxSpeed = ms }
        if case let .walkAround(w) = plan { w.speed = ms }
    }

    @discardableResult
    public func step(_ dt: Double) -> SimulationSample {
        let dt = max(0, min(dt, 3600))
        elapsed += dt
        switch plan {
        case .teleport:
            break
        case .route:
            guard let rp = route else { break }
            let s = rp.step(dt)
            let status: String = switch s.phase {
            case .moving: "Jede"
            case .dwelling: String(format: "Zastávka (%.0f s)", s.dwellLeftSec)
            case .finished: "Cíl"
            }
            last = SimulationSample(position: s.position, heading: s.bearing, speed: s.speed, travelled: s.totalTravelled, remaining: s.remaining, etaSec: s.etaSec, progress: s.progress, altitudeM: nil, status: status, finished: s.phase == .finished)
        case let .flight(fp, scale):
            let s = fp.at(elapsed * max(1, scale))
            last = SimulationSample(position: s.position, heading: s.bearing, speed: s.speedMs * max(1, scale), travelled: s.distanceDone, remaining: fp.distanceM - s.distanceDone, etaSec: s.remainingSec / max(1, scale), progress: s.progress, altitudeM: s.altitudeM, status: s.phase.title, finished: s.phase == .arrived)
        case let .joystick(j):
            let s = j.step(dt)
            last = SimulationSample(position: s.position, heading: s.heading, speed: s.speed, travelled: j.travelled, remaining: nil, etaSec: nil, progress: nil, altitudeM: nil, status: s.speed > 0 ? "Pohyb" : "Stojí", finished: false)
        case let .walkAround(w):
            let s = w.step(dt)
            last = SimulationSample(position: s.position, heading: s.heading, speed: s.speed, travelled: w.travelled, remaining: nil, etaSec: w.durationSec.map { max(0, $0 - w.elapsed) }, progress: w.durationSec.map { min(1, w.elapsed / $0) }, altitudeM: nil, status: w.finished ? "Hotovo" : "Procházka", finished: w.finished)
        }
        return last
    }
}
