import MapKit
import GPSTornerCore

/// Road geometry via Apple Maps (MKDirections) – free, no API key, runs on-device with internet.
enum Routing {
    struct Result { var points: [GeoPoint]; var followsRoads: Bool; var note: String? }

    static func route(from a: GeoPoint, to b: GeoPoint, mode: SimulationMode) async -> Result {
        guard let profile = mode.routing else { return Result(points: [a, b], followsRoads: false, note: nil) }
        let req = MKDirections.Request()
        req.source = MKMapItem(placemark: MKPlacemark(coordinate: a.clCoordinate))
        req.destination = MKMapItem(placemark: MKPlacemark(coordinate: b.clCoordinate))
        // Apple Maps has no public cycling directions for every region; cycling uses walking paths.
        req.transportType = profile == .car ? .automobile : .walking
        do {
            let res = try await MKDirections(request: req).calculate()
            guard let r = res.routes.first else { throw MKError(.directionsNotFound) }
            let poly = r.polyline
            var pts = [CLLocationCoordinate2D](repeating: kCLLocationCoordinate2DInvalid, count: poly.pointCount)
            poly.getCoordinates(&pts, range: NSRange(location: 0, length: poly.pointCount))
            let geo = pts.map { GeoPoint(lat: $0.latitude, lng: $0.longitude) }
            return Result(points: geo.count >= 2 ? geo : [a, b], followsRoads: true,
                          note: profile == .bike ? "Kolo používá pěší trasy Apple Maps." : nil)
        } catch {
            return Result(points: [a, b], followsRoads: false, note: "Trasu po silnici se nepodařilo najít (\(error.localizedDescription)). Použita přímá čára.")
        }
    }

    /// Multi-stop: concatenates legs between consecutive waypoints.
    static func route(through waypoints: [GeoPoint], mode: SimulationMode, followRoads: Bool) async -> Result {
        guard waypoints.count >= 2 else { return Result(points: waypoints, followsRoads: false, note: nil) }
        guard followRoads, mode.routing != nil else { return Result(points: waypoints, followsRoads: false, note: nil) }
        var all: [GeoPoint] = []
        var notes: [String] = []
        var roads = true
        for (a, b) in zip(waypoints, waypoints.dropFirst()) {
            let leg = await route(from: a, to: b, mode: mode)
            roads = roads && leg.followsRoads
            if let n = leg.note, !notes.contains(n) { notes.append(n) }
            all.append(contentsOf: all.isEmpty ? leg.points : Array(leg.points.dropFirst()))
        }
        return Result(points: all, followsRoads: roads, note: notes.isEmpty ? nil : notes.joined(separator: " "))
    }
}

extension GeoPoint {
    var clCoordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: lat, longitude: lng) }
    init(_ c: CLLocationCoordinate2D) { self.init(lat: c.latitude, lng: c.longitude) }
}
