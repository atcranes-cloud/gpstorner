import Foundation
import SwiftData
import GPSTornerCore

@Model
final class Place {
    var name: String
    var lat: Double
    var lng: Double
    var isFavorite: Bool
    var note: String
    var createdAt: Date

    init(name: String, point: GeoPoint, isFavorite: Bool = false, note: String = "") {
        self.name = name; lat = point.lat; lng = point.lng; self.isFavorite = isFavorite; self.note = note; createdAt = .now
    }

    var point: GeoPoint { GeoPoint(lat: lat, lng: lng) }
}

/// A stop of a multi-stop route as the user entered it.
struct RouteWaypoint: Codable, Hashable, Identifiable {
    var id = UUID()
    var name: String
    var point: GeoPoint
    var dwellSec: Double = 0
}

@Model
final class SavedRoute {
    var name: String
    var modeRaw: String
    var speedKmh: Double
    var loop: Bool
    var roundTrip: Bool
    var followRoads: Bool
    var waypointsData: Data
    /// road geometry computed when saved (or imported from GPX)
    var geometryData: Data
    var scheduleData: Data?
    var createdAt: Date
    var lastRunAt: Date?

    init(name: String, mode: SimulationMode, speedKmh: Double, waypoints: [RouteWaypoint], geometry: [GeoPoint], loop: Bool = false, roundTrip: Bool = false, followRoads: Bool = true) {
        self.name = name; modeRaw = mode.rawValue; self.speedKmh = speedKmh; self.loop = loop; self.roundTrip = roundTrip; self.followRoads = followRoads
        waypointsData = (try? JSONEncoder().encode(waypoints)) ?? Data()
        geometryData = (try? JSONEncoder().encode(geometry)) ?? Data()
        createdAt = .now
    }

    var mode: SimulationMode { SimulationMode(rawValue: modeRaw) ?? .driving }

    var waypoints: [RouteWaypoint] {
        get { (try? JSONDecoder().decode([RouteWaypoint].self, from: waypointsData)) ?? [] }
        set { waypointsData = (try? JSONEncoder().encode(newValue)) ?? Data() }
    }

    var geometry: [GeoPoint] {
        get { (try? JSONDecoder().decode([GeoPoint].self, from: geometryData)) ?? [] }
        set { geometryData = (try? JSONEncoder().encode(newValue)) ?? Data() }
    }

    var schedule: RouteSchedule? {
        get { scheduleData.flatMap { try? JSONDecoder().decode(RouteSchedule.self, from: $0) } }
        set { scheduleData = newValue.flatMap { try? JSONEncoder().encode($0) } }
    }

    var length: Double { Geo.polylineLength(geometry) }

    /// Stops placed at the geometry vertex closest to each intermediate waypoint.
    var stops: [RouteStop] {
        let g = geometry
        guard g.count > 1 else { return [] }
        let path = MeasuredPath(g)
        return waypoints.dropFirst().dropLast().compactMap { w in
            w.dwellSec > 0 ? RouteStop(atDistance: path.distanceOfClosestVertex(to: w.point), dwellSec: w.dwellSec) : nil
        }
    }
}

@Model
final class HistoryItem {
    var title: String
    var lat: Double
    var lng: Double
    var modeRaw: String
    var date: Date
    var distance: Double
    var duration: Double

    init(title: String, point: GeoPoint, mode: SimulationMode, distance: Double = 0, duration: Double = 0) {
        self.title = title; lat = point.lat; lng = point.lng; modeRaw = mode.rawValue; date = .now; self.distance = distance; self.duration = duration
    }

    var point: GeoPoint { GeoPoint(lat: lat, lng: lng) }
    var mode: SimulationMode { SimulationMode(rawValue: modeRaw) ?? .teleport }
}
