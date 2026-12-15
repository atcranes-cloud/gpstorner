import SwiftUI
import SwiftData
import GPSTornerCore

/// Saved Locations (favourites) and History. Stored only on this iPhone (SwiftData).
struct SavedScreen: View {
    var openMap: () -> Void
    @Environment(SimulationController.self) private var sim
    @Environment(\.modelContext) private var context
    @Query(sort: \Place.createdAt, order: .reverse) private var places: [Place]
    @Query(sort: \HistoryItem.date, order: .reverse) private var history: [HistoryItem]
    @State private var segment = 0
    @State private var filter = ""
    @State private var confirmClear = false
    @State private var renaming: Place?
    @State private var newName = ""

    var body: some View {
        NavigationStack {
            List {
                Picker("", selection: $segment) { Text("Místa").tag(0); Text("Historie").tag(1) }
                    .pickerStyle(.segmented).listRowBackground(Color.clear)
                if segment == 0 { placesSection } else { historySection }
            }
            .searchable(text: $filter, prompt: "Hledat")
            .navigationTitle("Uložené")
            .toolbar {
                if segment == 0 {
                    ToolbarItem(placement: .topBarTrailing) {
                        ShareLink(item: GPXFile(name: "GPSTorner-mista", text: GPX.export(GPXDocument(waypoints: places.map { GPXWaypoint(point: $0.point, name: $0.name) }))),
                                  preview: SharePreview("GPSTorner-mista.gpx")) { Label("Export GPX", systemImage: "square.and.arrow.up") }
                            .disabled(places.isEmpty)
                    }
                } else {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button(role: .destructive) { confirmClear = true } label: { Label("Vymazat", systemImage: "trash") }.disabled(history.isEmpty)
                    }
                }
            }
            .confirmationDialog("Vymazat celou historii?", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("Vymazat historii", role: .destructive) { history.forEach { context.delete($0) }; try? context.save() }
            }
            .alert("Přejmenovat", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
                TextField("Název", text: $newName)
                Button("Uložit") { renaming?.name = newName; try? context.save(); renaming = nil }
                Button("Zrušit", role: .cancel) { renaming = nil }
            }
        }
    }

    private var filteredPlaces: [Place] {
        let f = filter.trimmingCharacters(in: .whitespaces)
        return places.filter { f.isEmpty || $0.name.localizedCaseInsensitiveContains(f) }
            .sorted { a, b in a.isFavorite != b.isFavorite ? a.isFavorite : a.createdAt > b.createdAt }
    }

    @ViewBuilder private var placesSection: some View {
        if places.isEmpty {
            ContentUnavailableView("Žádná uložená místa", systemImage: "star", description: Text("Na mapě podržte prst a klepněte na Uložit místo."))
        }
        ForEach(filteredPlaces) { p in
            Button {
                sim.moveHere(p.point, name: p.name)
                openMap()
            } label: {
                HStack {
                    Image(systemName: p.isFavorite ? "star.fill" : "mappin.circle.fill").foregroundStyle(p.isFavorite ? .yellow : .accentColor)
                    VStack(alignment: .leading) {
                        Text(p.name).foregroundStyle(.primary)
                        Text(Format.coordinate(p.point, digits: 5)).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Image(systemName: "location.fill").foregroundStyle(.tint)
                }
            }
            .swipeActions(edge: .trailing) {
                Button(role: .destructive) { context.delete(p); try? context.save() } label: { Label("Smazat", systemImage: "trash") }
                Button { newName = p.name; renaming = p } label: { Label("Přejmenovat", systemImage: "pencil") }.tint(.indigo)
            }
            .swipeActions(edge: .leading) {
                Button { p.isFavorite.toggle(); try? context.save() } label: { Label("Oblíbené", systemImage: p.isFavorite ? "star.slash" : "star") }.tint(.yellow)
            }
        }
    }

    @ViewBuilder private var historySection: some View {
        if history.isEmpty {
            ContentUnavailableView("Historie je prázdná", systemImage: "clock", description: Text("Každý teleport a dokončená trasa se zapíše sem – jen do tohoto iPhonu."))
        }
        ForEach(history.filter { filter.isEmpty || $0.title.localizedCaseInsensitiveContains(filter) }) { h in
            Button {
                sim.moveHere(h.point, name: h.title)
                openMap()
            } label: {
                HStack {
                    Image(systemName: h.mode.symbol).foregroundStyle(.tint).frame(width: 28)
                    VStack(alignment: .leading) {
                        Text(h.title).foregroundStyle(.primary).lineLimit(1)
                        Text(h.date.formatted(date: .abbreviated, time: .shortened) + (h.distance > 0 ? " · \(Format.distance(h.distance))" : ""))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .swipeActions {
                Button(role: .destructive) { context.delete(h); try? context.save() } label: { Label("Smazat", systemImage: "trash") }
                Button { context.insert(Place(name: h.title, point: h.point, isFavorite: true)); try? context.save() } label: { Label("Uložit", systemImage: "star") }.tint(.yellow)
            }
        }
    }
}
