import SwiftUI
import UIKit
import SwiftData
import Observation
import WidgetKit
import GPSTornerCore

/// What actually happens with the simulated coordinate – shown everywhere, never guessed.
enum OutputTruth: Equatable {
    /// Only GPSTorner's own map moves. iOS and other apps see the real location.
    case inAppOnly
    /// Sent to iOS through the developer service; waiting for Core Location to confirm.
    case sentUnverified
    /// Core Location reports the simulated coordinate (and marks it as simulated).
    case verified
    /// The developer service failed – the system location is NOT changed.
    case failed(String)

    var title: String {
        switch self {
        case .inAppOnly: "Jen v aplikaci"
        case .sentUnverified: "Odesláno do iOS – ověřuji"
        case .verified: "Poloha iPhonu změněna – ověřeno"
        case .failed: "Chyba – poloha iPhonu nezměněna"
        }
    }

    var detail: String {
        switch self {
        case .inAppOnly: "Simulace běží pouze na mapě GPSTorner. Ostatní aplikace vidí skutečnou polohu."
        case .sentUnverified: "Souřadnice odeslány vývojářské službě iOS. Čekám, až je Core Location skutečně ohlásí."
        case .verified: "Core Location hlásí simulovanou polohu – vidí ji i ostatní aplikace."
        case .failed(let m): m
        }
    }

    var symbol: String {
        switch self {
        case .inAppOnly: "iphone.slash"
        case .sentUnverified: "antenna.radiowaves.left.and.right"
        case .verified: "checkmark.seal.fill"
        case .failed: "exclamationmark.triangle.fill"
        }
    }

    var color: Color {
        switch self {
        case .inAppOnly: .orange
        case .sentUnverified: .yellow
        case .verified: .green
        case .failed: .red
        }
    }

    var liveCode: String {
        switch self {
        case .verified: "verified"
        case .sentUnverified: "sent"
        default: "app"
        }
    }
}

@Observable
@MainActor
final class SimulationController {
    // Public state for the UI
    private(set) var engine: SimulationEngine?
    private(set) var sample: SimulationSample?
    private(set) var mode: SimulationMode = .teleport
    private(set) var startedAt: Date?
    private(set) var isPaused = false
    private(set) var routePath: [GeoPoint] = []
    private(set) var walkArea: WalkArea?
    private(set) var placeName: String?
    private(set) var notice: String?
    private(set) var isBusy = false
    var speedKmh: Double = 5 { didSet { engine?.setSpeed(speedKmh.kmhToMs) } }

    /// Position GPSTorner is simulating (nil = no simulation, real location applies).
    var simulatedPosition: GeoPoint? { sample?.position }
    var isActive: Bool { engine != nil }
    var isMoving: Bool { engine != nil && mode != .teleport && !(sample?.finished ?? true) }

    private weak var realLocation: RealLocationMonitor?
    private weak var deviceLink: DeviceLinkManager?
    private weak var settings: AppSettings?
    private var context: ModelContext?
    private var loop: Task<Void, Never>?
    private var lastTick = ContinuousClock.now
    private var lastSent: (GeoPoint, ContinuousClock.Instant)?
    private var lastLiveUpdate = ContinuousClock.now
    private var lastSnapshot = ContinuousClock.now
    private var finishedHandled = false
    let liveActivity = LiveActivityManager()
    let haptic = Haptics()

    func attach(realLocation: RealLocationMonitor, deviceLink: DeviceLinkManager, settings: AppSettings, context: ModelContext) {
        self.realLocation = realLocation; self.deviceLink = deviceLink; self.settings = settings; self.context = context
        // Closing GPSTorner from the app switcher: end the Live Activity / Dynamic Island and mark the widget inactive.
        // (iOS only tells a running app; a suspended one is caught by the short stale dates instead.)
        NotificationCenter.default.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.appWillTerminate() }
        }
        if engine == nil { writeSnapshot(force: true) }
        if settings.showRealLocation { realLocation.start() }
    }

    // MARK: - Truth

    var truth: OutputTruth {
        guard let link = deviceLink, link.outputEnabled else { return .inAppOnly }
        if case .failed(let m) = link.state { return .failed("Vývojářská služba selhala: \(m). Poloha iPhonu se nezměnila.") }
        guard link.state == .connected, let p = simulatedPosition, link.lastSentAt != nil else { return .inAppOnly }
        return realLocation?.verifies(p) == true ? .verified : .sentUnverified
    }

    // MARK: - Starting simulations

    /// Teleport – "Move Here".
    func moveHere(_ p: GeoPoint, name: String? = nil) {
        start(mode: .teleport, plan: .teleport(p), path: [], name: name)
        record(title: name ?? Format.coordinate(p, digits: 5), point: p, mode: .teleport)
    }

    /// Travel from the current (simulated, else real) position to `dest` with walking/running/cycling/driving.
    func travel(to dest: GeoPoint, mode: SimulationMode, name: String? = nil) async {
        guard let from = simulatedPosition ?? realLocation?.point else {
            notice = "Nejdřív nastavte výchozí bod (Teleport) nebo povolte polohu."
            return
        }
        isBusy = true
        defer { isBusy = false }
        let r = await Routing.route(from: from, to: dest, mode: mode)
        notice = r.note
        let speed = speedFor(mode)
        start(mode: mode, plan: .route(points: r.points, options: .init(speed: speed.kmhToMs, accel: mode.acceleration)), path: r.points, name: name)
    }

    func startRoute(_ route: SavedRoute) {
        let g = route.geometry
        guard g.count >= 2 else { notice = "Trasa nemá dost bodů."; return }
        speedKmh = route.speedKmh
        route.lastRunAt = .now
        start(mode: route.mode, plan: .route(points: g, options: .init(speed: route.speedKmh.kmhToMs, accel: route.mode.acceleration, stops: route.stops, roundTrip: route.roundTrip, loop: route.loop)), path: g, name: route.name, keepSpeed: true)
    }

    func startPath(_ points: [GeoPoint], mode: SimulationMode, name: String?) {
        guard points.count >= 2 else { return }
        start(mode: mode, plan: .route(points: points, options: .init(speed: speedFor(mode).kmhToMs, accel: mode.acceleration)), path: points, name: name)
    }

    func startFlight(from: Airport, to: Airport) {
        do {
            let plan = try FlightPlan(from: from.point, to: to.point, elevFrom: from.elevationM ?? 0, elevTo: to.elevationM ?? 0)
            start(mode: .flight, plan: .flight(plan, timeScale: settings?.flightTimeScale ?? 1), path: Geo.greatCirclePath(from.point, to.point), name: "\(from.iata) → \(to.iata)")
        } catch {
            notice = "Letiště jsou příliš blízko (méně než 5 km)."
        }
    }

    func startFlight(from: GeoPoint, to: GeoPoint, name: String?) {
        guard let plan = try? FlightPlan(from: from, to: to) else { notice = "Cíl je příliš blízko pro let (méně než 5 km)."; return }
        start(mode: .flight, plan: .flight(plan, timeScale: settings?.flightTimeScale ?? 1), path: Geo.greatCirclePath(from, to), name: name)
    }

    func startWalkAround(center: GeoPoint, radius: Double, durationMin: Double?) {
        let area = WalkArea.circle(center: center, radius: radius)
        let w = WalkAround(area: area, start: simulatedPosition, speed: speedFor(.walkAround).kmhToMs, durationSec: durationMin.map { $0 * 60 }, pauseAtWaypointSec: 5)
        walkArea = area
        start(mode: .walkAround, plan: .walkAround(w), path: [], name: "Procházka \(Int(radius)) m", keepArea: true)
    }

    private(set) var joystick: JoystickController?

    func startJoystick(at p: GeoPoint?) {
        guard let start = p ?? simulatedPosition ?? realLocation?.point else { notice = "Nejdřív zvolte výchozí bod na mapě."; return }
        let j = JoystickController(start: start, maxSpeed: speedFor(.joystick).kmhToMs, accel: 3)
        joystick = j
        self.start(mode: .joystick, plan: .joystick(j), path: [], name: "Joystick")
    }

    func joystickInput(x: Double, y: Double) { joystick?.setInput(x: x, y: y) }

    private func speedFor(_ m: SimulationMode) -> Double {
        // The speed slider applies to the mode the user picked; switching mode resets to its default speed.
        if mode == m { return speedKmh }
        speedKmh = m.defaultSpeedKmh
        return speedKmh
    }

    func selectMode(_ m: SimulationMode) {
        if m != .teleport { speedKmh = m.defaultSpeedKmh }
        mode = m
        haptic.select(settings)
    }

    private func start(mode m: SimulationMode, plan: SimulationPlan, path: [GeoPoint], name: String?, keepSpeed: Bool = false, keepArea: Bool = false) {
        let previousTravel = engine != nil
        if !keepArea { walkArea = nil }
        if m != .joystick { joystick = nil }
        let e = SimulationEngine(mode: m, plan: plan)
        if !keepSpeed, m != .teleport, m != .flight { e.setSpeed(speedKmh.kmhToMs) }
        engine = e
        mode = m
        routePath = path
        placeName = name
        sample = e.step(0)
        isPaused = false
        finishedHandled = false
        if !previousTravel || startedAt == nil { startedAt = .now }
        lastTick = .now
        lastSent = nil
        haptic.success(settings)
        pushOutputs(force: true)
        if m != .teleport { startLoop() } else { stopLoop(); startKeepAliveLoop() }
        if settings?.liveActivities == true { liveActivity.start(startedAt: startedAt ?? .now, state: liveState()) }
        writeSnapshot(force: true)
        applyBackgroundPolicy()
    }

    // MARK: - Control

    func togglePause() {
        isPaused.toggle()
        lastTick = .now
        haptic.tap(settings)
    }

    /// Stop moving but keep the last simulated position (teleport there).
    func stopMoving() {
        guard let p = simulatedPosition else { return }
        if let s = sample, mode != .teleport { record(title: placeName ?? mode.title, point: p, mode: mode, distance: s.travelled, duration: Date().timeIntervalSince(startedAt ?? .now)) }
        let e = SimulationEngine(mode: .teleport, plan: .teleport(p))
        engine = e; mode = .teleport; sample = e.step(0); routePath = []; walkArea = nil; joystick = nil
        stopLoop(); startKeepAliveLoop()
        pushOutputs(force: true)
        writeSnapshot(force: true)
    }

    /// Instant Reset – ends every simulation and clears the simulated location on the iPhone.
    func reset() {
        stopLoop()
        engine = nil; sample = nil; routePath = []; walkArea = nil; joystick = nil; startedAt = nil; placeName = nil; isPaused = false; notice = nil
        deviceLink?.clear()
        liveActivity.end()
        writeSnapshot(force: true)
        applyBackgroundPolicy()
        haptic.warning(settings)
    }

    func dismissNotice() { notice = nil }

    // MARK: - Loop

    private func startLoop() {
        loop?.cancel()
        lastTick = .now
        loop = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(200))
                self?.tick()
            }
        }
    }

    /// Teleport keeps re-sending the coordinate so the developer service connection stays fresh.
    private func startKeepAliveLoop() {
        loop?.cancel()
        loop = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                self?.pushOutputs(force: false)
            }
        }
    }

    private func stopLoop() { loop?.cancel(); loop = nil }

    private func tick() {
        let now = ContinuousClock.now
        let dt = Double((now - lastTick).components.attoseconds) / 1e18 + Double((now - lastTick).components.seconds)
        lastTick = now
        guard let e = engine, !isPaused else { pushOutputs(force: false); return }
        sample = e.step(dt)
        pushOutputs(force: false)
        if let s = sample, s.finished, !finishedHandled {
            finishedHandled = true
            haptic.success(settings)
            record(title: placeName ?? mode.title, point: s.position, mode: mode, distance: s.travelled, duration: Date().timeIntervalSince(startedAt ?? .now))
            stopLoop(); startKeepAliveLoop()
        }
    }

    private func pushOutputs(force: Bool) {
        guard let s = sample else { return }
        let now = ContinuousClock.now
        // Developer service: max 1 Hz, re-send at least every 4 s (keeps the session alive).
        if let link = deviceLink, link.outputEnabled {
            let due: Bool
            if let ls = lastSent { due = force || (now - ls.1) >= .seconds(4) || ((now - ls.1) >= .seconds(1) && Geo.distance(ls.0, s.position) > 0.3) }
            else { due = true }
            if due { link.send(s.position); lastSent = (s.position, now) }
        }
        if force || now - lastLiveUpdate >= .seconds(5) {
            lastLiveUpdate = now
            if settings?.liveActivities == true { liveActivity.update(liveState()) }
        }
        writeSnapshot(force: force)
    }

    private func liveState() -> GPSTornerActivityAttributes.ContentState {
        let s = sample
        return .init(modeTitle: mode.title, modeSymbol: mode.symbol, status: placeName ?? s?.status ?? "", speedKmh: (s?.speed ?? 0) * 3.6,
                     travelledM: s?.travelled ?? 0, lat: s?.position.lat ?? 0, lng: s?.position.lng ?? 0, progress: s?.progress, output: truth.liveCode)
    }

    private func appWillTerminate() {
        deviceLink?.clear()
        liveActivity.end()
        LiveActivityManager.endAll()
        SharedSnapshot(active: false, modeTitle: "Neaktivní", modeSymbol: "location.slash", output: "app", lat: nil, lng: nil,
                       placeName: nil, startedAt: nil, updatedAt: .now).save()
        WidgetCenter.shared.reloadAllTimelines()
        // Give ActivityKit a moment to deliver the end before the process goes away.
        RunLoop.current.run(until: Date().addingTimeInterval(0.5))
    }

    private func writeSnapshot(force: Bool) {
        let now = ContinuousClock.now
        guard force || now - lastSnapshot >= .seconds(30) else { return }
        lastSnapshot = now
        SharedSnapshot(active: engine != nil, modeTitle: engine != nil ? mode.title : "Neaktivní", modeSymbol: engine != nil ? mode.symbol : "location.slash",
                       output: truth.liveCode, lat: simulatedPosition?.lat, lng: simulatedPosition?.lng, placeName: placeName, startedAt: startedAt, updatedAt: .now).save()
        if force { WidgetCenter.shared.reloadAllTimelines() }
    }

    // MARK: - Background

    func scenePhaseChanged(_ phase: ScenePhase) {
        if phase == .active { lastTick = .now; pushOutputs(force: true) }
        applyBackgroundPolicy()
    }

    /// Keep running in the background only when it matters: a developer-service simulation is active.
    func applyBackgroundPolicy() {
        // Also while the iPhone is being paired: the user is in Settings and GPSTorner must stay awake to answer.
        let pairing = deviceLink?.onDevicePairing.phase.isRunning ?? false
        let wants = pairing || (engine != nil && (deviceLink?.outputEnabled ?? false) && (settings?.backgroundKeepAlive ?? false))
        realLocation?.setBackgroundKeepAlive(wants)
    }

    // MARK: - History & deep links

    private func record(title: String, point: GeoPoint, mode: SimulationMode, distance: Double = 0, duration: Double = 0) {
        guard let ctx = context else { return }
        ctx.insert(HistoryItem(title: title, point: point, mode: mode, distance: distance, duration: duration))
        // keep history bounded
        if let all = try? ctx.fetch(FetchDescriptor<HistoryItem>(sortBy: [SortDescriptor(\.date, order: .reverse)])), all.count > 500 {
            all.dropFirst(500).forEach { ctx.delete($0) }
        }
        try? ctx.save()
    }

    /// gpstorner://reset  ·  gpstorner://teleport?lat=..&lng=..
    func handleOpenURL(_ url: URL) {
        guard url.scheme == "gpstorner" else { return }
        let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func v(_ n: String) -> Double? { q.first { $0.name == n }?.value.flatMap(Double.init) }
        switch url.host {
        case "reset": reset()
        case "teleport": if let la = v("lat"), let lo = v("lng"), GeoPoint(lat: la, lng: lo).isValid { moveHere(GeoPoint(lat: la, lng: lo)) }
        default: break
        }
    }
}

/// Haptic feedback that respects the user's setting.
@MainActor
final class Haptics {
    private let notify = UINotificationFeedbackGenerator()
    private let impact = UIImpactFeedbackGenerator(style: .medium)
    private let selection = UISelectionFeedbackGenerator()
    func success(_ s: AppSettings?) { if s?.haptics ?? true { notify.notificationOccurred(.success) } }
    func warning(_ s: AppSettings?) { if s?.haptics ?? true { notify.notificationOccurred(.warning) } }
    func tap(_ s: AppSettings?) { if s?.haptics ?? true { impact.impactOccurred() } }
    func select(_ s: AppSettings?) { if s?.haptics ?? true { selection.selectionChanged() } }
}
