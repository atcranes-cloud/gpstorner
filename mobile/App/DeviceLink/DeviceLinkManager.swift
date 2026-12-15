import Foundation
import UIKit
import Network
import Observation
import GPSTornerCore

enum DeviceLinkState: Equatable {
    case notConfigured
    case idle
    case connecting(String)
    case connected
    case failed(String)

    var title: String {
        switch self {
        case .notConfigured: "Nenastaveno"
        case .idle: "Připraveno, nepřipojeno"
        case .connecting(let s): s
        case .connected: "Připojeno k vývojářské službě"
        case .failed(let m): "Chyba: \(m)"
        }
    }
}

/// Changes the iPhone's *system* location through Apple's developer location-simulation service
/// (the same service Xcode uses), reached on-device via a loopback VPN (LocalDevVPN) and your own pairing record.
/// Status: EXPERIMENTAL – GPSTorner only claims success when Core Location confirms it.
@Observable
@MainActor
final class DeviceLinkManager {
    private(set) var state: DeviceLinkState = .notConfigured
    private(set) var lastSentAt: Date?
    private(set) var log: [String] = []
    private(set) var ddiDownloadProgress: Double?
    /// iPhone has mobile data but no Wi-Fi. iOS answers the developer services through the loopback VPN only
    /// when the connection is *started* without an active cellular link (verified: works on Wi-Fi, fails on cellular).
    private(set) var cellularOnly = false
    private let pathMonitor = NWPathMonitor()
    /// The tunnel is up but signing the DDI needed internet (mobile data was off) – the next attempt reuses the tunnel.
    private var resumeTunnel = false
    private var internetUp = false
    /// The user switched "Změnit polohu iPhonu" on.
    var outputEnabled: Bool = UserDefaults.standard.bool(forKey: "deviceOutputEnabled") {
        didSet {
            UserDefaults.standard.set(outputEnabled, forKey: "deviceOutputEnabled")
            if outputEnabled { Task { await connect() } } else { disconnect() }
        }
    }

    /// Host/port of the device's lockdown service as exposed by LocalDevVPN.
    var host: String = UserDefaults.standard.string(forKey: "deviceHost") ?? "10.7.0.1" {
        didSet { UserDefaults.standard.set(host, forKey: "deviceHost") }
    }

    /// Which loopback VPN the user uses (LocalDevVPN/StosVPN or WireGuard + built-in em_proxy).
    var vpn: LoopbackVPN = LoopbackVPN(rawValue: UserDefaults.standard.string(forKey: "loopbackVPN") ?? "") ?? .localDevVPN {
        didSet {
            UserDefaults.standard.set(vpn.rawValue, forKey: "loopbackVPN")
            if vpn != .wireGuard { WireGuardLoopback.stop() } else { _ = prepareLoopback() }
        }
    }

    var vpnName: String { vpn.name }

    /// Mobile data only: switch data off through the user's two Shortcuts while the connection is made
    /// (iOS refuses new developer connections over cellular), then on again. Needs a VPN that keeps running
    /// without any network (Karing / LocalDevVPN) – WireGuard shuts itself down then.
    var autoDataSwitch: Bool = UserDefaults.standard.bool(forKey: "autoDataSwitch") {
        didSet { UserDefaults.standard.set(autoDataSwitch, forKey: "autoDataSwitch") }
    }
    static let shortcutDataOff = "GPSTorner data vyp"
    static let shortcutDataOn = "GPSTorner data zap"
    private var dataOffRequested = false
    private var awaitingDataOff = false

    let store = PairingStore()
    let onDevicePairing = OnDevicePairing()
    let ddi = DDIStore()
    private let worker = DeviceLinkWorker()
    private var reconnectTask: Task<Void, Never>?
    /// Last point the simulation asked for – re-sent right after a (re)connect so iOS doesn't wait for the next tick.
    private var pendingPoint: GeoPoint?

    static var isAvailableInBuild: Bool { DeviceLinkWorker.isAvailable }

    init() {
        state = store.hasPairingFile ? .idle : .notConfigured
        onDevicePairing.onPaired = { [weak self] data in
            guard let self else { return }
            do {
                try self.store.saveRemotePairing(data)
                self.note("Spárováno přímo v iPhonu (RemotePairing).")
                if case .notConfigured = self.state { self.state = .idle }
            } catch { self.note("Uložení párování selhalo: \(error.localizedDescription)") }
        }
        // WireGuard: keep the em_proxy bridge running for the whole app lifetime, so the WireGuard app can
        // complete its handshake whenever its tunnel is switched on (not only during a test).
        if vpn == .wireGuard { _ = prepareLoopback() }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.appBecameActive() }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.appDidBecomeActive() }
        }
        pathMonitor.pathUpdateHandler = { [weak self] path in
            let ifs = path.availableInterfaces.map(\.type)
            let cell = ifs.contains(.cellular) && !ifs.contains(.wifi) && path.status == .satisfied
            let up = path.status == .satisfied
            Task { @MainActor in
                guard let self else { return }
                let wasUp = self.internetUp
                self.internetUp = up
                if up, !wasUp, self.outputEnabled, !self.ddi.isDownloaded { Task { await self.prefetchDDI() } }
                guard self.cellularOnly != cell || up != wasUp else { return }
                let cellChanged = self.cellularOnly != cell
                self.cellularOnly = cell
                if cellChanged { self.note(cell ? "Síť: jen mobilní data." : (up ? "Síť: Wi-Fi." : "Síť: bez připojení k internetu.")) }
                if self.awaitingDataOff, !cell {
                    self.awaitingDataOff = false
                    self.note("Mobilní data vypnuta, připojuji se…")
                    self.state = .idle
                    Task { await self.connect() }
                    return
                }
                guard self.outputEnabled, case .failed = self.state else { return }
                // Mobile data just went off / Wi-Fi came → the tunnel can be made.
                // Internet came back while a tunnel waits for the DDI signature → finish over that tunnel.
                if (!cell && cellChanged) || (self.resumeTunnel && up) { Task { await self.connect() } }
            }
        }
        pathMonitor.start(queue: .global(qos: .utility))
        if outputEnabled && store.hasPairingFile { Task { await connect() } }
    }

    static let cellularHelp = "Na samotných mobilních datech iOS nové spojení odmítá. Řešení bez Wi-Fi: v sekci 2 zvolte Karing a zapněte „Vypínat data automaticky“ – GPSTorner data na pár sekund vypne zkratkou, připojí se a zase je zapne. S WireGuardem to nejde (bez sítě se sám vypne), tam se připojte na chvíli k jakékoli Wi-Fi nebo hotspotu."

    private func note(_ s: String) {
        let f = DateFormatter(); f.dateFormat = "HH:mm:ss"
        log.append("\(f.string(from: .now))  \(s)")
        if log.count > 200 { log.removeFirst(log.count - 200) }
    }

    // MARK: Pairing file

    func importPairingFile(from url: URL) {
        do {
            try store.importFile(url)
            note("Párovací soubor načten (\(store.fileSummary ?? "?")).")
            state = .idle
        } catch {
            state = .failed(error.localizedDescription)
            note("Párovací soubor odmítnut: \(error.localizedDescription)")
        }
    }

    func deletePairingFile() {
        disconnect()
        store.delete()
        outputEnabled = false
        state = .notConfigured
        note("Párovací soubor smazán.")
    }

    // MARK: Connection

    /// Back in the foreground: iOS may have torn down em_proxy's socket while we were suspended.
    private func appDidBecomeActive() {
        guard pendingDataOn else { return }
        pendingDataOn = false
        note("Zapínám mobilní data zkratkou „\(DeviceLinkManager.shortcutDataOn)“.")
        runShortcut(DeviceLinkManager.shortcutDataOn)
    }

    private func appBecameActive() {
        guard vpn == .wireGuard, WireGuardLoopback.isAvailableInBuild else { return }
        let dead = WireGuardLoopback.isListenerDead
        if let err = WireGuardLoopback.reviveIfNeeded() { note(err) }
        else if dead { note("WireGuard most obnoven (iOS ho při uspání zavřel).") }
    }

    /// With WireGuard, the em_proxy listener must run inside GPSTorner before the tunnel can carry anything.
    private func prepareLoopback() -> String? {
        guard vpn == .wireGuard else { return nil }
        let wasRunning = WireGuardLoopback.isRunning && !WireGuardLoopback.isListenerDead
        let err = WireGuardLoopback.reviveIfNeeded()
        if err == nil, !wasRunning { note("WireGuard most běží na \(WireGuardLoopback.bindAddress).") }
        return err
    }

    /// Checks whether the loopback VPN routes to the device's lockdown port. With WireGuard the first packets
    /// trigger a handshake (WireGuard retries every 5 s), so keep trying for up to ~15 s.
    func probeVPN() async -> Bool {
        if let err = prepareLoopback() { note(err); return false }
        // After a bridge restart WireGuard needs up to ~15 s to notice and redo its handshake.
        // iOS 27 + RemotePairing: the service that matters is RemotePairing, not classic lockdown (62078).
        var ports: [UInt16] = [62078]
        if store.hasRemotePairing {
            let rp = await RemotePairingPort.discover()
            ports.insert(rp.port, at: 0)
        }
        let attempts = vpn == .wireGuard ? 7 : 1
        for i in 1...attempts {
            for p in ports where await probeOnce(port: p) {
                note("Spojení přes tunel funguje (\(host):\(p)).")
                return true
            }
            if i < attempts { try? await Task.sleep(for: .seconds(1)) }
        }
        note("Tunel nepřenáší data na \(host) (porty \(ports.map(String.init).joined(separator: ", "))). " +
             (vpn == .wireGuard ? "Je ve WireGuardu zapnutý tunel GPSTorner-WireGuard? Je GPSTorneru povolená Místní síť?" : "Je zapnutá \(vpnName) (u Karingu: Nastavení › TUN › Loopback adresa 10.7.0.1)?"))
        return false
    }

    private func probeOnce(port: UInt16) async -> Bool {
        await withCheckedContinuation { cont in
            let conn = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port) ?? 62078, using: .tcp)
            let once = OnceFlag()
            conn.stateUpdateHandler = { s in
                switch s {
                case .ready: if once.fire() { conn.cancel(); cont.resume(returning: true) }
                case .failed, .cancelled: if once.fire() { conn.cancel(); cont.resume(returning: false) }
                default: break
                }
            }
            conn.start(queue: .global())
            DispatchQueue.global().asyncAfter(deadline: .now() + 3) { if once.fire() { conn.cancel(); cont.resume(returning: false) } }
        }
    }

    func connect() async {
        guard DeviceLinkWorker.isAvailable else { state = .failed("Tato sestava neobsahuje knihovnu idevice."); return }
        let rp = store.rpData
        let pairing = store.data
        guard rp != nil || pairing != nil else { state = .notConfigured; return }
        if case .connecting = state { return }
        if cellularOnly, autoDataSwitch, vpn != .wireGuard, rp != nil, !resumeTunnel {
            requestDataOff()
            return
        }
        state = .connecting("Kontroluji \(vpnName)…")
        if let err = prepareLoopback() { state = .failed(err); return }
        let reuse = resumeTunnel && rp != nil
        let probed = reuse ? true : await probeVPN()
        if !probed && rp != nil {
            // With RemotePairing try the real tunnel anyway – its error says more than the probe.
            note("Sonda neprošla, zkouším přesto tunel RemotePairing.")
        }
        guard probed || rp != nil else {
            restoreDataIfNeeded()
            if cellularOnly { state = .failed(DeviceLinkManager.cellularHelp); note("Sonda selhala na mobilních datech."); scheduleReconnect(); return }
            state = .failed(vpn == .wireGuard
                ? "WireGuard tunel nepřenáší data (\(host):62078 nedostupné). V aplikaci WireGuard zapněte tunel „GPSTorner“ a zkuste znovu."
                : "\(vpnName) nepřenáší data (\(host):62078 nedostupné). Zapněte ji a zkuste znovu.")
            note("VPN sonda selhala.")
            scheduleReconnect()
            return
        }
        if !ddi.isDownloaded {
            state = .connecting("Stahuji vývojářský obraz (jednorázově, cca 20 MB)…")
            do {
                try await ddi.download { p in Task { @MainActor in self.ddiDownloadProgress = p } }
                ddiDownloadProgress = nil
                note("Vývojářský obraz stažen.")
            } catch {
                ddiDownloadProgress = nil
                // Not fatal: after the first install the image stays on the iPhone until it restarts.
                note("Stažení vývojářského obrazu selhalo (\(error.localizedDescription)) – zkusím, zda už v iPhonu je.")
            }
        }
        state = .connecting("Připojuji se k iPhonu…")
        let host = self.host
        let files = ddi.files
        do {
            let steps: [String]
            if let rp {
                var port: UInt16 = 0
                if !reuse {
                    state = .connecting("Hledám port RemotePairing…")
                    let found = await RemotePairingPort.discover()
                    port = found.port
                    note("RemotePairing port \(found.port) (\(found.source)).")
                }
                state = .connecting("Připojuji se k iPhonu (RemotePairing)…")
                steps = try await worker.connectRemotePairing(host: host, port: port == 0 ? 49152 : port, rpPairing: rp, ddi: files, reuseTunnel: reuse)
            } else {
                steps = try await worker.connect(host: host, pairing: pairing!, ddi: files)
            }
            steps.forEach(note)
            resumeTunnel = false
            state = .connected
            restoreDataIfNeeded()
            note("Připojeno. Čekám na ověření přes Core Location.")
            if let p = pendingPoint { send(p) }
        } catch {
            note("Připojení selhalo: \(error.localizedDescription)")
            if rp != nil, case let DeviceLinkError.ffi(step, _, _) = error,
               step == DeviceLinkWorker.ddiInstallStep || step == DeviceLinkWorker.ddiLoadStep {
                // Tunnel is up (made without mobile data); the image just needs Apple's signature over the internet.
                resumeTunnel = true
                state = .failed(internetUp
                    ? error.localizedDescription
                    : "Spojení s iPhonem je navázané. Teď zapněte mobilní data (nebo Wi-Fi) – vývojářský obraz se podepíše přes internet a připojení se dokončí samo.")
                if internetUp { scheduleReconnect() }
                restoreDataIfNeeded()
                return
            }
            resumeTunnel = false
            restoreDataIfNeeded()
            state = .failed(cellularOnly ? DeviceLinkManager.cellularHelp + " (\(error.localizedDescription))" : error.localizedDescription)
            scheduleReconnect()
        }
    }

    private func runShortcut(_ name: String) {
        var c = URLComponents(string: "shortcuts://run-shortcut")!
        c.queryItems = [URLQueryItem(name: "name", value: name)]
        if let u = c.url { UIApplication.shared.open(u) }
    }

    private func requestDataOff() {
        state = .connecting("Vypínám mobilní data přes Zkratky…")
        note("Spouštím zkratku „\(DeviceLinkManager.shortcutDataOff)“.")
        awaitingDataOff = true
        dataOffRequested = true
        runShortcut(DeviceLinkManager.shortcutDataOff)
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(25))
            guard let self, self.awaitingDataOff else { return }
            self.awaitingDataOff = false
            self.dataOffRequested = false
            self.state = .failed("Mobilní data se nevypnula. Existuje zkratka „\(DeviceLinkManager.shortcutDataOff)“ (Nastavit mobilní data: Vypnuto, pak Otevřít aplikaci GPSTorner)?")
        }
    }

    private var pendingDataOn = false

    private func restoreDataIfNeeded() {
        guard dataOffRequested else { return }
        dataOffRequested = false
        // A URL can only be opened from the foreground – otherwise do it as soon as GPSTorner is back.
        guard UIApplication.shared.applicationState == .active else { pendingDataOn = true; note("Mobilní data zapnu, až se vrátíte do GPSTorneru."); return }
        note("Zapínám mobilní data zkratkou „\(DeviceLinkManager.shortcutDataOn)“.")
        runShortcut(DeviceLinkManager.shortcutDataOn)
    }

    /// Downloads the DDI whenever internet is available, so a later connection without mobile data has it ready.
    private func prefetchDDI() async {
        guard !ddi.isDownloaded, ddiDownloadProgress == nil else { return }
        ddiDownloadProgress = 0
        do {
            try await ddi.download { p in Task { @MainActor in self.ddiDownloadProgress = p } }
            note("Vývojářský obraz stažen předem.")
        } catch { note("Předběžné stažení obrazu selhalo: \(error.localizedDescription)") }
        ddiDownloadProgress = nil
    }

    private func scheduleReconnect() {
        reconnectTask?.cancel()
        guard outputEnabled else { return }
        reconnectTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(10))
            guard let self, !Task.isCancelled, self.outputEnabled else { return }
            if case .failed = self.state { await self.connect() }
        }
    }

    func disconnect() {
        reconnectTask?.cancel()
        Task { await worker.disconnect(clearFirst: true) }
        lastSentAt = nil
        if store.hasPairingFile { state = .idle }
    }

    func send(_ p: GeoPoint) {
        pendingPoint = p
        guard outputEnabled, state == .connected else { return }
        Task {
            do {
                try await worker.set(p)
                self.lastSentAt = .now
            } catch {
                self.state = .failed(error.localizedDescription)
                self.note("Odeslání selhalo: \(error.localizedDescription)")
                self.scheduleReconnect()
            }
        }
    }

    /// Instant Reset on the device: tells iOS to stop simulating (real GPS returns).
    func clear() {
        lastSentAt = nil
        pendingPoint = nil
        guard state == .connected else { return }
        Task {
            do { try await worker.clear(); self.note("Simulovaná poloha v iOS zrušena.") }
            catch { self.note("Zrušení selhalo: \(error.localizedDescription)") }
        }
    }
}

final class OnceFlag: @unchecked Sendable {
    private var done = false
    private let lock = NSLock()
    func fire() -> Bool { lock.lock(); defer { lock.unlock() }; if done { return false }; done = true; return true }
}

/// The pairing record is a secret (it lets a host talk to this iPhone). Stored only in the app container,
/// file-protected, excluded from backups, never uploaded anywhere.
final class PairingStore {
    private var url: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Pairing", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var u = dir
        var rv = URLResourceValues(); rv.isExcludedFromBackup = true
        try? u.setResourceValues(rv)
        return dir.appendingPathComponent("pairing.plist")
    }

    private var rpURL: URL { url.deletingLastPathComponent().appendingPathComponent("rppairing.plist") }

    /// Classic lockdown pairing record (from a Mac / iloader export) – works on older iOS.
    var hasLockdownFile: Bool { FileManager.default.fileExists(atPath: url.path) }
    /// RemotePairing record created on the iPhone itself (iOS 27 "Pair with GPSTorner") – preferred.
    var hasRemotePairing: Bool { FileManager.default.fileExists(atPath: rpURL.path) }
    var hasPairingFile: Bool { hasLockdownFile || hasRemotePairing }
    var data: Data? { try? Data(contentsOf: url) }
    var rpData: Data? { try? Data(contentsOf: rpURL) }

    func saveRemotePairing(_ d: Data) throws {
        _ = url // creates the folder and excludes it from backup
        try d.write(to: rpURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    var fileSummary: String? {
        if hasRemotePairing { return "Spárováno přímo v iPhonu (RemotePairing)" + (hasLockdownFile ? " + starý soubor z Macu" : "") }
        guard let d = data, let pl = try? PropertyListSerialization.propertyList(from: d, format: nil) as? [String: Any] else { return nil }
        let udid = (pl["UDID"] as? String).map { "UDID …" + $0.suffix(6) }
        let host = (pl["HostID"] as? String).map { "Host …" + $0.suffix(6) }
        return [udid, host].compactMap { $0 }.joined(separator: ", ")
    }

    enum PairingError: LocalizedError {
        case notPlist, missingKeys
        var errorDescription: String? {
            switch self {
            case .notPlist: "Soubor není párovací záznam (plist)."
            case .missingKeys: "V souboru chybí některý z klíčů HostID, SystemBUID, certifikáty nebo WiFiMACAddress – není to párovací záznam iPhonu (lockdown)."
            }
        }
    }

    func importFile(_ src: URL) throws {
        let scoped = src.startAccessingSecurityScopedResource()
        defer { if scoped { src.stopAccessingSecurityScopedResource() } }
        let d = try Data(contentsOf: src)
        guard let pl = try? PropertyListSerialization.propertyList(from: d, format: nil) as? [String: Any] else { throw PairingError.notPlist }
        let required = ["HostID", "SystemBUID", "HostCertificate", "HostPrivateKey", "DeviceCertificate", "RootCertificate", "RootPrivateKey", "WiFiMACAddress"]
        guard required.allSatisfy({ pl[$0] != nil }) else {
            // Not a lockdown record – maybe an RPPairing record (e.g. from another tool).
            if DeviceLinkWorker.isValidRemotePairing(d) { try saveRemotePairing(d); return }
            throw PairingError.missingKeys
        }
        try d.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func delete() { try? FileManager.default.removeItem(at: url); try? FileManager.default.removeItem(at: rpURL) }
}

/// Apple's Developer Disk Image (needed once so the developer services exist on the device).
/// iOS 26.4+ (incl. iOS 27) uses the new *cryptex* DDI; older versions the classic personalized image.
/// Downloaded from a public mirror; the device itself verifies Apple's signature (TSS) when installing.
final class DDIStore {
    static let mirror = "https://github.com/doronz88/DeveloperDiskImage/raw/refs/heads/main/PersonalizedImages/"
    static let personalizedNames = ["Image.dmg", "Image.dmg.trustcache", "BuildManifest.plist"]
    static let cryptexNames = ["BuildManifest.plist", "Image.dmg", "Image.dmg.trustcache", "Image.dmg.cryptex_info", "Image.dmg.root_hash"]

    /// Same rule as Apple's tooling: cryptex DDI from iOS 26.4 on.
    static var usesCryptex: Bool {
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return v.majorVersion > 26 || (v.majorVersion == 26 && v.minorVersion >= 4)
    }

    var cryptex: Bool { DDIStore.usesCryptex }
    private var names: [String] { cryptex ? DDIStore.cryptexNames : DDIStore.personalizedNames }
    private var base: String { DDIStore.mirror + (cryptex ? "Xcode_iOS_DDI_Cryptex/" : "Xcode_iOS_DDI_Personalized/") }

    private var dir: URL {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent(cryptex ? "DDI-Cryptex" : "DDI", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    var files: DDIFiles {
        DDIFiles(image: dir.appendingPathComponent("Image.dmg"), trustCache: dir.appendingPathComponent("Image.dmg.trustcache"),
                 manifest: dir.appendingPathComponent("BuildManifest.plist"), directory: dir, cryptex: cryptex)
    }

    var isDownloaded: Bool { names.allSatisfy { FileManager.default.fileExists(atPath: dir.appendingPathComponent($0).path) } }

    func delete() { names.forEach { try? FileManager.default.removeItem(at: dir.appendingPathComponent($0)) } }

    func download(progress: @escaping @Sendable (Double) -> Void) async throws {
        let names = self.names, base = self.base, dir = self.dir
        for (i, n) in names.enumerated() {
            guard let u = URL(string: base + n) else { throw URLError(.badURL) }
            let (tmp, resp) = try await URLSession.shared.download(from: u)
            guard (resp as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            let size = (try? FileManager.default.attributesOfItem(atPath: tmp.path)[.size] as? Int) ?? 0
            guard size > 16 else { throw URLError(.cannotDecodeContentData) }
            let dst = dir.appendingPathComponent(n)
            try? FileManager.default.removeItem(at: dst)
            try FileManager.default.moveItem(at: tmp, to: dst)
            progress(Double(i + 1) / Double(names.count))
        }
    }
}

struct DDIFiles: Sendable { var image: URL; var trustCache: URL; var manifest: URL; var directory: URL; var cryptex: Bool }
