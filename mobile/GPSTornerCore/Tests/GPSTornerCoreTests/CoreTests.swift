import XCTest
@testable import GPSTornerCore

final class GeoTests: XCTestCase {
    let prague = GeoPoint(lat: 50.0875, lng: 14.4213)
    let brno = GeoPoint(lat: 49.1951, lng: 16.6068)

    func testDistancePragueBrno() {
        XCTAssertEqual(Geo.distance(prague, brno), 185_000, accuracy: 3_000)
    }

    func testDestinationRoundTrip() {
        let p = Geo.destination(prague, bearing: 73, distance: 12_345)
        XCTAssertEqual(Geo.distance(prague, p), 12_345, accuracy: 0.5)
        XCTAssertEqual(Geo.bearing(prague, p), 73, accuracy: 0.2)
    }

    func testAntimeridian() {
        XCTAssertEqual(Geo.normalizeLng(190), -170, accuracy: 1e-9)
        let p = Geo.destination(GeoPoint(lat: 0, lng: 179.9), bearing: 90, distance: 50_000)
        XCTAssertTrue(p.lng < 0)
    }

    func testMeasuredPath() {
        let path = MeasuredPath([prague, brno])
        XCTAssertEqual(Geo.distance(path.at(0).point, prague), 0, accuracy: 0.01)
        XCTAssertEqual(Geo.distance(path.at(path.length).point, brno), 0, accuracy: 1)
        XCTAssertEqual(Geo.distance(path.at(path.length / 2).point, Geo.interpolateGreatCircle(prague, brno, 0.5)), 0, accuracy: 50)
    }

    func testCoordinateParser() {
        XCTAssertEqual(CoordinateParser.parse("50.0875, 14.4213"), GeoPoint(lat: 50.0875, lng: 14.4213))
        XCTAssertEqual(CoordinateParser.parse("50.0875 14.4213"), GeoPoint(lat: 50.0875, lng: 14.4213))
        XCTAssertEqual(CoordinateParser.parse("-33.86 151.21"), GeoPoint(lat: -33.86, lng: 151.21))
        XCTAssertEqual(CoordinateParser.parse("S 33.86 E 151.21"), GeoPoint(lat: -33.86, lng: 151.21))
        let dms = CoordinateParser.parse("50°5'15\"N 14°25'17\"E")
        XCTAssertNotNil(dms)
        XCTAssertEqual(dms!.lat, 50.0875, accuracy: 1e-4)
        XCTAssertNil(CoordinateParser.parse("Praha"))
        XCTAssertNil(CoordinateParser.parse("95, 10"))
    }

    func testPointInPolygon() {
        let ring = [GeoPoint(lat: 0, lng: 0), GeoPoint(lat: 0, lng: 1), GeoPoint(lat: 1, lng: 1), GeoPoint(lat: 1, lng: 0)]
        XCTAssertTrue(Geo.pointInPolygon(GeoPoint(lat: 0.5, lng: 0.5), ring))
        XCTAssertFalse(Geo.pointInPolygon(GeoPoint(lat: 1.5, lng: 0.5), ring))
    }
}

final class RoutePlayerTests: XCTestCase {
    let a = GeoPoint(lat: 50, lng: 14)
    var b: GeoPoint { Geo.destination(a, bearing: 90, distance: 1000) }

    func testReachesEndAndBrakes() {
        let p = RoutePlayer(points: [a, b], options: .init(speed: 10, accel: 1))
        var s = p.step(0)
        var maxV = 0.0
        for _ in 0..<2000 { s = p.step(0.1); maxV = max(maxV, s.speed); if s.phase == .finished { break } }
        XCTAssertEqual(s.phase, .finished)
        XCTAssertEqual(maxV, 10, accuracy: 0.01)
        XCTAssertEqual(Geo.distance(s.position, b), 0, accuracy: 0.5)
        XCTAssertEqual(s.totalTravelled, 1000, accuracy: 1)
    }

    func testDwellAtStop() {
        let p = RoutePlayer(points: [a, b], options: .init(speed: 10, accel: .infinity, stops: [RouteStop(atDistance: 500, dwellSec: 30)]))
        var s = p.step(50.0)   // 500 m in 50 s at 10 m/s then dwell
        XCTAssertEqual(s.phase, .dwelling)
        s = p.step(29)
        XCTAssertEqual(s.phase, .dwelling)
        s = p.step(2)
        XCTAssertEqual(s.phase, .moving)
        s = p.step(100)
        XCTAssertEqual(s.phase, .finished)
    }

    func testLoopAndRoundTrip() {
        let p = RoutePlayer(points: [a, b], options: .init(speed: 100, accel: .infinity, roundTrip: true, loop: true))
        let s = p.step(25) // 2500 m: one full lap (2000 m) + 500 m
        XCTAssertEqual(s.lap, 1)
        XCTAssertNotEqual(s.phase, .finished)
        XCTAssertEqual(s.totalTravelled, 2500, accuracy: 1)
    }

    func testSpeedForDuration() {
        XCTAssertEqual(RouteMath.speedForDuration(lengthM: 1000, totalSec: 200, dwellSec: 100)!, 10, accuracy: 1e-9)
        XCTAssertNil(RouteMath.speedForDuration(lengthM: 1000, totalSec: 50, dwellSec: 100))
    }
}

final class ModeTests: XCTestCase {
    let start = GeoPoint(lat: 50.0875, lng: 14.4213)

    func testJoystickNorth() {
        let j = JoystickController(start: start, maxSpeed: 10, accel: .infinity)
        j.setInput(x: 0, y: 1)
        for _ in 0..<100 { j.step(0.1) }
        XCTAssertEqual(j.heading, 0, accuracy: 0.01)
        XCTAssertEqual(j.travelled, 100, accuracy: 1)
        XCTAssertGreaterThan(j.position.lat, start.lat)
    }

    func testJoystickAutoMoveAndLock() {
        let j = JoystickController(start: start, maxSpeed: 5, accel: .infinity)
        j.autoMove = true
        j.setInput(x: 1, y: 0)
        j.step(1)
        j.release()
        j.step(1)
        XCTAssertEqual(j.speed, 5, accuracy: 0.01)
        j.locked = true
        j.setInput(x: 0, y: 1)
        j.step(1)
        XCTAssertEqual(j.heading, 90, accuracy: 0.01)
    }

    func testWalkAroundStaysInside() {
        let area = WalkArea.circle(center: start, radius: 150)
        let w = WalkAround(area: area, start: start, speed: 3, seed: 42)
        for _ in 0..<3000 {
            let s = w.step(1)
            XCTAssertTrue(area.contains(s.position))
        }
        XCTAssertGreaterThan(w.travelled, 1000)
    }

    func testWalkAroundDuration() {
        let w = WalkAround(area: .circle(center: start, radius: 100), start: nil, speed: 1.4, durationSec: 60, seed: 7)
        for _ in 0..<100 { w.step(1) }
        XCTAssertTrue(w.finished)
        XCTAssertEqual(w.elapsed, 60, accuracy: 1e-6)
    }

    func testFlightPragueLondon() throws {
        let prg = GeoPoint(lat: 50.1008, lng: 14.26), lhr = GeoPoint(lat: 51.47, lng: -0.4543)
        let f = try FlightPlan(from: prg, to: lhr, elevFrom: 380, elevTo: 25)
        XCTAssertGreaterThan(f.durationSec, 3600)
        XCTAssertLessThan(f.durationSec, 3 * 3600)
        XCTAssertEqual(f.at(0).phase, .takeoff)
        XCTAssertEqual(f.at(f.durationSec / 2).phase, .cruise)
        XCTAssertEqual(f.at(f.durationSec + 1).phase, .arrived)
        XCTAssertEqual(f.at(f.durationSec / 2).altitudeM, f.cruiseAltitudeM, accuracy: 1)
        XCTAssertThrowsError(try FlightPlan(from: prg, to: Geo.destination(prg, bearing: 0, distance: 1000)))
    }

    func testEngineTeleportAndRoute() {
        let t = SimulationEngine(mode: .teleport, plan: .teleport(start))
        XCTAssertEqual(t.step(5).position, start)
        let end = Geo.destination(start, bearing: 0, distance: 300)
        let e = SimulationEngine(mode: .walking, plan: .route(points: [start, end], options: .init(speed: 1.4, accel: 0.5)))
        var s = e.step(0)
        for _ in 0..<1000 { s = e.step(1); if s.finished { break } }
        XCTAssertTrue(s.finished)
        XCTAssertEqual(s.travelled, 300, accuracy: 1)
    }

    func testAirportsDecodeAndSearch() throws {
        let json = #"[["PRG","LKPR","Václav Havel Airport Prague","Prague","CZ",50.1008,14.26,380],["LHR","EGLL","London Heathrow","London","GB",51.47,-0.4543,25]]"#
        let list = try Airport.decodeRows(Data(json.utf8))
        XCTAssertEqual(list.count, 2)
        XCTAssertEqual(Airport.search(list, query: "prg").first?.iata, "PRG")
        XCTAssertEqual(Airport.search(list, query: "lond").first?.iata, "LHR")
    }
}

final class ScheduleAndGPXTests: XCTestCase {
    func testDailyNextRunDST() {
        let s = RouteSchedule(hour: 2, minute: 30, repeatRule: .daily, timeZoneID: "Europe/Prague")
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "Europe/Prague")!
        let from = cal.date(from: DateComponents(year: 2026, month: 3, day: 28, hour: 12))!
        let n = s.nextRun(after: from)!
        XCTAssertEqual(cal.component(.day, from: n), 29)   // DST day: 02:30 doesn't exist, Calendar moves forward
        XCTAssertNotNil(s.nextRun(after: n))
    }

    func testWeeklyAndOnce() {
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "UTC")!
        let monday = cal.date(from: DateComponents(year: 2026, month: 12, day: 14, hour: 0))!
        let w = RouteSchedule(hour: 9, minute: 0, repeatRule: .weekly, weekdays: [4], timeZoneID: "UTC") // Wednesday
        XCTAssertEqual(cal.component(.weekday, from: w.nextRun(after: monday)!), 4)
        let once = RouteSchedule(hour: 9, minute: 0, repeatRule: .once, date: monday, timeZoneID: "UTC")
        XCTAssertNotNil(once.nextRun(after: monday))
        XCTAssertNil(once.nextRun(after: monday.addingTimeInterval(86_400)))
        XCTAssertNil(RouteSchedule(enabled: false, hour: 9, minute: 0, repeatRule: .daily).nextRun(after: monday))
    }

    func testConflicts() {
        let from = Date(timeIntervalSince1970: 1_800_000_000)
        let a = RouteSchedule(hour: 9, minute: 0, repeatRule: .daily, timeZoneID: "UTC")
        let b = RouteSchedule(hour: 9, minute: 10, repeatRule: .daily, timeZoneID: "UTC")
        XCTAssertFalse(ScheduleMath.conflicts([(a, 3600), (b, 600)], from: from, days: 2).isEmpty)
        XCTAssertTrue(ScheduleMath.conflicts([(a, 300), (b, 600)], from: from, days: 2).isEmpty)
    }

    func testGPXRoundTrip() throws {
        let pts = [GeoPoint(lat: 50, lng: 14), GeoPoint(lat: 50.001, lng: 14.001), GeoPoint(lat: 50.002, lng: 14.003)]
        let doc = GPXDocument(waypoints: [GPXWaypoint(point: pts[0], name: "Start & <cíl>")], tracks: [GPXTrack(name: "Okruh", points: pts)])
        let xml = GPX.export(doc, speed: 1.4)
        XCTAssertTrue(xml.contains("<time>"))
        let back = try GPX.parse(Data(xml.utf8))
        XCTAssertEqual(back.waypoints.first?.name, "Start & <cíl>")
        XCTAssertEqual(back.tracks.first?.name, "Okruh")
        XCTAssertEqual(back.tracks.first?.points.count, 3)
        XCTAssertEqual(back.tracks.first!.points[2].lat, 50.002, accuracy: 1e-7)
    }

    func testGPXRejectsEntities() {
        let evil = #"<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY x SYSTEM "file:///etc/passwd">]><gpx><wpt lat="1" lon="2"><name>&x;</name></wpt></gpx>"#
        XCTAssertThrowsError(try GPX.parse(Data(evil.utf8)))
    }

    func testGPXRoute() throws {
        let xml = #"<gpx><rte><name>R</name><rtept lat="1" lon="2"/><rtept lat="1.1" lon="2.1"/></rte></gpx>"#
        let d = try GPX.parse(Data(xml.utf8))
        XCTAssertEqual(d.tracks.count, 1)
    }
}
