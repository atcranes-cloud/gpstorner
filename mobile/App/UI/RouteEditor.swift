import SwiftUI
import MapKit
import SwiftData
import GPSTornerCore

/// Route Planning: multi-stop routes with dwell times, speed, loop/round-trip and schedule.
struct RouteEditor: View {
    var route: SavedRoute?
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Environment(SimulationController.self) private var sim

    @State private var name = "Nová trasa"
    @State private var mode: SimulationMode = .walking
    @State private var speedKmh: Double = 5
    @State private var loop = false
    @State private var roundTrip = false
    @State private var followRoads = true
    @State private var waypoints: [RouteWaypoint] = []
    @State private var geometry: [GeoPoint] = []
    @State private var scheduleOn = false
    @State private var schedule = RouteSchedule(hour: 8, minute: 0, repeatRule: .daily)
    @State private var scheduleTime = Calendar.current.date(bySettingHour: 8, minute: 0, second: 0, of: .now) ?? .now
    @State private var computing = false
    @State private var note: String?
    @State private var camera: MapCameraPosition = .automatic

    private let modes: [SimulationMode] = [.walking, .running, .cycling, .driving]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                MapReader { proxy in
                    Map(position: $camera) {
                        if geometry.count > 1 { MapPolyline(coordinates: geometry.map(\.clCoordinate)).stroke(Color.accentColor, lineWidth: 5) }
                        ForEach(Array(waypoints.enumerated()), id: \.element.id) { i, w in
                            Marker("\(i + 1). \(w.name)", monogram: Text("\(i + 1)"), coordinate: w.point.clCoordinate)
                                .tint(i == 0 ? .green : (i == waypoints.count - 1 ? .red : .orange))
                        }
                    }
                    .simultaneousGesture(
                        LongPressGesture(minimumDuration: 0.4).sequenced(before: DragGesture(minimumDistance: 0))
                            .onEnded { v in
                                if case .second(true, let d?) = v, let c = proxy.convert(d.location, from: .local) { addWaypoint(GeoPoint(c)) }
                            }
                    )
                }
                .frame(height: 280)
                .overlay(alignment: .bottom) {
                    Text("Podržením prstu na mapě přidáte zastávku").font(.caption).padding(8).glassCapsule().padding(8)
                }

                Form {
                    Section("Trasa") {
                        TextField("Název", text: $name)
                        Picker("Režim", selection: $mode) { ForEach(modes) { Label($0.title, systemImage: $0.symbol).tag($0) } }
                            .onChange(of: mode) { _, m in speedKmh = m.defaultSpeedKmh; geometry = [] }
                        Toggle("Po silnicích (Apple Maps)", isOn: $followRoads).onChange(of: followRoads) { _, _ in geometry = [] }
                        VStack(alignment: .leading) {
                            Text("Rychlost: \(Int(speedKmh)) km/h")
                            Slider(value: $speedKmh, in: 1...250, step: 1)
                        }
                        Toggle("Opakovat dokola", isOn: $loop)
                        Toggle("Tam a zpět", isOn: $roundTrip)
                    }
                    Section {
                        ForEach($waypoints) { $w in
                            VStack(alignment: .leading) {
                                TextField("Název", text: $w.name).font(.body.weight(.medium))
                                Stepper("Zastávka: \(Int(w.dwellSec)) s", value: $w.dwellSec, in: 0...3600, step: 15).font(.caption)
                            }
                        }
                        .onDelete { waypoints.remove(atOffsets: $0); geometry = [] }
                        .onMove { waypoints.move(fromOffsets: $0, toOffset: $1); geometry = [] }
                        if waypoints.isEmpty, let p = sim.simulatedPosition {
                            Button("Začít v simulované poloze") { addWaypoint(p, name: "Start") }
                        }
                    } header: { Text("Zastávky (\(waypoints.count))") } footer: {
                        Text("Doba zastávky platí pro mezilehlé body. Pořadí změníte tažením (Upravit).")
                    }
                    Section("Plánování") {
                        Toggle("Spouštět automaticky", isOn: $scheduleOn)
                        if scheduleOn {
                            Picker("Opakování", selection: $schedule.repeatRule) {
                                Text("Jednou").tag(RouteSchedule.Repeat.once); Text("Denně").tag(RouteSchedule.Repeat.daily); Text("Týdně").tag(RouteSchedule.Repeat.weekly)
                            }
                            .pickerStyle(.segmented)
                            DatePicker("Čas", selection: $scheduleTime, displayedComponents: schedule.repeatRule == .once ? [.date, .hourAndMinute] : [.hourAndMinute])
                            if schedule.repeatRule == .weekly { WeekdayPicker(selection: $schedule.weekdays) }
                            Text("iOS nedovolí aplikaci se samovolně spustit. Je-li GPSTorner otevřený, trasa se spustí sama; jinak přijde oznámení – klepnutím ji spustíte.")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Section {
                        if let n = note { Text(n).font(.footnote).foregroundStyle(.secondary) }
                        if geometry.count > 1 { LabeledContent("Délka", value: Format.distance(Geo.polylineLength(geometry))) }
                        Button { Task { await compute() } } label: {
                            HStack { Text(geometry.isEmpty ? "Vypočítat trasu" : "Přepočítat trasu"); if computing { Spacer(); ProgressView() } }
                        }
                        .disabled(waypoints.count < 2 || computing)
                    }
                }
            }
            .navigationTitle(route == nil ? "Nová trasa" : "Upravit trasu")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Zrušit") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Uložit") { Task { await save(start: false) } }.disabled(waypoints.count < 2 || computing)
                }
                ToolbarItem(placement: .bottomBar) {
                    Button { Task { await save(start: true) } } label: { Label("Uložit a spustit", systemImage: "play.fill") }
                        .disabled(waypoints.count < 2 || computing)
                }
                ToolbarItem(placement: .topBarLeading) { EditButton() }
            }
            .onAppear(perform: load)
        }
    }

    private func load() {
        guard let r = route else { return }
        name = r.name; mode = r.mode; speedKmh = r.speedKmh; loop = r.loop; roundTrip = r.roundTrip; followRoads = r.followRoads
        waypoints = r.waypoints; geometry = r.geometry
        if let s = r.schedule {
            schedule = s; scheduleOn = s.enabled
            scheduleTime = Calendar.current.date(bySettingHour: s.hour, minute: s.minute, second: 0, of: s.date ?? .now) ?? .now
        }
        // mode change handler resets speed – restore saved value afterwards
        DispatchQueue.main.async { speedKmh = r.speedKmh; geometry = r.geometry }
    }

    private func addWaypoint(_ p: GeoPoint, name: String? = nil) {
        let n = name ?? (waypoints.isEmpty ? "Start" : "Zastávka \(waypoints.count)")
        waypoints.append(RouteWaypoint(name: n, point: p))
        geometry = []
        Task {
            if name == nil, let real = await ReverseGeocoder.name(for: p), let i = waypoints.firstIndex(where: { $0.point == p }) { waypoints[i].name = real }
        }
    }

    private func compute() async {
        computing = true
        defer { computing = false }
        let r = await Routing.route(through: waypoints.map(\.point), mode: mode, followRoads: followRoads)
        geometry = r.points
        note = r.note
        if let first = r.points.first { camera = .camera(MapCamera(centerCoordinate: first.clCoordinate, distance: max(1500, Geo.polylineLength(r.points) * 1.2), heading: 0, pitch: 0)) }
    }

    private func save(start: Bool) async {
        if geometry.count < 2 { await compute() }
        var s = schedule
        let c = Calendar.current.dateComponents([.hour, .minute], from: scheduleTime)
        s.hour = c.hour ?? 8; s.minute = c.minute ?? 0; s.enabled = scheduleOn
        s.date = s.repeatRule == .once ? scheduleTime : nil
        s.timeZoneID = TimeZone.current.identifier
        let target: SavedRoute
        if let r = route {
            r.name = name; r.modeRaw = mode.rawValue; r.speedKmh = speedKmh; r.loop = loop; r.roundTrip = roundTrip; r.followRoads = followRoads
            r.waypoints = waypoints; r.geometry = geometry
            target = r
        } else {
            target = SavedRoute(name: name, mode: mode, speedKmh: speedKmh, waypoints: waypoints, geometry: geometry, loop: loop, roundTrip: roundTrip, followRoads: followRoads)
            context.insert(target)
        }
        target.schedule = scheduleOn ? s : nil
        try? context.save()
        if scheduleOn { _ = await ScheduleManager.shared.requestPermission() }
        ScheduleManager.shared.reschedule()
        if start { sim.startRoute(target) }
        dismiss()
    }
}

struct WeekdayPicker: View {
    @Binding var selection: Set<Int>
    private let days: [(Int, String)] = [(2, "Po"), (3, "Út"), (4, "St"), (5, "Čt"), (6, "Pá"), (7, "So"), (1, "Ne")]
    var body: some View {
        HStack {
            ForEach(days, id: \.0) { d in
                let on = selection.contains(d.0)
                Button(d.1) { if on { selection.remove(d.0) } else { selection.insert(d.0) } }
                    .font(.caption.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 34)
                    .background(on ? Color.accentColor : Color.secondary.opacity(0.15), in: Capsule())
                    .foregroundStyle(on ? .white : .primary)
                    .buttonStyle(.plain)
            }
        }
    }
}
