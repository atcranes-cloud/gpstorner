import SwiftUI
import SwiftData
import CoreLocation
import UIKit
import GPSTornerCore

struct SettingsScreen: View {
    @Environment(AppSettings.self) private var settings
    @Environment(DeviceLinkManager.self) private var link
    @Environment(RealLocationMonitor.self) private var real
    @Environment(SimulationController.self) private var sim
    @Environment(\.modelContext) private var context
    @State private var confirmWipe = false

    var body: some View {
        @Bindable var settings = settings
        NavigationStack {
            List {
                Section {
                    NavigationLink { DeviceLinkScreen() } label: {
                        Label { VStack(alignment: .leading) { Text("Poloha iPhonu (systémová)"); Text(link.outputEnabled ? link.state.title : "Vypnuto – simulace jen v aplikaci").font(.caption).foregroundStyle(.secondary) } }
                        icon: { Image(systemName: "iphone.radiowaves.left.and.right").foregroundStyle(.tint) }
                    }
                    NavigationLink { CompatibilityView() } label: { Label("Co funguje bez počítače", systemImage: "checklist") }
                } header: { Text("Výstup simulace") } footer: {
                    Text("Bez nastavení systémové polohy se simulace zobrazuje jen v GPSTorner.")
                }

                Section("Simulace") {
                    Toggle("Haptická odezva", isOn: $settings.haptics)
                    Toggle("Live Activity a Dynamic Island", isOn: $settings.liveActivities)
                    Toggle("Zobrazit skutečnou polohu", isOn: $settings.showRealLocation)
                    Toggle("3D mapa", isOn: $settings.mapStyle3D)
                    VStack(alignment: .leading) {
                        Text("Zrychlení času letu: \(Int(settings.flightTimeScale))×")
                        Slider(value: $settings.flightTimeScale, in: 1...60, step: 1)
                    }
                }

                Section {
                    Toggle("Běh na pozadí", isOn: $settings.backgroundKeepAlive)
                } header: { Text("Pozadí a zamčený displej") } footer: {
                    Text("Jen když je zapnutá systémová poloha: GPSTorner si nechá od iOS posílat polohu s nízkou přesností, aby zůstal aktivní (modrý indikátor ve stavovém řádku, vyšší spotřeba). iOS přesto může aplikaci kdykoli ukončit. Samotná simulace v aplikaci na pozadí nic nespotřebovává.")
                }

                Section("Oprávnění") {
                    LabeledContent("Poloha", value: authText)
                    if real.authorization == .notDetermined { Button("Povolit polohu") { real.requestPermission() } }
                    if real.authorization == .denied || real.authorization == .restricted {
                        Button("Otevřít Nastavení iOS") { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }
                    }
                }

                Section {
                    Label("Žádný účet, žádné reklamy, žádné předplatné, žádné limity.", systemImage: "checkmark.shield.fill")
                    Label("Historie a místa jsou uložené jen v tomto iPhonu. GPSTorner nemá server a nic neodesílá.", systemImage: "lock.iphone")
                    Label("Apple ID ani heslo aplikace nikdy nežádá a neukládá.", systemImage: "key.slash")
                    if let e = AppSettings.storeError { Label("Úložiště nešlo otevřít, data se teď neukládají: \(e)", systemImage: "exclamationmark.triangle").foregroundStyle(.red) }
                    Button("Smazat všechna data GPSTorner", role: .destructive) { confirmWipe = true }
                } header: { Text("Soukromí") }

                Section("O aplikaci") {
                    LabeledContent("Verze", value: (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "1.0")
                    LabeledContent("Systémová poloha v sestavě", value: DeviceLinkManager.isAvailableInBuild ? "ano (idevice)" : "ne")
                    Text("Open-source součásti: idevice (MIT, Jackson Coxson), letiště OurAirports (public domain), mapy a trasy Apple MapKit.").font(.caption).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Nastavení")
            .confirmationDialog("Smazat místa, trasy, historii a párovací soubor?", isPresented: $confirmWipe, titleVisibility: .visible) {
                Button("Smazat vše", role: .destructive, action: wipe)
            }
        }
    }

    private var authText: String {
        switch real.authorization {
        case .authorizedAlways: "Vždy"
        case .authorizedWhenInUse: "Při používání"
        case .denied: "Zamítnuto"
        case .restricted: "Omezeno"
        default: "Nezjištěno"
        }
    }

    private func wipe() {
        sim.reset()
        try? context.delete(model: Place.self)
        try? context.delete(model: SavedRoute.self)
        try? context.delete(model: HistoryItem.self)
        try? context.save()
        link.deletePairingFile()
        link.ddi.delete()
        ScheduleManager.shared.reschedule()
    }
}

/// In-app compatibility overview (same content as docs/COMPATIBILITY.cs.md).
struct CompatibilityView: View {
    var body: some View {
        List {
            Section("Funguje jen na iPhonu, bez počítače") {
                row("Mapa, vyhledávání adres a souřadnic, oblíbená místa, historie", true)
                row("Všechny režimy pohybu v aplikaci (teleport, chůze, běh, kolo, auto, let, joystick, procházka, trasy)", true)
                row("Trasy s více zastávkami, plánování, GPX import/export", true)
                row("Widget, Live Activity, Dynamic Island", true)
                row("Systémová poloha (experimentální) – po jednorázovém nastavení: Vývojářský režim + LocalDevVPN nebo WireGuard + párovací soubor", true)
            }
            Section("Vyžaduje Mac") {
                row("První instalace aplikace (Xcode)", false)
                row("Obnova podpisu každých 7 dní (bezplatný Apple účet) – nebo 1× ročně s placeným účtem", false)
                row("Vytvoření párovacího souboru (jednorázově; na iOS 27 lze i bez Macu nástroji třetích stran)", false)
            }
            Section("Nelze vůbec (omezení iOS)") {
                row("Trvalá systémová poloha po ukončení aplikace nebo restartu iPhonu", false)
                row("Samostatné spuštění naplánované trasy, když je aplikace zavřená (jen oznámení)", false)
                row("Změna polohy bez Vývojářského režimu nebo bez jailbreaku jinou cestou", false)
            }
        }
        .navigationTitle("Kompatibilita")
    }

    private func row(_ t: String, _ ok: Bool) -> some View {
        Label(t, systemImage: ok ? "checkmark.circle.fill" : "laptopcomputer").foregroundStyle(.primary)
            .symbolRenderingMode(.multicolor)
    }
}
