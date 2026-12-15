import SwiftUI
import MapKit
import GPSTornerCore

/// Joystick Mode – one-thumb control. Drag the knob; direction lock and auto-move (cruise) supported.
struct JoystickScreen: View {
    @Environment(SimulationController.self) private var sim
    @Environment(RealLocationMonitor.self) private var real
    @State private var camera: MapCameraPosition = .userLocation(fallback: .automatic)
    @State private var knob: CGSize = .zero
    @State private var speed: Double = 5
    @State private var locked = false
    @State private var cruise = false

    private let radius: CGFloat = 80

    var body: some View {
        ZStack(alignment: .bottom) {
            Map(position: $camera) {
                if let p = sim.simulatedPosition {
                    Annotation("", coordinate: p.clCoordinate) { SimulatedDot(heading: sim.sample?.heading ?? 0, moving: (sim.sample?.speed ?? 0) > 0, color: sim.truth.color) }
                }
                if sim.simulatedPosition == nil { UserAnnotation() }
            }
            .mapControls { MapCompass() }
            .ignoresSafeArea(edges: .top)
            .onChange(of: sim.simulatedPosition) { _, p in
                if let p, sim.mode == .joystick { camera = .camera(MapCamera(centerCoordinate: p.clCoordinate, distance: 600, heading: 0, pitch: 0)) }
            }

            VStack(spacing: 14) {
                HStack {
                    if sim.isActive { TruthBadge(truth: sim.truth, compact: true) }
                    Spacer()
                    Text(Format.speed(sim.sample?.speed ?? 0)).font(.headline.monospacedDigit()).padding(.horizontal, 12).padding(.vertical, 6).glassCapsule()
                }
                if sim.mode != .joystick {
                    GlassActionButton(title: "Spustit joystick", symbol: "gamecontroller.fill") {
                        sim.selectMode(.joystick)
                        speed = sim.speedKmh
                        sim.startJoystick(at: nil)
                    }
                    Text("Joystick začne na aktuální simulované poloze, jinak na vaší skutečné poloze.").font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
                } else {
                    controls
                }
            }
            .padding(16)
            .glassCard()
            .padding(.horizontal, 12).padding(.bottom, 8)
        }
    }

    private var controls: some View {
        VStack(spacing: 14) {
            HStack(spacing: 24) {
                VStack(spacing: 10) {
                    Toggle(isOn: $locked) { Label("Zámek směru", systemImage: "lock.fill") }
                        .onChange(of: locked) { _, v in sim.joystick?.locked = v }
                    Toggle(isOn: $cruise) { Label("Tempomat", systemImage: "infinity") }
                        .onChange(of: cruise) { _, v in sim.joystick?.autoMove = v }
                }
                .font(.footnote)
                .toggleStyle(.switch)
                pad
            }
            HStack {
                Image(systemName: "tortoise.fill").foregroundStyle(.secondary)
                Slider(value: $speed, in: 1...120, step: 1).onChange(of: speed) { _, v in sim.speedKmh = v }
                Image(systemName: "hare.fill").foregroundStyle(.secondary)
                Text("\(Int(speed)) km/h").font(.footnote.monospacedDigit()).frame(width: 64, alignment: .trailing)
            }
            HStack(spacing: 10) {
                GlassActionButton(title: "Zastavit", symbol: "stop.fill", prominent: false) { sim.stopMoving() }
                GlassActionButton(title: "Reset polohy", symbol: "location.slash.fill", tint: .red) { sim.reset() }
            }
        }
        .onAppear { speed = sim.speedKmh; locked = sim.joystick?.locked ?? false; cruise = sim.joystick?.autoMove ?? false }
    }

    private var pad: some View {
        ZStack {
            Circle().fill(.thinMaterial).frame(width: radius * 2, height: radius * 2)
                .overlay(Circle().stroke(Color.accentColor.opacity(0.4), lineWidth: 2))
            ForEach(0..<4) { i in
                Image(systemName: "chevron.up").font(.caption.weight(.bold)).foregroundStyle(.secondary)
                    .offset(y: -radius + 14).rotationEffect(.degrees(Double(i) * 90))
            }
            Circle().fill(Color.accentColor.gradient).frame(width: 64, height: 64)
                .overlay(Circle().stroke(.white.opacity(0.8), lineWidth: 2))
                .shadow(color: .black.opacity(0.3), radius: 6, y: 3)
                .offset(knob)
        }
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { v in
                    var t = v.translation
                    let len = hypot(t.width, t.height)
                    if len > radius { t = CGSize(width: t.width / len * radius, height: t.height / len * radius) }
                    knob = t
                    sim.joystickInput(x: Double(t.width / radius), y: Double(-t.height / radius))
                }
                .onEnded { _ in
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.6)) { knob = .zero }
                    sim.joystickInput(x: 0, y: 0)
                    sim.haptic.tap(nil)
                }
        )
        .accessibilityLabel("Joystick")
        .accessibilityHint("Táhněte pro pohyb, směr nahoru je sever")
    }
}
