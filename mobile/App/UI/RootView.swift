import SwiftUI

enum AppTab: Hashable { case map, routes, joystick, saved, settings }

struct RootView: View {
    @State private var tab: AppTab = .map
    @Environment(SimulationController.self) private var sim

    var body: some View {
        TabView(selection: $tab) {
            Tab("Mapa", systemImage: "map.fill", value: .map) { MapScreen() }
            Tab("Trasy", systemImage: "point.topleft.down.to.point.bottomright.curvepath.fill", value: .routes) { RoutesScreen(openMap: { tab = .map }) }
            Tab("Joystick", systemImage: "gamecontroller.fill", value: .joystick) { JoystickScreen() }
            Tab("Uložené", systemImage: "star.fill", value: .saved) { SavedScreen(openMap: { tab = .map }) }
            Tab("Nastavení", systemImage: "gearshape.fill", value: .settings) { SettingsScreen() }
        }
        .sensoryFeedback(.selection, trigger: tab)
    }
}
