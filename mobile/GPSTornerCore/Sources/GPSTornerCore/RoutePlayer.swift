import Foundation

public struct RouteStop: Codable, Hashable, Sendable {
    /// distance along the forward path in metres
    public var atDistance: Double
    public var dwellSec: Double
    public init(atDistance: Double, dwellSec: Double) { self.atDistance = atDistance; self.dwellSec = dwellSec }
}

public struct RoutePlayerOptions: Sendable {
    public var speed: Double           // m/s
    public var accel: Double = 1       // m/s², .infinity = instant
    public var stops: [RouteStop] = []
    public var roundTrip = false
    public var loop = false
    public var reverse = false
    public init(speed: Double, accel: Double = 1, stops: [RouteStop] = [], roundTrip: Bool = false, loop: Bool = false, reverse: Bool = false) {
        self.speed = speed; self.accel = accel; self.stops = stops; self.roundTrip = roundTrip; self.loop = loop; self.reverse = reverse
    }
}

public enum RoutePhase: String, Codable, Sendable { case moving, dwelling, finished }

public struct RouteState: Sendable {
    public var position: GeoPoint
    public var bearing: Double
    public var speed: Double
    public var phase: RoutePhase
    public var totalTravelled: Double
    public var remaining: Double
    public var etaSec: Double
    public var progress: Double
    public var lap: Int
    public var dwellLeftSec: Double
}

/// Deterministic time-stepped playback with a trapezoidal speed profile (port of the desktop RoutePlayer):
/// accelerates to cruise speed and brakes in time for every stop / route end (v = √(2·a·d)).
public final class RoutePlayer {
    public let path: MeasuredPath
    private var opts: RoutePlayerOptions
    private var d = 0.0
    private var dir = 1.0
    private var v = 0.0
    private var dwellLeft = 0.0
    private var served = Set<Int>()
    private(set) public var totalTravelled = 0.0
    private(set) public var lap = 0
    private(set) public var phase: RoutePhase = .moving
    private let legsInLap: Int
    private var legIndex = 0

    public init(points: [GeoPoint], options: RoutePlayerOptions) {
        path = MeasuredPath(points)
        var o = options
        o.speed = max(0.01, o.speed)
        let len = path.length
        o.stops = o.stops.filter { $0.atDistance > 0 && $0.atDistance < len }.sorted { $0.atDistance < $1.atDistance }
        opts = o
        legsInLap = o.roundTrip ? 2 : 1
        resetPosition()
    }

    public var length: Double { path.length }

    private func resetPosition() {
        dir = opts.reverse ? -1 : 1
        d = opts.reverse ? path.length : 0
        v = 0; dwellLeft = 0; served.removeAll(); legIndex = 0
        phase = path.length == 0 ? .finished : .moving
    }

    public func restart() { resetPosition(); totalTravelled = 0; lap = 0 }
    public func setSpeed(_ ms: Double) { opts.speed = max(0.01, ms) }
    public func setLoop(_ loop: Bool) { opts.loop = loop }

    private func nextBrakePoint() -> (dist: Double, stop: Int?) {
        let end = dir == 1 ? path.length : 0
        var best = abs(end - d)
        var idx: Int?
        for (i, s) in opts.stops.enumerated() where !served.contains(i) {
            let delta = (s.atDistance - d) * dir
            if delta >= -1e-6 && delta < best { best = max(0, delta); idx = i }
        }
        return (best, idx)
    }

    @discardableResult
    public func step(_ dt: Double) -> RouteState {
        var remainingDt = max(0, dt)
        var guardCount = 0
        let maxIter = Int((remainingDt / 0.1).rounded(.up)) * 2 + 1000
        while remainingDt > 1e-9 && phase != .finished && guardCount < maxIter {
            guardCount += 1
            if phase == .dwelling {
                let use = min(dwellLeft, remainingDt)
                dwellLeft -= use; remainingDt -= use
                if dwellLeft <= 1e-9 { phase = .moving }
                continue
            }
            let (dist, stopIdx) = nextBrakePoint()
            let a = opts.accel
            let h = a.isFinite ? min(remainingDt, 0.1) : remainingDt
            let vAllowed = a.isFinite ? sqrt(2 * a * dist) : opts.speed
            let target = min(opts.speed, vAllowed)
            if a.isFinite {
                v = v < target ? min(target, v + a * h) : max(target, v - a * h * 4)
            } else { v = target }
            if v < 0.05 && dist > 1e-6 { v = min(0.05 + (a.isFinite ? a * h : 0), opts.speed) }
            var move = v * h
            if move >= dist - 1e-6 {
                move = dist
                let usedT = v > 0 ? dist / v : h
                d += move * dir; totalTravelled += move
                remainingDt -= min(h, usedT)
                if let s = stopIdx {
                    served.insert(s); v = 0
                    let dwell = opts.stops[s].dwellSec
                    if dwell > 0 { phase = .dwelling; dwellLeft = dwell }
                } else { endOfLeg() }
                continue
            }
            d += move * dir; totalTravelled += move
            remainingDt -= h
        }
        return state()
    }

    private func endOfLeg() {
        v = 0
        legIndex += 1
        if opts.roundTrip && legIndex < legsInLap { dir = -dir; served.removeAll(); return }
        lap += 1
        if opts.loop {
            legIndex = 0; served.removeAll()
            if opts.roundTrip { dir = -dir } else { d = dir == 1 ? 0 : path.length }
            return
        }
        phase = .finished
    }

    public func state() -> RouteState {
        let (p, b) = path.at(d)
        let lapLen = path.length * Double(legsInLap)
        let legDone = dir == 1 ? d : path.length - d
        let doneInLap = Double(legIndex) * path.length + legDone
        let remaining = max(0, lapLen - doneInLap)
        let pendingDwell = opts.stops.enumerated().reduce(0.0) { $0 + (served.contains($1.offset) ? 0 : $1.element.dwellSec) } + dwellLeft
        return RouteState(
            position: p,
            bearing: dir == 1 ? b : (b + 180).truncatingRemainder(dividingBy: 360),
            speed: phase == .moving ? v : 0,
            phase: phase,
            totalTravelled: totalTravelled,
            remaining: remaining,
            etaSec: phase == .finished ? 0 : remaining / opts.speed + pendingDwell,
            progress: lapLen > 0 ? min(1, doneInLap / lapLen) : 1,
            lap: lap,
            dwellLeftSec: dwellLeft)
    }

    /// Estimated duration of one lap including stops and acceleration losses.
    public func estimateLapSec() -> Double {
        let stops = Double(opts.stops.count * legsInLap)
        let dwell = opts.stops.reduce(0) { $0 + $1.dwellSec } * Double(legsInLap)
        let accelPenalty = opts.accel.isFinite ? (opts.speed / opts.accel) * (stops + Double(legsInLap)) : 0
        return path.length * Double(legsInLap) / opts.speed + dwell + accelPenalty
    }
}

public enum RouteMath {
    /// Cruise speed needed to finish `lengthM` in `totalSec` (ignoring acceleration).
    public static func speedForDuration(lengthM: Double, totalSec: Double, dwellSec: Double = 0) -> Double? {
        let moving = totalSec - dwellSec
        return moving > 0 ? lengthM / moving : nil
    }
}
