import Foundation

public struct GPXWaypoint: Hashable, Sendable {
    public var point: GeoPoint
    public var name: String
    public init(point: GeoPoint, name: String) { self.point = point; self.name = name }
}
public struct GPXTrack: Hashable, Sendable {
    public var name: String
    public var points: [GeoPoint]
    public init(name: String, points: [GeoPoint]) { self.name = name; self.points = points }
}

public struct GPXDocument: Sendable {
    public var waypoints: [GPXWaypoint] = []
    public var tracks: [GPXTrack] = []
    public var warnings: [String] = []
    public init(waypoints: [GPXWaypoint] = [], tracks: [GPXTrack] = []) { self.waypoints = waypoints; self.tracks = tracks }
}

public enum GPXError: Error, LocalizedError {
    case tooLarge, invalidXML(String), entitiesNotAllowed, empty
    public var errorDescription: String? {
        switch self {
        case .tooLarge: "Soubor je příliš velký (max. 20 MB)."
        case .invalidXML(let m): "Neplatný GPX soubor: \(m)"
        case .entitiesNotAllowed: "GPX soubor obsahuje XML entity – z bezpečnostních důvodů odmítnuto."
        case .empty: "GPX soubor neobsahuje žádné body ani trasy."
        }
    }
}

/// Safe GPX 1.1 reader/writer (wpt, trk/trkseg/trkpt, rte/rtept). No external entities, size and point limits.
public enum GPX {
    public static let maxBytes = 20 * 1024 * 1024
    public static let maxPoints = 200_000

    public static func parse(_ data: Data) throws -> GPXDocument {
        guard data.count <= maxBytes else { throw GPXError.tooLarge }
        if let head = String(data: data.prefix(4096), encoding: .utf8), head.range(of: "<!ENTITY", options: .caseInsensitive) != nil {
            throw GPXError.entitiesNotAllowed
        }
        let delegate = Delegate()
        let parser = XMLParser(data: data)
        parser.shouldResolveExternalEntities = false
        parser.delegate = delegate
        guard parser.parse() else { throw GPXError.invalidXML(parser.parserError?.localizedDescription ?? "?") }
        if delegate.count > maxPoints { delegate.doc.warnings.append("Načteno jen prvních \(maxPoints) bodů.") }
        if delegate.doc.waypoints.isEmpty && delegate.doc.tracks.isEmpty { throw GPXError.empty }
        return delegate.doc
    }

    final class Delegate: NSObject, XMLParserDelegate {
        var doc = GPXDocument()
        var count = 0
        private var current: [GeoPoint] = []
        private var currentName = ""
        private var inTrackOrRoute = false
        private var pendingWpt: GeoPoint?
        private var text = ""
        private var nameTarget: String? // "wpt" | "trk"

        private func point(_ a: [String: String]) -> GeoPoint? {
            guard let la = a["lat"].flatMap(Double.init), let lo = a["lon"].flatMap(Double.init) else { return nil }
            let p = GeoPoint(lat: la, lng: lo)
            return p.isValid ? p : nil
        }

        func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes a: [String: String] = [:]) {
            let el = name.split(separator: ":").last.map(String.init) ?? name
            text = ""
            switch el {
            case "trk", "rte": inTrackOrRoute = true; current = []; currentName = ""; nameTarget = "trk"
            case "trkpt", "rtept":
                if let p = point(a) { count += 1; if count <= GPX.maxPoints { current.append(p) } }
                nameTarget = nil
            case "wpt":
                pendingWpt = point(a); nameTarget = "wpt"
                if pendingWpt == nil { doc.warnings.append("Přeskočen neplatný bod.") }
            default: break
            }
        }

        func parser(_ parser: XMLParser, foundCharacters string: String) { text += string }

        func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
            let el = name.split(separator: ":").last.map(String.init) ?? name
            switch el {
            case "name":
                let n = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))
                if nameTarget == "trk" && currentName.isEmpty { currentName = n }
                if nameTarget == "wpt" { currentName = n }
            case "wpt":
                if let p = pendingWpt { doc.waypoints.append(GPXWaypoint(point: p, name: currentName.isEmpty ? "Bod" : currentName)) }
                pendingWpt = nil; currentName = ""; nameTarget = nil
            case "trk", "rte":
                if current.count >= 2 { doc.tracks.append(GPXTrack(name: currentName.isEmpty ? "Trasa" : currentName, points: current)) }
                current = []; inTrackOrRoute = false; currentName = ""; nameTarget = nil
            case "trkpt", "rtept": if inTrackOrRoute { nameTarget = nil }
            default: break
            }
            text = ""
        }
    }

    static func esc(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }

    /// GPX 1.1 export. With `timed` + `speed`, every track point gets a timestamp so Xcode's
    /// "Simulate Location" replays it at that speed.
    public static func export(_ doc: GPXDocument, creator: String = "GPSTorner Mobile", start: Date = Date(), speed: Double? = nil) -> String {
        let iso = ISO8601DateFormatter()
        var out = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<gpx version=\"1.1\" creator=\"\(esc(creator))\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n"
        for w in doc.waypoints {
            out += String(format: "  <wpt lat=\"%.7f\" lon=\"%.7f\">", w.point.lat, w.point.lng) + "<name>\(esc(w.name))</name></wpt>\n"
        }
        for t in doc.tracks {
            out += "  <trk><name>\(esc(t.name))</name><trkseg>\n"
            var time = start
            for (i, p) in t.points.enumerated() {
                if i > 0, let v = speed, v > 0 { time = time.addingTimeInterval(Geo.distance(t.points[i - 1], p) / v) }
                let ts = speed != nil ? "<time>\(iso.string(from: time))</time>" : ""
                out += String(format: "    <trkpt lat=\"%.7f\" lon=\"%.7f\">", p.lat, p.lng) + ts + "</trkpt>\n"
            }
            out += "  </trkseg></trk>\n"
        }
        return out + "</gpx>\n"
    }
}
