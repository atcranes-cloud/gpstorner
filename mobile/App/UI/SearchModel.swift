import MapKit
import Observation
import GPSTornerCore

/// Address / place / coordinate search with Apple Maps autocomplete.
@Observable
@MainActor
final class SearchModel: NSObject, MKLocalSearchCompleterDelegate {
    var query = "" { didSet { update() } }
    private(set) var completions: [MKLocalSearchCompletion] = []
    private(set) var coordinate: GeoPoint?
    private(set) var error: String?
    private let completer = MKLocalSearchCompleter()

    override init() {
        super.init()
        completer.delegate = self
        completer.resultTypes = [.address, .pointOfInterest]
    }

    private func update() {
        error = nil
        coordinate = CoordinateParser.parse(query)
        if query.trimmingCharacters(in: .whitespaces).count < 2 || coordinate != nil { completions = []; return }
        completer.queryFragment = query
    }

    func setRegion(_ r: MKCoordinateRegion) { completer.region = r }

    func resolve(_ c: MKLocalSearchCompletion) async -> (GeoPoint, String)? {
        do {
            let res = try await MKLocalSearch(request: MKLocalSearch.Request(completion: c)).start()
            guard let item = res.mapItems.first else { return nil }
            let coord = item.placemark.coordinate
            return (GeoPoint(coord), item.name ?? c.title)
        } catch {
            self.error = "Hledání selhalo: \(error.localizedDescription)"
            return nil
        }
    }

    func clear() { query = ""; completions = []; coordinate = nil }

    nonisolated func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        let r = Array(completer.results.prefix(8))
        Task { @MainActor in self.completions = r }
    }

    nonisolated func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
        Task { @MainActor in self.completions = [] }
    }
}

enum ReverseGeocoder {
    static func name(for p: GeoPoint) async -> String? {
        let loc = CLLocation(latitude: p.lat, longitude: p.lng)
        guard let pm = try? await CLGeocoder().reverseGeocodeLocation(loc, preferredLocale: Locale(identifier: "cs_CZ")).first else { return nil }
        return [pm.name, pm.locality].compactMap { $0 }.reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }.joined(separator: ", ")
    }
}
