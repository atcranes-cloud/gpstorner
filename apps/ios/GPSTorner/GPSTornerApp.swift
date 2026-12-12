import SwiftUI

/// GPSTorner for iPhone – a location *checker*, not a location changer.
/// iOS does not allow any App Store or sideloaded app to change the system location. The location of your
/// own iPhone is simulated from a Mac with Apple's developer tools (`xcrun devicectl … simulate location`),
/// driven by the GPSTorner desktop app. This app shows what iOS currently reports to apps, so you can verify it.
@main
struct GPSTornerApp: App {
    @StateObject private var monitor = LocationMonitor()

    var body: some Scene {
        WindowGroup {
            TabView {
                MonitorView()
                    .tabItem { Label("Location", systemImage: "location.viewfinder") }
                SetupView()
                    .tabItem { Label("Setup", systemImage: "checklist") }
            }
            .environmentObject(monitor)
            .tint(Color("AccentColor"))
            .preferredColorScheme(.dark)
        }
    }
}
