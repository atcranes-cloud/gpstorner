import SwiftUI
import SwiftData
import GPSTornerCore

/// Bottom glass panel: status, stats, mode picker, speed, main actions. Everything within thumb reach.
struct ControlPanel: View {
    @Environment(SimulationController.self) private var sim
    @Binding var showAirports: Bool
    @State private var expanded = true

    static let pickerModes: [SimulationMode] = [.teleport, .walking, .running, .cycling, .driving, .flight, .walkAround]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            if expanded {
                if sim.isActive { stats }
                modePicker
                if sim.mode != .teleport && sim.mode != .flight { speedSlider }
                actions
            }
        }
        .padding(16)
        .glassCard()
    }

    private var header: some View {
        HStack(spacing: 10) {
            Image(systemName: sim.isActive ? sim.mode.symbol : "location.slash")
                .font(.title3).foregroundStyle(sim.isActive ? Color.accentColor : .secondary)
                .frame(width: 30)
            VStack(alignment: .leading, spacing: 1) {
                Text(sim.isActive ? (sim.placeName ?? sim.mode.title) : "Simulace neběží").font(.headline).lineLimit(1)
                if sim.isActive {
                    HStack(spacing: 4) {
                        Text(sim.sample?.status ?? "")
                        if let s = sim.startedAt { Text("·"); Text(s, style: .timer).monospacedDigit() }
                    }
                    .font(.caption).foregroundStyle(.secondary)
                } else {
                    Text("Podržte prst na mapě a vyberte místo").font(.caption).foregroundStyle(.secondary)
                }
            }
            Spacer()
            Button { withAnimation(.snappy) { expanded.toggle() } } label: {
                Image(systemName: expanded ? "chevron.down" : "chevron.up").font(.subheadline.weight(.bold)).frame(width: 36, height: 36)
            }
            .buttonStyle(.plain).glassCircle()
            .accessibilityLabel(expanded ? "Sbalit panel" : "Rozbalit panel")
        }
    }

    private var stats: some View {
        let s = sim.sample
        return VStack(spacing: 8) {
            HStack {
                StatTile(title: "Rychlost", value: Format.speed(s?.speed ?? 0), symbol: "speedometer")
                StatTile(title: "Ujeto", value: Format.distance(s?.travelled ?? 0), symbol: "point.topleft.down.to.point.bottomright.curvepath")
                if let r = s?.remaining { StatTile(title: "Zbývá", value: Format.distance(r), symbol: "flag.checkered") }
                else if let a = s?.altitudeM { StatTile(title: "Výška", value: "\(Int(a)) m", symbol: "arrow.up.to.line") }
            }
            HStack {
                StatTile(title: "Souřadnice", value: s.map { Format.coordinate($0.position, digits: 5) } ?? "–", symbol: "scope")
                if let start = sim.startedAt { StatTile(title: "Start", value: start.formatted(date: .omitted, time: .shortened), symbol: "clock") }
                if let eta = s?.etaSec, eta > 0 { StatTile(title: "Do cíle", value: Format.duration(eta), symbol: "hourglass") }
            }
            if let p = s?.progress, sim.isMoving { ProgressView(value: p).tint(.accentColor) }
        }
    }

    private var modePicker: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Self.pickerModes) { m in
                    Button { withAnimation(.snappy) { sim.selectMode(m) } } label: {
                        Label(m.title, systemImage: m.symbol).font(.subheadline.weight(.medium))
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .foregroundStyle(sim.mode == m ? .white : .primary)
                    }
                    .buttonStyle(.plain)
                    .glassCapsule(interactive: true, tint: sim.mode == m ? .accentColor : nil)
                    .accessibilityAddTraits(sim.mode == m ? .isSelected : [])
                }
            }
            .padding(.vertical, 2)
        }
    }

    private var speedSlider: some View {
        @Bindable var s = sim
        let maxSpeed: Double = switch sim.mode {
        case .walking, .walkAround, .joystick: 20
        case .running: 30
        case .cycling: 60
        default: 250
        }
        return HStack {
            Image(systemName: "tortoise.fill").foregroundStyle(.secondary)
            Slider(value: $s.speedKmh, in: 1...maxSpeed, step: 1) { Text("Rychlost") }
            Image(systemName: "hare.fill").foregroundStyle(.secondary)
            Text("\(Int(sim.speedKmh)) km/h").font(.subheadline.monospacedDigit()).frame(width: 74, alignment: .trailing)
        }
    }

    private var actions: some View {
        HStack(spacing: 10) {
            if sim.mode == .flight {
                GlassActionButton(title: "Letiště", symbol: "airplane.departure", prominent: false) { showAirports = true }
            }
            if sim.isMoving {
                GlassActionButton(title: sim.isPaused ? "Pokračovat" : "Pauza", symbol: sim.isPaused ? "play.fill" : "pause.fill", prominent: false) { sim.togglePause() }
                GlassActionButton(title: "Zastavit", symbol: "stop.fill", prominent: false) { sim.stopMoving() }
            }
            GlassActionButton(title: "Reset polohy", symbol: "location.slash.fill", tint: .red, prominent: sim.isActive) { sim.reset() }
                .disabled(!sim.isActive)
                .opacity(sim.isActive ? 1 : 0.5)
        }
    }
}

/// Card for the place chosen by long-press or search.
struct SelectedPlaceCard: View {
    @Environment(SimulationController.self) private var sim
    @Environment(AppSettings.self) private var settings
    @Environment(\.modelContext) private var context
    var place: SelectedPlace
    var close: () -> Void
    var onDone: () -> Void
    @Binding var showAirports: Bool
    @State private var saved = false
    @State private var walkMinutes: Double = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(place.name ?? "Vybrané místo").font(.headline).lineLimit(2)
                    Text(Format.coordinate(place.point)).font(.caption.monospacedDigit()).foregroundStyle(.secondary).textSelection(.enabled)
                    if let from = sim.simulatedPosition {
                        Text("Vzdálenost od simulace: \(Format.distance(Geo.distance(from, place.point)))").font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer()
                Button(action: close) { Image(systemName: "xmark").font(.subheadline.weight(.bold)).frame(width: 32, height: 32) }
                    .buttonStyle(.plain).glassCircle().accessibilityLabel("Zavřít")
            }
            HStack(spacing: 10) {
                GlassActionButton(title: "Přesunout sem", symbol: "location.fill") {
                    sim.moveHere(place.point, name: place.name)
                    onDone()
                }
                secondaryAction
            }
            if sim.mode == .walkAround {
                HStack {
                    Text("Okruh \(Int(settings.walkAroundRadius)) m").font(.caption)
                    Slider(value: Bindable(settings).walkAroundRadius, in: 30...2000, step: 10)
                }
                Picker("Délka", selection: $walkMinutes) {
                    Text("Bez limitu").tag(0.0); Text("15 min").tag(15.0); Text("30 min").tag(30.0); Text("60 min").tag(60.0)
                }
                .pickerStyle(.segmented)
            }
            HStack {
                Button { save() } label: { Label(saved ? "Uloženo" : "Uložit místo", systemImage: saved ? "star.fill" : "star") }
                    .disabled(saved)
                Spacer()
                ShareLink(item: "\(place.name ?? "Místo") \(Format.coordinate(place.point))") { Label("Sdílet", systemImage: "square.and.arrow.up") }
            }
            .font(.subheadline)
        }
        .padding(16)
        .glassCard()
        .transition(.move(edge: .bottom).combined(with: .opacity))
    }

    @ViewBuilder private var secondaryAction: some View {
        switch sim.mode {
        case .walking, .running, .cycling, .driving:
            GlassActionButton(title: "Jet sem", symbol: sim.mode.symbol, prominent: false) {
                Task { await sim.travel(to: place.point, mode: sim.mode, name: place.name); onDone() }
            }
            .disabled(sim.isBusy)
        case .flight:
            GlassActionButton(title: "Letět sem", symbol: "airplane", prominent: false) {
                if let from = sim.simulatedPosition { sim.startFlight(from: from, to: place.point, name: place.name); onDone() }
                else { showAirports = true }
            }
        case .walkAround:
            GlassActionButton(title: "Procházet", symbol: SimulationMode.walkAround.symbol, prominent: false) {
                sim.startWalkAround(center: place.point, radius: settings.walkAroundRadius, durationMin: walkMinutes > 0 ? walkMinutes : nil); onDone()
            }
        default:
            EmptyView()
        }
    }

    private func save() {
        context.insert(Place(name: place.name ?? Format.coordinate(place.point, digits: 5), point: place.point, isFavorite: true))
        try? context.save()
        saved = true
        sim.haptic.success(settings)
    }
}
