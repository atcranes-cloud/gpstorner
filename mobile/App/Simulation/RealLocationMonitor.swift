import CoreLocation
import Observation
import GPSTornerCore

/// Reads the location iOS itself reports to apps. This is the *only* source of truth for
/// "has the iPhone's system location really changed?" – GPSTorner never infers it.
@Observable
@MainActor
final class RealLocationMonitor: NSObject, CLLocationManagerDelegate {
    private(set) var authorization: CLAuthorizationStatus = .notDetermined
    private(set) var latest: CLLocation?
    /// `CLLocation.sourceInformation.isSimulatedBySoftware` (iOS 15+): true when iOS marks the fix as simulated.
    private(set) var isSimulated: Bool?
    private(set) var lastError: String?
    private(set) var isBackgroundKeepAliveOn = false

    private let manager = CLLocationManager()
    private var running = false

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 1
        authorization = manager.authorizationStatus
    }

    var point: GeoPoint? { latest.map { GeoPoint(lat: $0.coordinate.latitude, lng: $0.coordinate.longitude) } }

    var authorized: Bool { authorization == .authorizedWhenInUse || authorization == .authorizedAlways }

    func requestPermission() { manager.requestWhenInUseAuthorization() }
    func requestAlways() { manager.requestAlwaysAuthorization() }

    func start() {
        if authorization == .notDetermined { requestPermission() }
        guard !running else { return }
        running = true
        manager.startUpdatingLocation()
    }

    func stop() {
        guard running, !isBackgroundKeepAliveOn else { return }
        running = false
        manager.stopUpdatingLocation()
    }

    /// Background keep-alive: low-accuracy updates keep GPSTorner running (blue status-bar pill is shown),
    /// so the developer-service connection and the Live Activity stay alive with the screen locked.
    /// iOS may still suspend or terminate the app – the UI says so.
    func setBackgroundKeepAlive(_ on: Bool) {
        guard on != isBackgroundKeepAliveOn else { return }
        isBackgroundKeepAliveOn = on
        if on {
            guard authorized else { requestPermission(); isBackgroundKeepAliveOn = false; return }
            manager.allowsBackgroundLocationUpdates = true
            manager.showsBackgroundLocationIndicator = true
            manager.pausesLocationUpdatesAutomatically = false
            manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
            if !running { running = true; manager.startUpdatingLocation() }
        } else {
            manager.allowsBackgroundLocationUpdates = false
            manager.desiredAccuracy = kCLLocationAccuracyBest
        }
    }

    /// Verification of a coordinate GPSTorner sent to iOS: the fix iOS reports must be close to it and fresh.
    func verifies(_ target: GeoPoint, toleranceM: Double = 60, maxAge: TimeInterval = 15) -> Bool {
        guard let l = latest, let p = point, -l.timestamp.timeIntervalSinceNow < maxAge else { return false }
        return Geo.distance(p, target) <= toleranceM
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let s = manager.authorizationStatus
        Task { @MainActor in
            self.authorization = s
            if self.running && (s == .authorizedWhenInUse || s == .authorizedAlways) { self.manager.startUpdatingLocation() }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let l = locations.last else { return }
        let simulated = l.sourceInformation?.isSimulatedBySoftware
        Task { @MainActor in
            self.latest = l
            self.isSimulated = simulated
            self.lastError = nil
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let msg = error.localizedDescription
        Task { @MainActor in self.lastError = msg }
    }
}
