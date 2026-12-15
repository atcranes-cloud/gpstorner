import Foundation

public enum WalkArea: Codable, Hashable, Sendable {
    case circle(center: GeoPoint, radius: Double)
    case polygon([GeoPoint])

    public func contains(_ p: GeoPoint) -> Bool {
        switch self {
        case let .circle(c, r): Geo.distance(c, p) <= r + 1e-6
        case let .polygon(ring): Geo.pointInPolygon(p, ring)
        }
    }
}

/// Mulberry32 – tiny seeded PRNG so walks are reproducible in tests.
public struct SeededRandom: RandomNumberGenerator {
    private var t: UInt32
    public init(seed: UInt32) { t = seed }
    public mutating func nextUnit() -> Double {
        t = t &+ 0x6D2B_79F5
        var r = (t ^ (t >> 15)) &* (1 | t)
        r ^= r &+ ((r ^ (r >> 7)) &* (61 | r))
        return Double(r ^ (r >> 14)) / 4_294_967_296
    }
    public mutating func next() -> UInt64 { UInt64(nextUnit() * Double(UInt64.max >> 11)) << 11 }
}

/// Random walk confined to a circle or polygon; never leaves the area (port of desktop WalkAround).
public final class WalkAround {
    public let area: WalkArea
    public private(set) var position: GeoPoint
    public private(set) var heading = 0.0
    public private(set) var elapsed = 0.0
    public private(set) var travelled = 0.0
    public private(set) var finished = false
    public var speed: Double
    public let durationSec: Double?
    public let pauseAtWaypointSec: Double
    private var target: GeoPoint
    private var rng: SeededRandom
    private var waitLeft = 0.0

    public init(area: WalkArea, start: GeoPoint?, speed: Double, durationSec: Double? = nil, pauseAtWaypointSec: Double = 0, seed: UInt32 = UInt32.random(in: 1...UInt32.max)) {
        self.area = area; self.speed = speed; self.durationSec = durationSec; self.pauseAtWaypointSec = pauseAtWaypointSec
        rng = SeededRandom(seed: seed)
        let s: GeoPoint
        if let st = start, area.contains(st) { s = st } else { s = WalkAround.randomPoint(area, &rng) }
        position = s
        target = s
        target = pickTarget()
    }

    static func randomPoint(_ area: WalkArea, _ rng: inout SeededRandom) -> GeoPoint {
        switch area {
        case let .circle(c, r):
            return Geo.destination(c, bearing: rng.nextUnit() * 360, distance: r * sqrt(rng.nextUnit()) * 0.98)
        case let .polygon(ring):
            let lats = ring.map(\.lat), lngs = ring.map(\.lng)
            let (a, b, c, d) = (lats.min() ?? 0, lats.max() ?? 0, lngs.min() ?? 0, lngs.max() ?? 0)
            for _ in 0..<1000 {
                let p = GeoPoint(lat: a + (b - a) * rng.nextUnit(), lng: c + (d - c) * rng.nextUnit())
                if Geo.pointInPolygon(p, ring) { return p }
            }
            return ring.first ?? GeoPoint(lat: 0, lng: 0)
        }
    }

    public static func segmentInside(_ a: GeoPoint, _ b: GeoPoint, _ area: WalkArea) -> Bool {
        let n = max(2, Int((Geo.distance(a, b) / 2).rounded(.up)))
        for i in 0...n {
            let f = Double(i) / Double(n)
            if !area.contains(GeoPoint(lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f)) { return false }
        }
        return true
    }

    private func pickTarget() -> GeoPoint {
        for _ in 0..<200 {
            let p = WalkAround.randomPoint(area, &rng)
            if WalkAround.segmentInside(position, p, area) { return p }
        }
        return position
    }

    @discardableResult
    public func step(_ dtIn: Double) -> (position: GeoPoint, heading: Double, speed: Double) {
        guard !finished else { return (position, heading, 0) }
        var dt = dtIn
        if let dur = durationSec, elapsed + dt >= dur { dt = max(0, dur - elapsed); finished = true }
        elapsed += dt
        var budget = dt
        var g = 0
        while budget > 1e-9 && g < 100 {
            g += 1
            if waitLeft > 0 { let w = min(waitLeft, budget); waitLeft -= w; budget -= w; continue }
            let d = Geo.distance(position, target)
            let can = speed * budget
            if can >= d {
                position = target; travelled += d
                budget -= speed > 0 ? d / speed : budget
                target = pickTarget()
                waitLeft = pauseAtWaypointSec
            } else {
                heading = Geo.bearing(position, target)
                let f = can / d
                position = GeoPoint(lat: position.lat + (target.lat - position.lat) * f, lng: position.lng + (target.lng - position.lng) * f)
                travelled += can; budget = 0
            }
        }
        return (position, heading, finished || waitLeft > 0 ? 0 : speed)
    }
}
