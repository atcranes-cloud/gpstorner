import SwiftUI
import SwiftData

@main
struct GPSTornerMobileApp: App {
    @State private var sim = SimulationController()
    @State private var realLocation = RealLocationMonitor()
    @State private var deviceLink = DeviceLinkManager()
    @State private var settings = AppSettings()
    @Environment(\.scenePhase) private var scenePhase

    let container: ModelContainer = {
        do {
            return try ModelContainer(for: Place.self, SavedRoute.self, HistoryItem.self)
        } catch {
            // A broken store must never brick the app: fall back to an in-memory store and tell the user in Settings.
            AppSettings.storeError = error.localizedDescription
            return try! ModelContainer(for: Place.self, SavedRoute.self, HistoryItem.self, configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        }
    }()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(sim)
                .environment(realLocation)
                .environment(deviceLink)
                .environment(settings)
                .tint(Color("AccentColor"))
                .task {
                    sim.attach(realLocation: realLocation, deviceLink: deviceLink, settings: settings, context: container.mainContext)
                    ScheduleManager.shared.attach(sim: sim, context: container.mainContext)
                }
                .onOpenURL { url in sim.handleOpenURL(url) }
        }
        .modelContainer(container)
        .onChange(of: scenePhase) { _, phase in
            sim.scenePhaseChanged(phase)
            if phase == .active { ScheduleManager.shared.checkDue() }
        }
    }
}
