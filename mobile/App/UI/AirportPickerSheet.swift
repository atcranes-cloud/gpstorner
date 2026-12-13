import SwiftUI
import GPSTornerCore

/// Flight Mode: pick departure and arrival airport (bundled OurAirports subset, public domain, offline).
struct AirportPickerSheet: View {
    @Environment(SimulationController.self) private var sim
    @Environment(AppSettings.self) private var settings
    @Environment(\.dismiss) private var dismiss
    @State private var airports: [Airport] = []
    @State private var fromQuery = ""
    @State private var toQuery = ""
    @State private var from: Airport?
    @State private var to: Airport?

    var body: some View {
        NavigationStack {
            Form {
                Section("Odlet") { picker(query: $fromQuery, selection: $from) }
                Section("Přílet") { picker(query: $toQuery, selection: $to) }
                if let f = from, let t = to, let plan = try? FlightPlan(from: f.point, to: t.point, elevFrom: f.elevationM ?? 0, elevTo: t.elevationM ?? 0) {
                    Section("Let") {
                        LabeledContent("Vzdálenost", value: Format.distance(plan.distanceM))
                        LabeledContent("Délka letu", value: Format.duration(plan.durationSec / max(1, settings.flightTimeScale)))
                        LabeledContent("Cestovní výška", value: "\(Int(plan.cruiseAltitudeM)) m")
                        VStack(alignment: .leading) {
                            Text("Zrychlení času: \(Int(settings.flightTimeScale))×")
                            Slider(value: Bindable(settings).flightTimeScale, in: 1...60, step: 1)
                        }
                        Button {
                            sim.selectMode(.flight)
                            sim.startFlight(from: f, to: t)
                            dismiss()
                        } label: { Label("Vzlétnout", systemImage: "airplane.departure").frame(maxWidth: .infinity) }
                        .buttonStyle(.borderedProminent)
                    }
                }
            }
            .navigationTitle("Let")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Zavřít") { dismiss() } } }
            .task { await load() }
        }
    }

    @ViewBuilder private func picker(query: Binding<String>, selection: Binding<Airport?>) -> some View {
        if let a = selection.wrappedValue {
            HStack {
                VStack(alignment: .leading) { Text("\(a.iata) · \(a.city ?? "")").bold(); Text(a.name).font(.caption).foregroundStyle(.secondary) }
                Spacer()
                Button("Změnit") { selection.wrappedValue = nil }
            }
        } else {
            TextField("Kód IATA, město nebo název", text: query).autocorrectionDisabled()
            ForEach(Airport.search(airports, query: query.wrappedValue, limit: 6)) { a in
                Button { selection.wrappedValue = a } label: {
                    VStack(alignment: .leading) { Text("\(a.iata) · \(a.city ?? "") (\(a.country))"); Text(a.name).font(.caption).foregroundStyle(.secondary) }
                }
            }
        }
    }

    private func load() async {
        guard airports.isEmpty, let url = Bundle.main.url(forResource: "airports", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return }
        airports = (try? Airport.decodeRows(data)) ?? []
    }
}
