import SwiftUI
import UniformTypeIdentifiers
import GPSTornerCore

/// Setup and live status of the real system-location integration. Every step shows what is verified.
struct DeviceLinkScreen: View {
    @Environment(DeviceLinkManager.self) private var link
    @Environment(RealLocationMonitor.self) private var real
    @Environment(SimulationController.self) private var sim
    @State private var importing = false
    @State private var vpnOK: Bool?
    @State private var probing = false
    @State private var devModeConfirmed = UserDefaults.standard.bool(forKey: "devModeConfirmed")
    @State private var showAdvanced = false

    var body: some View {
        @Bindable var link = link
        List {
            Section {
                Label {
                    Text("Tato funkce mění polohu, kterou iOS hlásí všem aplikacím, přes vývojářskou službu Apple (tutéž, kterou používá Xcode). Je experimentální: úspěch se zobrazí jen tehdy, když ho potvrdí Core Location.")
                        .font(.callout)
                } icon: { Image(systemName: "flask.fill").foregroundStyle(.orange) }
                if !DeviceLinkManager.isAvailableInBuild {
                    Label("Tato sestava aplikace neobsahuje knihovnu idevice – funguje jen simulace v aplikaci.", systemImage: "xmark.octagon.fill").foregroundStyle(.red)
                }
            }

            Section("1. Vývojářský režim") {
                step(done: devModeConfirmed, title: "Vývojářský režim je zapnutý",
                     detail: "Nastavení › Soukromí a zabezpečení › Vývojářský režim › Zapnout, restart iPhonu. Volba se objeví až po první instalaci z Xcode.")
                Toggle("Potvrzuji, že je zapnutý", isOn: $devModeConfirmed).onChange(of: devModeConfirmed) { _, v in UserDefaults.standard.set(v, forKey: "devModeConfirmed") }
            }

            Section {
                Picker("Místní VPN", selection: $link.vpn) {
                    ForEach(LoopbackVPN.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                .onChange(of: link.vpn) { _, _ in vpnOK = nil }
                if link.vpn == .wireGuard {
                    step(done: vpnOK == true, title: vpnOK == nil ? "WireGuard – neotestováno" : (vpnOK! ? "WireGuard tunel funguje" : "WireGuard tunel nepřenáší data"),
                         detail: "Oficiální aplikace WireGuard z App Store (dostupná i v Česku). 1) Uložte tunel tlačítkem níže a otevřete ho ve WireGuardu. 2) Ve WireGuardu zapněte tunel „GPSTorner“. Tunel vede jen na 127.0.0.1 uvnitř iPhonu – internet ani data jím neprocházejí. Funguje jen, když běží GPSTorner (most em_proxy je uvnitř aplikace).")
                    if let url = WireGuardLoopback.configURL {
                        ShareLink(item: url) { Label("Uložit tunel pro WireGuard (.conf)", systemImage: "square.and.arrow.up") }
                    }
                    if !WireGuardLoopback.isAvailableInBuild {
                        Label("Tato sestava neobsahuje WireGuard most (em_proxy).", systemImage: "xmark.octagon.fill").foregroundStyle(.red)
                    }
                } else if link.vpn == .karing {
                    step(done: vpnOK == true, title: vpnOK == nil ? "Karing – neotestováno" : (vpnOK! ? "Karing přenáší data" : "Karing nepřenáší data"),
                         detail: "Bezplatná aplikace Karing z App Store. V Karingu: Nastavení › TUN › Loopback adresa (Loopback Address) = 10.7.0.1, pak se připojte. Žádný server ani předplatné GPSTorner nepotřebuje. Na rozdíl od WireGuardu běží i bez sítě, takže umí připojení na samotných mobilních datech (viz níže). Nastavení Karingu jsme na iPhonu zatím neověřili.")
                    Link(destination: URL(string: "https://apps.apple.com/app/karing/id6472431552")!) { Label("Karing v App Store", systemImage: "arrow.down.app") }
                } else {
                    step(done: vpnOK == true, title: vpnOK == nil ? "LocalDevVPN – neotestováno" : (vpnOK! ? "LocalDevVPN je připojená" : "LocalDevVPN není připojená"),
                         detail: "Bezplatná aplikace z App Store (v některých zemích, např. v Česku, nedostupná – pak zvolte WireGuard). Vytvoří místní VPN, přes kterou GPSTorner mluví s vlastním iPhonem (žádná data neodcházejí ven). Zapněte ji před připojením.")
                }
                Button {
                    probing = true
                    Task { vpnOK = await link.probeVPN(); probing = false }
                } label: {
                    HStack { Text(probing ? "Testuji… (až 30 s)" : "Otestovat spojení"); if probing { Spacer(); ProgressView() } }
                }
                .disabled(probing)
                if link.vpn != .wireGuard {
                    Toggle("Na mobilních datech vypínat data automaticky", isOn: $link.autoDataSwitch)
                    if link.autoDataSwitch {
                        Text("iOS odmítá nové spojení přes mobilní data. GPSTorner proto při připojování spustí zkratku „\(DeviceLinkManager.shortcutDataOff)“, připojí se a pak zkratku „\(DeviceLinkManager.shortcutDataOn)“. Vytvořte si je jednou v aplikaci Zkratky: 1) akce „Nastavit mobilní data“ = Vypnuto, pak „Otevřít aplikaci“ GPSTorner; 2) totéž se Zapnuto. Data jsou vypnutá jen pár sekund.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
            } header: { Text("2. Místní VPN") }

            Section {
                step(done: link.store.hasRemotePairing,
                     title: link.store.hasRemotePairing ? "Spárováno přímo v iPhonu" : "Spárovat přímo v iPhonu (iOS 27, bez počítače)",
                     detail: "Doporučeno. Klepněte níže, pak otevřete Nastavení › Soukromí a zabezpečení › Vývojářský režim a klepněte na „Spárovat s GPSTorner“ (Pair with GPSTorner). GPSTorner mezitím běží na pozadí. Klíč zůstává jen v GPSTorneru.")
                switch link.onDevicePairing.phase {
                case .idle, .success:
                    Button(link.store.hasRemotePairing ? "Spárovat znovu" : "Spárovat přímo v iPhonu") {
                        real.setBackgroundKeepAlive(true)
                        link.onDevicePairing.start()
                    }
                case .waiting:
                    HStack { ProgressView(); Text("Čekám… Otevřete Nastavení › Soukromí a zabezpečení › Vývojářský režim › Spárovat s GPSTorner").font(.callout) }
                    Button("Zrušit", role: .cancel) { link.onDevicePairing.cancel() }
                case .pairing:
                    HStack { ProgressView(); Text("Párování probíhá – potvrďte na iPhonu, pokud se zeptá.").font(.callout) }
                case .failed(let m):
                    Label(m, systemImage: "xmark.octagon.fill").foregroundStyle(.red).font(.footnote)
                    Button("Zkusit znovu") { real.setBackgroundKeepAlive(true); link.onDevicePairing.start() }
                }
                if case .success(let name) = link.onDevicePairing.phase {
                    Label("Spárováno s \(name).", systemImage: "checkmark.seal.fill").foregroundStyle(.green)
                }
                DisclosureGroup("Starší způsob: párovací soubor z Macu / iloaderu") {
                    Text(link.store.hasLockdownFile ? "Soubor načten. Na iOS 27 ho iPhone přes síť odmítá („Broken pipe“) – použijte párování výše." : "Pro iOS 26 a starší. Na iOS 27 nefunguje.")
                        .font(.caption).foregroundStyle(.secondary)
                    Button(link.store.hasLockdownFile ? "Nahradit párovací soubor" : "Načíst párovací soubor") { importing = true }
                }
                if link.store.hasPairingFile {
                    Button("Smazat párování", role: .destructive) { link.deletePairingFile() }
                }
            } header: { Text("3. Párování") }
            .onChange(of: link.onDevicePairing.phase) { _, p in
                if !p.isRunning { sim.applyBackgroundPolicy() }
            }

            Section {
                step(done: link.ddi.isDownloaded, title: link.ddi.isDownloaded ? "Vývojářský obraz stažen" : "Vývojářský obraz se stáhne při prvním připojení",
                     detail: "Apple Developer Disk Image (cca 20 MB). iPhone si jeho podpis ověří u Apple. Potřeba jen jednou, pak funguje i bez internetu do restartu iPhonu.")
                if let p = link.ddiDownloadProgress { ProgressView(value: p) }
            } header: { Text("4. Vývojářský obraz") }

            Section {
                Toggle(isOn: $link.outputEnabled) { Label("Měnit polohu iPhonu", systemImage: "location.circle.fill") }
                    .disabled(!link.store.hasPairingFile || !DeviceLinkManager.isAvailableInBuild)
                HStack {
                    Text("Stav")
                    Spacer()
                    if case .connecting = link.state { ProgressView().padding(.trailing, 4) }
                    Text(link.state.title).foregroundStyle(stateColor).multilineTextAlignment(.trailing)
                }
                if link.outputEnabled, link.state != .connected {
                    Button("Připojit znovu") { Task { await link.connect() } }
                }
            } header: { Text("5. Připojení") } footer: {
                if link.cellularOnly && link.state != .connected {
                    Text("Jste jen na mobilních datech. " + DeviceLinkManager.cellularHelp)
                }
            }

            Section {
                LabeledContent("Simulovaná poloha", value: sim.simulatedPosition.map { Format.coordinate($0, digits: 5) } ?? "–")
                LabeledContent("Core Location hlásí", value: real.point.map { Format.coordinate($0, digits: 5) } ?? (real.authorized ? "čekám…" : "bez oprávnění"))
                LabeledContent("iOS označuje jako simulovanou", value: real.isSimulated.map { $0 ? "ano" : "ne" } ?? "–")
                HStack { Image(systemName: sim.truth.symbol).foregroundStyle(sim.truth.color); Text(sim.truth.title).bold() }
                if !real.authorized { Button("Povolit přístup k poloze") { real.requestPermission(); real.start() } }
            } header: { Text("6. Ověření") } footer: {
                Text("„Ověřeno“ znamená, že Core Location vrací simulované souřadnice (do 60 m) – tedy je vidí i ostatní aplikace.")
            }

            Section("Omezení (pravdivě)") {
                bullet("Simulace v iOS trvá jen dokud GPSTorner drží spojení. Když iOS aplikaci uspí nebo ukončí, poloha se může vrátit na skutečnou – stav to ukáže při dalším otevření.")
                bullet("Po restartu iPhonu je třeba GPSTorner znovu otevřít a připojit (vývojářský obraz se připojí znovu).")
                bullet("S WireGuardem musí GPSTorner běžet (most em_proxy je uvnitř aplikace). Když ho iOS ukončí, tunel přestane přenášet data, dokud aplikaci znovu neotevřete.")
                bullet("Na samotných mobilních datech iOS nové spojení odmítá (ověřeno na iPhonu). Bez Wi-Fi to jde jen s Karingem (nebo LocalDevVPN) a krátkým vypnutím dat – automaticky přes Zkratky. WireGuard se bez sítě sám vypne, s ním je potřeba na chvíli jakákoli Wi-Fi. Vývojářský obraz se po restartu iPhonu jednou podepisuje přes internet.")
                bullet("Změna kódu iPhonu nebo „Resetovat polohu a soukromí“ párovací soubor zneplatní.")
                bullet("Podpis aplikace z bezplatného Apple účtu platí 7 dní, pak je nutné ji z Macu znovu nainstalovat.")
            }

            Section {
                DisclosureGroup("Pokročilé", isExpanded: $showAdvanced) {
                    TextField("Adresa zařízení", text: $link.host).font(.body.monospaced()).textInputAutocapitalization(.never)
                    Button("Smazat stažený vývojářský obraz", role: .destructive) { link.ddi.delete() }
                }
            }

            if !link.log.isEmpty {
                Section("Záznam") {
                    ForEach(Array(link.log.suffix(40).enumerated()), id: \.offset) { _, l in Text(l).font(.caption.monospaced()) }
                }
            }
        }
        .navigationTitle("Poloha iPhonu")
        .fileImporter(isPresented: $importing, allowedContentTypes: [.propertyList, .xml, .data, UTType(filenameExtension: "mobiledevicepairing") ?? .data]) { r in
            if case let .success(url) = r { link.importPairingFile(from: url) }
        }
        .task { real.start() }
    }

    private var stateColor: Color {
        switch link.state {
        case .connected: .green
        case .failed: .red
        case .connecting: .orange
        default: .secondary
        }
    }

    private func step(done: Bool, title: String, detail: String) -> some View {
        Label {
            VStack(alignment: .leading, spacing: 3) { Text(title).font(.body.weight(.semibold)); Text(detail).font(.caption).foregroundStyle(.secondary) }
        } icon: {
            Image(systemName: done ? "checkmark.circle.fill" : "circle").foregroundStyle(done ? .green : .secondary)
        }
    }

    private func bullet(_ s: String) -> some View {
        Label(s, systemImage: "exclamationmark.circle").font(.footnote)
    }
}
