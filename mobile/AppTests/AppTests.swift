import XCTest
import GPSTornerCore
@testable import GPSTornerMobile

@MainActor
final class AppTests: XCTestCase {
    func testTruthNeverClaimsSuccessWithoutDevice() {
        let sim = SimulationController()
        sim.moveHere(GeoPoint(lat: 50, lng: 14), name: "Test")
        // No device link attached → must say "in app only", never "verified".
        XCTAssertEqual(sim.truth, .inAppOnly)
        XCTAssertTrue(sim.isActive)
        sim.reset()
        XCTAssertFalse(sim.isActive)
        XCTAssertNil(sim.simulatedPosition)
    }

    func testRouteMovesOverTime() async throws {
        let sim = SimulationController()
        sim.selectMode(.driving)
        sim.speedKmh = 100
        let a = GeoPoint(lat: 50, lng: 14)
        sim.startPath([a, Geo.destination(a, bearing: 90, distance: 2000)], mode: .driving, name: "Test")
        try await Task.sleep(for: .seconds(1.5))
        XCTAssertGreaterThan(sim.sample?.travelled ?? 0, 1)
        XCTAssertTrue(sim.isMoving)
        sim.stopMoving()
        XCTAssertEqual(sim.mode, .teleport)
        sim.reset()
    }

    func testSnapshotCodable() throws {
        let s = SharedSnapshot(active: true, modeTitle: "Chůze", modeSymbol: "figure.walk", output: "app", lat: 1, lng: 2, placeName: "X", startedAt: .now, updatedAt: .now)
        let back = try JSONDecoder().decode(SharedSnapshot.self, from: JSONEncoder().encode(s))
        XCTAssertEqual(back, s)
    }

    func testSavedRouteStops() {
        let a = GeoPoint(lat: 50, lng: 14)
        let b = Geo.destination(a, bearing: 0, distance: 500)
        let c = Geo.destination(b, bearing: 0, distance: 500)
        let r = SavedRoute(name: "R", mode: .walking, speedKmh: 5,
                           waypoints: [RouteWaypoint(name: "A", point: a), RouteWaypoint(name: "B", point: b, dwellSec: 60), RouteWaypoint(name: "C", point: c)],
                           geometry: [a, b, c])
        XCTAssertEqual(r.stops.count, 1)
        XCTAssertEqual(r.stops[0].atDistance, 500, accuracy: 1)
        XCTAssertEqual(r.length, 1000, accuracy: 1)
    }

    func testAirportsBundled() throws {
        let url = try XCTUnwrap(Bundle.main.url(forResource: "airports", withExtension: "json"))
        let list = try Airport.decodeRows(Data(contentsOf: url))
        XCTAssertGreaterThan(list.count, 1000)
        XCTAssertEqual(Airport.search(list, query: "PRG").first?.iata, "PRG")
    }

    func testDeviceLinkHonestWhenUnconfigured() {
        let link = DeviceLinkManager()
        if !link.store.hasPairingFile { XCTAssertEqual(link.state, .notConfigured) }
    }
}
