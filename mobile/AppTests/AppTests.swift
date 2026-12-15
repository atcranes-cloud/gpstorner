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

    func testWireGuardConfigBundled() throws {
        let url = try XCTUnwrap(WireGuardLoopback.configURL)
        let text = try String(contentsOf: url, encoding: .utf8)
        XCTAssertTrue(text.contains("Endpoint = 127.0.0.1:51820"))
        XCTAssertTrue(text.contains("AllowedIPs = 10.7.0.0/24"))
    }

    /// Starts the real em_proxy listener (UDP 127.0.0.1:51820), checks the port is taken, then stops it.
    func testWireGuardLoopbackStartsAndStops() throws {
        XCTAssertTrue(WireGuardLoopback.isAvailableInBuild, "em_proxy is not linked into this build")
        XCTAssertNil(WireGuardLoopback.start())
        XCTAssertTrue(WireGuardLoopback.isRunning)
        Thread.sleep(forTimeInterval: 0.5)
        let fd = socket(AF_INET, SOCK_DGRAM, 0)
        defer { close(fd) }
        var addr = sockaddr_in()
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = in_port_t(51820).bigEndian
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        let rc = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
        XCTAssertEqual(rc, -1, "port 51820 should already be bound by em_proxy")
        XCTAssertFalse(WireGuardLoopback.isListenerDead)
        XCTAssertNil(WireGuardLoopback.reviveIfNeeded())
        WireGuardLoopback.stop()
        XCTAssertFalse(WireGuardLoopback.isRunning)
        Thread.sleep(forTimeInterval: 0.5)
        XCTAssertTrue(WireGuardLoopback.isListenerDead, "em_proxy should release the port after stop")
    }
}
