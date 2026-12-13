import Foundation

/// A WGS-84 coordinate. Kept independent of CoreLocation so the core runs anywhere (tests, widgets).
public struct GeoPoint: Codable, Hashable, Sendable {
    public var lat: Double
    public var lng: Double
    public init(lat: Double, lng: Double) { self.lat = lat; self.lng = lng }

    public var isValid: Bool { lat.isFinite && lng.isFinite && abs(lat) <= 90 && abs(lng) <= 180 }
}

public enum Geo {
    public static let earthRadius = 6_371_008.8

    @inlinable static func rad(_ d: Double) -> Double { d * .pi / 180 }
    @inlinable static func deg(_ r: Double) -> Double { r * 180 / .pi }

    public static func normalizeLng(_ lng: Double) -> Double {
        var l = (lng + 180).truncatingRemainder(dividingBy: 360)
        if l < 0 { l += 360 }
        return l - 180
    }

    public static func clampLat(_ lat: Double) -> Double { min(90, max(-90, lat)) }

    /// Haversine distance in metres.
    public static func distance(_ a: GeoPoint, _ b: GeoPoint) -> Double {
        let dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng)
        let s = pow(sin(dLat / 2), 2) + cos(rad(a.lat)) * cos(rad(b.lat)) * pow(sin(dLng / 2), 2)
        return 2 * earthRadius * asin(min(1, sqrt(s)))
    }

    /// Initial bearing a→b in degrees 0..360 clockwise from true north.
    public static func bearing(_ a: GeoPoint, _ b: GeoPoint) -> Double {
        let p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lng - a.lng)
        let y = sin(dl) * cos(p2)
        let x = cos(p1) * sin(p2) - sin(p1) * cos(p2) * cos(dl)
        return (deg(atan2(y, x)) + 360).truncatingRemainder(dividingBy: 360)
    }

    /// Point reached from `p` travelling `dist` metres on bearing `brg`.
    public static func destination(_ p: GeoPoint, bearing brg: Double, distance dist: Double) -> GeoPoint {
        let d = dist / earthRadius, t = rad(brg), p1 = rad(p.lat), l1 = rad(p.lng)
        let p2 = asin(sin(p1) * cos(d) + cos(p1) * sin(d) * cos(t))
        let l2 = l1 + atan2(sin(t) * sin(d) * cos(p1), cos(d) - sin(p1) * sin(p2))
        return GeoPoint(lat: clampLat(deg(p2)), lng: normalizeLng(deg(l2)))
    }

    /// Point at fraction f along the great circle a→b.
    public static func interpolateGreatCircle(_ a: GeoPoint, _ b: GeoPoint, _ f: Double) -> GeoPoint {
        let p1 = rad(a.lat), l1 = rad(a.lng), p2 = rad(b.lat), l2 = rad(b.lng)
        let d = distance(a, b) / earthRadius
        if d < 1e-12 { return a }
        let A = sin((1 - f) * d) / sin(d), B = sin(f * d) / sin(d)
        let x = A * cos(p1) * cos(l1) + B * cos(p2) * cos(l2)
        let y = A * cos(p1) * sin(l1) + B * cos(p2) * sin(l2)
        let z = A * sin(p1) + B * sin(p2)
        return GeoPoint(lat: deg(atan2(z, sqrt(x * x + y * y))), lng: normalizeLng(deg(atan2(y, x))))
    }

    public static func greatCirclePath(_ a: GeoPoint, _ b: GeoPoint, segments: Int = 128) -> [GeoPoint] {
        (0...segments).map { interpolateGreatCircle(a, b, Double($0) / Double(segments)) }
    }

    public static func polylineLength(_ pts: [GeoPoint]) -> Double {
        guard pts.count > 1 else { return 0 }
        return zip(pts, pts.dropFirst()).reduce(0) { $0 + distance($1.0, $1.1) }
    }

    /// Ray-casting point in polygon.
    public static func pointInPolygon(_ p: GeoPoint, _ ring: [GeoPoint]) -> Bool {
        guard ring.count >= 3 else { return false }
        var inside = false
        var j = ring.count - 1
        for i in 0..<ring.count {
            let a = ring[i], b = ring[j]
            if (a.lat > p.lat) != (b.lat > p.lat),
               p.lng < (b.lng - a.lng) * (p.lat - a.lat) / (b.lat - a.lat) + a.lng { inside.toggle() }
            j = i
        }
        return inside
    }

    public static func circlePolygon(center: GeoPoint, radius: Double, steps: Int = 72) -> [GeoPoint] {
        (0...steps).map { destination(center, bearing: Double($0) * 360 / Double(steps), distance: radius) }
    }
}

/// Polyline with cumulative distances for O(log n) position lookup by travelled distance.
public struct MeasuredPath: Sendable {
    public let points: [GeoPoint]
    public let cumulative: [Double]
    public var length: Double { cumulative.last ?? 0 }

    public init(_ points: [GeoPoint]) {
        precondition(!points.isEmpty, "Path needs at least one point")
        self.points = points
        var c: [Double] = [0]
        c.reserveCapacity(points.count)
        for i in 1..<max(1, points.count) where points.count > 1 { c.append(c[i - 1] + Geo.distance(points[i - 1], points[i])) }
        self.cumulative = c
    }

    func segment(at d: Double) -> Int {
        var lo = 0, hi = cumulative.count - 1
        if d <= 0 { return 0 }
        if d >= length { return max(0, hi - 1) }
        while hi - lo > 1 {
            let mid = (lo + hi) / 2
            if cumulative[mid] <= d { lo = mid } else { hi = mid }
        }
        return lo
    }

    public func at(_ d: Double) -> (point: GeoPoint, bearing: Double) {
        guard points.count > 1 else { return (points[0], 0) }
        let x = min(length, max(0, d))
        let i = segment(at: x)
        let a = points[i], b = points[min(i + 1, points.count - 1)]
        let segLen = cumulative[min(i + 1, cumulative.count - 1)] - cumulative[i]
        let f = segLen > 0 ? (x - cumulative[i]) / segLen : 0
        let p = segLen > 50_000 ? Geo.interpolateGreatCircle(a, b, f)
                                : GeoPoint(lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f)
        return (p, segLen > 0 ? Geo.bearing(a, b) : 0)
    }

    /// Distance along the path of the vertex closest to `p` (used to place stops on a route).
    public func distanceOfClosestVertex(to p: GeoPoint) -> Double {
        var best = Double.infinity, bestD = 0.0
        for (i, v) in points.enumerated() {
            let d = Geo.distance(v, p)
            if d < best { best = d; bestD = cumulative[i] }
        }
        return bestD
    }
}

public enum CoordinateParser {
    /// Parses "50.0875, 14.4213", "50.0875 14.4213", "N 50.0875 E 14.4213", "50°5'15\"N 14°25'17\"E".
    public static func parse(_ input: String) -> GeoPoint? {
        var s = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty, s.count <= 100 else { return nil }
        s = s.replacingOccurrences(of: ";", with: " ")
        if s.contains(where: { "°'′\"″".contains($0) }) { return parseDMS(s) }
        s = s.replacingOccurrences(of: ",", with: " ")
        let tokens = s.split(whereSeparator: { $0 == " " || $0 == "\t" }).map(String.init)
        var nums: [Double] = []
        var latSign = 1.0, lngSign = 1.0
        for t in tokens {
            let up = t.uppercased()
            if up == "N" { continue }
            if up == "S" { latSign = -1; continue }
            if up == "E" { continue }
            if up == "W" { lngSign = -1; continue }
            var body = up
            var hemi: Character?
            if let f = body.first, "NSEW".contains(f) { hemi = f; body.removeFirst() }
            if let l = body.last, "NSEW".contains(l) { hemi = l; body.removeLast() }
            guard let v = Double(body), body.range(of: #"^-?\d+(\.\d+)?$"#, options: .regularExpression) != nil else { return nil }
            if hemi == "S" { latSign = -1 }
            if hemi == "W" { lngSign = -1 }
            nums.append(v)
        }
        guard nums.count == 2 else { return nil }
        let p = GeoPoint(lat: nums[0] * latSign, lng: nums[1] * lngSign)
        return p.isValid ? p : nil
    }

    private static func parseDMS(_ s: String) -> GeoPoint? {
        let pattern = #"(\d{1,3}(?:\.\d+)?)\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*["″]\s*)?([NSEWnsew])"#
        guard let re = try? NSRegularExpression(pattern: pattern) else { return nil }
        let ns = s as NSString
        var lat: Double?, lng: Double?
        for m in re.matches(in: s, range: NSRange(location: 0, length: ns.length)) {
            func num(_ i: Int) -> Double {
                let r = m.range(at: i)
                return r.location == NSNotFound ? 0 : Double(ns.substring(with: r)) ?? 0
            }
            let v = num(1) + num(2) / 60 + num(3) / 3600
            switch ns.substring(with: m.range(at: 4)).uppercased() {
            case "N": lat = v
            case "S": lat = -v
            case "E": lng = v
            default: lng = -v
            }
        }
        guard let la = lat, let lo = lng else { return nil }
        let p = GeoPoint(lat: la, lng: lo)
        return p.isValid ? p : nil
    }
}

public enum Format {
    public static func coordinate(_ p: GeoPoint, digits: Int = 6) -> String {
        String(format: "%.\(digits)f, %.\(digits)f", p.lat, p.lng)
    }

    public static func distance(_ m: Double) -> String {
        guard m.isFinite else { return "–" }
        if m < 1000 { return "\(Int(m.rounded())) m" }
        let km = m / 1000
        return km < 10 ? String(format: "%.2f km", km) : String(format: "%.1f km", km)
    }

    public static func duration(_ sec: Double) -> String {
        guard sec.isFinite, sec >= 0 else { return "–" }
        let s = Int(sec.rounded()), h = s / 3600, m = (s % 3600) / 60, r = s % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, r) : String(format: "%d:%02d", m, r)
    }

    public static func speed(_ ms: Double) -> String { String(format: "%.0f km/h", ms * 3.6) }
}
