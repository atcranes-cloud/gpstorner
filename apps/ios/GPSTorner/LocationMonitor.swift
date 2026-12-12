import CoreLocation
import Foundation

/// Reads the location iOS reports to apps. Nothing is stored or sent anywhere.
@MainActor
final class LocationMonitor: NSObject, ObservableObject, CLLocationManagerDelegate {
    struct Sample: Identifiable, Equatable {
        let id = UUID()
        let coordinate: CLLocationCoordinate2D
        let accuracy: Double
        let timestamp: Date
        /// `true` when iOS says the fix comes from a software simulation (Xcode / devicectl). iOS 15+.
        let simulated: Bool?
        static func == (a: Sample, b: Sample) -> Bool { a.id == b.id }
    }

    @Published private(set) var authorization: CLAuthorizationStatus
    @Published private(set) var latest: Sample?
    @Published private(set) var history: [Sample] = []
    @Published private(set) var lastError: String?

    private let manager: CLLocationManager

    override init() {
        let m = CLLocationManager()
        manager = m
        authorization = m.authorizationStatus
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = kCLDistanceFilterNone
    }

    func start() {
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways: manager.startUpdatingLocation()
        default: break
        }
    }

    func stop() { manager.stopUpdatingLocation() }

    func clearHistory() { history.removeAll() }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            self.authorization = status
            if status == .authorizedWhenInUse || status == .authorizedAlways { self.manager.startUpdatingLocation() }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let samples = locations.map { loc in
            Sample(coordinate: loc.coordinate, accuracy: loc.horizontalAccuracy, timestamp: loc.timestamp,
                   simulated: loc.sourceInformation?.isSimulatedBySoftware)
        }
        Task { @MainActor in
            guard let last = samples.last else { return }
            self.latest = last
            self.lastError = nil
            self.history.insert(contentsOf: samples.reversed(), at: 0)
            if self.history.count > 200 { self.history.removeLast(self.history.count - 200) }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let message = error.localizedDescription
        Task { @MainActor in self.lastError = message }
    }
}
