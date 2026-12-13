import SwiftUI
import SwiftData
import UniformTypeIdentifiers
import GPSTornerCore

extension UTType {
    static let gpx = UTType(importedAs: "com.topografix.gpx", conformingTo: .xml)
}

struct GPXFile: Transferable {
    var name: String
    var text: String
    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .gpx) { Data($0.text.utf8) }
            .suggestedFileName { $0.name.replacingOccurrences(of: "/", with: "-") + ".gpx" }
    }
}

struct RoutesScreen: View {
    var openMap: () -> Void
    @Environment(SimulationController.self) private var sim
    @Environment(\.modelContext) private var context
    @Query(sort: \SavedRoute.createdAt, order: .reverse) private var routes: [SavedRoute]
    @State private var editing: SavedRoute?
    @State private var creating = false
    @State private var importing = false
    @State private var importMessage: String?

    var body: some View {
        NavigationStack {
            List {
                if routes.isEmpty {
                    ContentUnavailableView {
                        Label("Žádné trasy", systemImage: "point.topleft.down.to.point.bottomright.curvepath")
                    } description: {
                        Text("Vytvořte trasu s více zastávkami, naplánujte ji, nebo importujte GPX.")
                    } actions: {
                        Button("Nová trasa") { creating = true }.buttonStyle(.borderedProminent)
                    }
                }
                ForEach(routes) { r in
                    RouteRow(route: r) {
                        sim.startRoute(r)
                        openMap()
                    }
                    .contentShape(Rectangle())
                    .onTapGesture { editing = r }
                    .swipeActions {
                        Button(role: .destructive) { context.delete(r); try? context.save(); ScheduleManager.shared.reschedule() } label: { Label("Smazat", systemImage: "trash") }
                    }
                    .contextMenu {
                        ShareLink(item: GPXFile(name: r.name, text: GPX.export(GPXDocument(tracks: [GPXTrack(name: r.name, points: r.geometry)]), speed: r.speedKmh.kmhToMs)),
                                  preview: SharePreview("\(r.name).gpx")) { Label("Exportovat GPX", systemImage: "square.and.arrow.up") }
                    }
                }
            }
            .navigationTitle("Trasy")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { importing = true } label: { Label("Import GPX", systemImage: "square.and.arrow.down") }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { creating = true } label: { Label("Nová trasa", systemImage: "plus") }
                }
            }
            .sheet(isPresented: $creating) { RouteEditor(route: nil) }
            .sheet(item: $editing) { r in RouteEditor(route: r) }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.gpx, .xml], allowsMultipleSelection: false) { result in
                importGPX(result)
            }
            .alert("Import GPX", isPresented: Binding(get: { importMessage != nil }, set: { if !$0 { importMessage = nil } })) {
                Button("OK") { importMessage = nil }
            } message: { Text(importMessage ?? "") }
        }
    }

    private func importGPX(_ result: Result<[URL], Error>) {
        do {
            guard let url = try result.get().first else { return }
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let doc = try GPX.parse(try Data(contentsOf: url))
            for t in doc.tracks {
                let wps = [RouteWaypoint(name: "Start", point: t.points[0]), RouteWaypoint(name: "Cíl", point: t.points[t.points.count - 1])]
                context.insert(SavedRoute(name: t.name, mode: .walking, speedKmh: 5, waypoints: wps, geometry: t.points, followRoads: false))
            }
            for w in doc.waypoints { context.insert(Place(name: w.name, point: w.point)) }
            try context.save()
            importMessage = "Načteno: \(doc.tracks.count) tras, \(doc.waypoints.count) míst." + (doc.warnings.isEmpty ? "" : "\n" + doc.warnings.joined(separator: "\n"))
        } catch {
            importMessage = error.localizedDescription
        }
    }
}

struct RouteRow: View {
    var route: SavedRoute
    var start: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: route.mode.symbol).font(.title2).foregroundStyle(.tint).frame(width: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(route.name).font(.headline)
                Text("\(Format.distance(route.length)) · \(Int(route.speedKmh)) km/h · \(max(0, route.waypoints.count - 2)) zastávek")
                    .font(.caption).foregroundStyle(.secondary)
                if let s = route.schedule, s.enabled {
                    Label(s.summary, systemImage: "calendar.badge.clock").font(.caption).foregroundStyle(.orange)
                }
            }
            Spacer()
            Button(action: start) { Image(systemName: "play.fill").frame(width: 40, height: 40) }
                .buttonStyle(.plain).glassCircle()
                .accessibilityLabel("Spustit trasu \(route.name)")
        }
        .padding(.vertical, 4)
    }
}
