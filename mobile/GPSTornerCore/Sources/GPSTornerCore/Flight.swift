import Foundation

public struct Airport: Codable, Hashable, Sendable, Identifiable {
    public var iata: String
    public var icao: String?
    public var name: String
    public var city: String?
    public var country: String
    public var lat: Double
    public var lng: Double
    public var elevationM: Double?
    public var id: String { iata }
    public var point: GeoPoint { GeoPoint(lat: lat, lng: lng) }

    public init(iata: String, icao: String? = nil, name: String, city: String? = nil, country: String, lat: Double, lng: Double, elevationM: Double? = nil) {
        self.iata = iata; self.icao = icao; self.name = name; self.city = city; self.country = country; self.lat = lat; self.lng = lng; self.elevationM = elevationM
    }

    /// Decodes the bundled OurAirports subset: rows `[iata, icao, name, city, country, lat, lng, elev]`.
    public static func decodeRows(_ data: Data) throws -> [Airport] {
        guard let rows = try JSONSerialization.jsonObject(with: data) as? [[Any]] else { return [] }
        return rows.compactMap { r in
            guard r.count >= 7, let iata = r[0] as? String, let name = r[2] as? String,
                  let lat = (r[5] as? NSNumber)?.doubleValue, let lng = (r[6] as? NSNumber)?.doubleValue else { return nil }
            return Airport(iata: iata, icao: r[1] as? String, name: name, city: r[3] as? String, country: (r[4] as? String) ?? "",
                           lat: lat, lng: lng, elevationM: r.count > 7 ? (r[7] as? NSNumber)?.doubleValue : nil)
        }
    }

    public static func search(_ list: [Airport], query: String, limit: Int = 12) -> [Airport] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return [] }
        var scored: [(Airport, Int)] = []
        for a in list {
            let city = a.city?.lowercased() ?? ""
            var s = 0
            if a.iata.lowercased() == q { s = 100 }
            else if a.icao?.lowercased() == q { s = 90 }
            else if a.iata.lowercased().hasPrefix(q) { s = 60 }
            else if city.hasPrefix(q) { s = 50 }
            else if a.name.lowercased().contains(q) { s = 40 }
            else if city.contains(q) { s = 30 }
            if s > 0 { scored.append((a, s)) }
        }
        return scored.sorted { $0.1 != $1.1 ? $0.1 > $1.1 : $0.0.name < $1.0.name }.prefix(limit).map(\.0)
    }
}

public enum FlightPhase: String, Codable, Sendable {
    case takeoff, climb, cruise, descent, landing, arrived
    public var title: String {
        switch self {
        case .takeoff: "Vzlet"
        case .climb: "Stoupání"
        case .cruise: "Cestovní let"
        case .descent: "Klesání"
        case .landing: "Přistání"
        case .arrived: "Přistáno"
        }
    }
}

/// Physically plausible flight along the great circle (port of the desktop FlightPlan).
public struct FlightPlan: Sendable {
    struct Segment: Sendable { var phase: FlightPhase; var t0, t1, d0, d1, a0, a1: Double }

    public let from: GeoPoint, to: GeoPoint
    public let distanceM: Double
    public let durationSec: Double
    public let cruiseAltitudeM: Double
    let segments: [Segment]
    let elevTo: Double

    public enum PlanError: Error { case tooShort }

    public init(from: GeoPoint, to: GeoPoint, elevFrom: Double = 0, elevTo: Double = 0, cruiseSpeedKmh: Double = 850, cruiseAltitudeM: Double = 11_000) throws {
        let D = Geo.distance(from, to)
        guard D >= 5_000 else { throw PlanError.tooShort }
        self.from = from; self.to = to; distanceM = D; self.elevTo = elevTo
        let cruiseV = cruiseSpeedKmh / 3.6
        let roll = 2_000.0, rollV = 280 / 3.6 / 2
        let climbV = 450 / 3.6, climbRate = 12.0
        let descV = 500 / 3.6, descRate = 9.0
        let approach = 15_000.0, approachV = 270 / 3.6, landRoll = 1_500.0, landV = 130 / 3.6 / 2
        let approachAlt = 900.0
        let air = D - roll - landRoll - approach
        var alt = cruiseAltitudeM
        func horiz(_ a: Double) -> Double { (a - elevFrom) / climbRate * climbV + (a - approachAlt - elevTo) / descRate * descV }
        while alt > 1500 && horiz(alt) > air * 0.9 { alt -= 250 }
        alt = max(alt, 1500)
        self.cruiseAltitudeM = alt
        let climbDist = max(0, min(air * 0.45, (alt - elevFrom) / climbRate * climbV))
        let descDist = max(0, min(air * 0.45, (alt - approachAlt - elevTo) / descRate * descV))
        let cruiseDist = max(0, air - climbDist - descDist)
        var segs: [Segment] = []
        var t = 0.0, d = 0.0
        func push(_ p: FlightPhase, _ dist: Double, _ v: Double, _ a0: Double, _ a1: Double) {
            let dur = dist / v
            segs.append(Segment(phase: p, t0: t, t1: t + dur, d0: d, d1: d + dist, a0: a0, a1: a1))
            t += dur; d += dist
        }
        push(.takeoff, roll, rollV, elevFrom, elevFrom)
        push(.climb, climbDist, climbV, elevFrom, alt)
        push(.cruise, cruiseDist, cruiseV, alt, alt)
        push(.descent, descDist, descV, alt, elevTo + approachAlt)
        push(.landing, approach + landRoll, (approach * approachV + landRoll * landV) / (approach + landRoll), elevTo + approachAlt, elevTo)
        segs[segs.count - 1].d1 = D
        segments = segs.filter { $0.t1 > $0.t0 }
        durationSec = t
    }

    public struct Sample: Sendable {
        public var position: GeoPoint
        public var altitudeM: Double
        public var speedMs: Double
        public var phase: FlightPhase
        public var progress: Double
        public var distanceDone: Double
        public var bearing: Double
        public var remainingSec: Double
    }

    public func at(_ tSec: Double) -> Sample {
        let t = max(0, tSec)
        if t >= durationSec {
            return Sample(position: to, altitudeM: elevTo, speedMs: 0, phase: .arrived, progress: 1, distanceDone: distanceM, bearing: Geo.bearing(from, to), remainingSec: 0)
        }
        let seg = segments.first { t >= $0.t0 && t < $0.t1 } ?? segments[segments.count - 1]
        let f = (t - seg.t0) / (seg.t1 - seg.t0)
        let dist = seg.d0 + (seg.d1 - seg.d0) * f
        var alt = seg.a0 + (seg.a1 - seg.a0) * f
        if seg.phase == .landing {
            let glide = 15_000 / (seg.d1 - seg.d0)
            alt = f < glide ? seg.a0 + (seg.a1 - seg.a0) * (f / glide) : seg.a1
        }
        let pos = Geo.interpolateGreatCircle(from, to, dist / distanceM)
        let ahead = Geo.interpolateGreatCircle(from, to, min(1, dist / distanceM + 1e-4))
        return Sample(position: pos, altitudeM: alt, speedMs: (seg.d1 - seg.d0) / (seg.t1 - seg.t0), phase: seg.phase,
                      progress: dist / distanceM, distanceDone: dist, bearing: Geo.bearing(pos, ahead), remainingSec: durationSec - t)
    }
}
