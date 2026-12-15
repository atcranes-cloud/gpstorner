import Foundation
import GPSTornerCore
#if canImport(IDevice)
import IDevice
#endif

enum DeviceLinkError: LocalizedError {
    case unavailable
    case notConnected
    case ffi(step: String, code: Int, message: String)
    case io(String)

    var errorDescription: String? {
        switch self {
        case .unavailable: "Knihovna idevice není součástí této sestavy."
        case .notConnected: "Není připojeno."
        case let .ffi(step, code, message): "\(step) selhalo [\(code)]: \(DeviceLinkError.hint(code: code, message: message))"
        case .io(let m): m
        }
    }

    /// Human hints for the failures people actually hit.
    static func hint(code: Int, message: String) -> String {
        let m = message.lowercased()
        if m.contains("developer mode") || m.contains("developermode") { return "\(message) – zapněte Vývojářský režim (Nastavení › Soukromí a zabezpečení)." }
        if m.contains("password") || m.contains("locked") { return "\(message) – odemkněte iPhone a zkuste to znovu." }
        if m.contains("pairing") || m.contains("invalidhostid") || m.contains("invalid host") { return "\(message) – párovací soubor neplatí (změna kódu / reset důvěry). Vytvořte nový." }
        if m.contains("broken pipe") || m.contains("connection reset") { return "\(message) – iPhone odmítl starý párovací soubor z Macu. Na iOS 27 použijte „Spárovat přímo v iPhonu“ (sekce 3)." }
        if m.contains("timeout") || m.contains("timed out") { return "\(message) – vypršel čas. Je místní VPN (LocalDevVPN / WireGuard) zapnutá?" }
        return message
    }
}

/// Owns every handle of the idevice C library. All blocking FFI calls run on this actor's own thread,
/// never on the main thread.
actor DeviceLinkWorker {
    static var isAvailable: Bool {
        #if canImport(IDevice)
        true
        #else
        false
        #endif
    }

    #if canImport(IDevice)
    private var provider: OpaquePointer?
    private var adapter: OpaquePointer?
    private var handshake: OpaquePointer?
    private var remoteServer: OpaquePointer?
    private var locationSim: OpaquePointer?
    private var heartbeat: HeartbeatThread?
    private static let loggerOnce: Void = { _ = idevice_init_logger(ErrorLevel, Disabled, nil); idevice_set_global_timeout(20) }()

    private func check(_ err: UnsafeMutablePointer<IdeviceFfiError>?, _ step: String) throws {
        guard let e = err else { return }
        let msg = e.pointee.message.map { String(cString: $0) } ?? "neznámá chyba"
        let code = Int(e.pointee.code)
        idevice_error_free(e)
        throw DeviceLinkError.ffi(step: step, code: code, message: msg)
    }

    private func out<T>(_ step: String, _ body: (UnsafeMutablePointer<T?>) -> UnsafeMutablePointer<IdeviceFfiError>?) throws -> T {
        var v: T?
        try check(body(&v), step)
        guard let r = v else { throw DeviceLinkError.io("\(step): prázdná odpověď") }
        return r
    }

    func connect(host: String, pairing: Data, ddi: DDIFiles) throws -> [String] {
        _ = DeviceLinkWorker.loggerOnce
        teardown()
        var steps: [String] = []

        // 1. Pairing record → TCP provider to the device's lockdownd (through LocalDevVPN's loopback).
        var pf: OpaquePointer?
        try pairing.withUnsafeBytes { raw in
            try check(idevice_pairing_file_from_bytes(raw.bindMemory(to: UInt8.self).baseAddress, UInt(raw.count), &pf), "Načtení párovacího souboru")
        }
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = in_port_t(62078).bigEndian
        guard inet_pton(AF_INET, host, &addr.sin_addr) == 1 else { idevice_pairing_file_free(pf); throw DeviceLinkError.io("Neplatná adresa \(host)") }
        var prov: OpaquePointer?
        let perr = withUnsafePointer(to: &addr) { p in
            p.withMemoryRebound(to: sockaddr.self, capacity: 1) { idevice_tcp_provider_new($0, pf, "GPSTorner", &prov) }
        }
        try check(perr, "Vytvoření spojení")
        provider = prov
        steps.append("Spojení s lockdownd vytvořeno (\(host)).")

        // 2. Heartbeat keeps the network lockdown session alive.
        var hb: OpaquePointer?
        try check(heartbeat_connect(prov, &hb), "Heartbeat")
        let thread = HeartbeatThread(client: hb)
        thread.start()
        heartbeat = thread
        steps.append("Heartbeat běží.")

        // 3. Developer Disk Image (needed for the location service). Skip if already mounted.
        if try !isDDIMounted() {
            let ecid = try uniqueChipID()
            let image = try Data(contentsOf: ddi.image)
            let tc = try Data(contentsOf: ddi.trustCache)
            let bm = try Data(contentsOf: ddi.manifest)
            var im: OpaquePointer?
            try check(image_mounter_connect(prov, &im), "Image mounter")
            defer { image_mounter_free(im) }
            let merr = image.withUnsafeBytes { i in tc.withUnsafeBytes { t in bm.withUnsafeBytes { b in
                image_mounter_mount_personalized(im, prov,
                                                 i.bindMemory(to: UInt8.self).baseAddress, i.count,
                                                 t.bindMemory(to: UInt8.self).baseAddress, t.count,
                                                 b.bindMemory(to: UInt8.self).baseAddress, b.count,
                                                 nil, ecid)
            } } }
            try check(merr, "Připojení vývojářského obrazu")
            steps.append("Vývojářský obraz připojen.")
        } else {
            steps.append("Vývojářský obraz už je připojen.")
        }

        // 4. CoreDeviceProxy → software tunnel → RSD → DVT remote server → location simulation.
        var cdp: OpaquePointer?
        try check(core_device_proxy_connect(prov, &cdp), "CoreDeviceProxy")
        var rsdPort: UInt16 = 0
        if let e = core_device_proxy_get_server_rsd_port(cdp, &rsdPort) { core_device_proxy_free(cdp); try check(e, "RSD port") }
        var ad: OpaquePointer?
        try check(core_device_proxy_create_tcp_adapter(cdp, &ad), "Tunel") // consumes cdp
        adapter = ad
        // (stream type inferred – ReadWriteOpaque is a C struct, not an opaque handle)
        let stream = try out("Připojení k RSD") { adapter_connect(ad, rsdPort, $0) }
        var hs: OpaquePointer?
        try check(rsd_handshake_new(stream, &hs), "RSD handshake") // consumes stream
        handshake = hs
        var rs: OpaquePointer?
        try check(remote_server_connect_rsd(ad, hs, &rs), "Instruments server")
        remoteServer = rs
        var ls: OpaquePointer?
        try check(location_simulation_new(rs, &ls), "Služba simulace polohy")
        locationSim = ls
        steps.append("Služba simulace polohy připravena.")
        return steps
    }

    /// iOS 26/27 path (the one Apple's own tools use now): RemotePairing tunnel with an RPPairing record that the
    /// iPhone itself created ("Pair with GPSTorner" in Developer Mode settings). Classic lockdown over the network is
    /// refused by recent iOS (the device closes the socket – "Broken pipe").
    func connectRemotePairing(host: String, port: UInt16, rpPairing: Data, ddi: DDIFiles) throws -> [String] {
        _ = DeviceLinkWorker.loggerOnce
        teardown()
        var steps: [String] = []

        var rpf: OpaquePointer?
        try rpPairing.withUnsafeBytes { raw in
            try check(rp_pairing_file_from_bytes(raw.bindMemory(to: UInt8.self).baseAddress, UInt(raw.count), &rpf), "Načtení párování")
        }
        defer { rp_pairing_file_free(rpf) }

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        guard inet_pton(AF_INET, host, &addr.sin_addr) == 1 else { throw DeviceLinkError.io("Neplatná adresa \(host)") }
        var ad: OpaquePointer?
        var hs: OpaquePointer?
        let terr = withUnsafePointer(to: &addr) { p in
            p.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                tunnel_create_rppairing($0, socklen_t(MemoryLayout<sockaddr_in>.size), "GPSTorner", rpf, nil, nil, &ad, &hs)
            }
        }
        try check(terr, "Tunel RemotePairing")
        adapter = ad
        handshake = hs
        steps.append("Tunel RemotePairing vytvořen (\(host):\(port)).")

        var hb: OpaquePointer?
        try check(heartbeat_connect_rsd(ad, hs, &hb), "Heartbeat")
        let thread = HeartbeatThread(client: hb)
        thread.start()
        heartbeat = thread
        steps.append("Heartbeat běží.")

        if ddi.cryptex {
            // iOS 26.4+ / 27: the Developer Disk Image is a cryptex installed through cryptexd.
            var installed: UnsafeMutablePointer<InstalledCryptexC>?
            let qerr = cryptexd_installed_ddi(ad, hs, &installed)
            let already = qerr == nil && installed != nil
            if let e = qerr { idevice_error_free(e) }
            cryptexd_free_installed_cryptex(installed)
            if already {
                steps.append("Vývojářský obraz (cryptex) už je nainstalován.")
            } else {
                var assets: OpaquePointer?
                try check(cryptex1_assets_load(ddi.directory.path, &assets), "Načtení vývojářského obrazu")
                defer { cryptex1_assets_free(assets) }
                var out: UnsafeMutablePointer<InstalledCryptexC>?
                try check(cryptexd_install_ddi(ad, hs, assets, &out), "Instalace vývojářského obrazu")
                cryptexd_free_installed_cryptex(out)
                steps.append("Vývojářský obraz (cryptex) nainstalován.")
            }
        } else if try !isDDIMountedRSD() {
            let ecid = try uniqueChipIDRSD()
            let image = try Data(contentsOf: ddi.image)
            let tc = try Data(contentsOf: ddi.trustCache)
            let bm = try Data(contentsOf: ddi.manifest)
            var im: OpaquePointer?
            try check(image_mounter_connect_rsd(ad, hs, &im), "Image mounter")
            defer { image_mounter_free(im) }
            let merr = image.withUnsafeBytes { i in tc.withUnsafeBytes { t in bm.withUnsafeBytes { b in
                image_mounter_mount_personalized_rsd(im, ad, hs,
                                                     i.bindMemory(to: UInt8.self).baseAddress, i.count,
                                                     t.bindMemory(to: UInt8.self).baseAddress, t.count,
                                                     b.bindMemory(to: UInt8.self).baseAddress, b.count,
                                                     nil, ecid)
            } } }
            try check(merr, "Připojení vývojářského obrazu")
            steps.append("Vývojářský obraz připojen.")
        } else {
            steps.append("Vývojářský obraz už je připojen.")
        }

        var rs: OpaquePointer?
        try check(remote_server_connect_rsd(ad, hs, &rs), "Instruments server")
        remoteServer = rs
        var ls: OpaquePointer?
        try check(location_simulation_new(rs, &ls), "Služba simulace polohy")
        locationSim = ls
        steps.append("Služba simulace polohy připravena.")
        return steps
    }

    /// iOS 26/27 path (the one Apple's own tools use now): RemotePairing tunnel with an RPPairing record that the
    /// iPhone itself created ("Pair with GPSTorner" in Developer Mode settings). Classic lockdown over the network is
    /// refused by recent iOS (the device closes the socket – "Broken pipe").
    func connectRemotePairing(host: String, port: UInt16, rpPairing: Data, ddi: DDIFiles) throws -> [String] {
        _ = DeviceLinkWorker.loggerOnce
        teardown()
        var steps: [String] = []

        var rpf: OpaquePointer?
        try rpPairing.withUnsafeBytes { raw in
            try check(rp_pairing_file_from_bytes(raw.bindMemory(to: UInt8.self).baseAddress, UInt(raw.count), &rpf), "Načtení párování")
        }
        defer { rp_pairing_file_free(rpf) }

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        guard inet_pton(AF_INET, host, &addr.sin_addr) == 1 else { throw DeviceLinkError.io("Neplatná adresa \(host)") }
        var ad: OpaquePointer?
        var hs: OpaquePointer?
        let terr = withUnsafePointer(to: &addr) { p in
            p.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                tunnel_create_rppairing($0, socklen_t(MemoryLayout<sockaddr_in>.size), "GPSTorner", rpf, nil, nil, &ad, &hs)
            }
        }
        try check(terr, "Tunel RemotePairing")
        adapter = ad
        handshake = hs
        steps.append("Tunel RemotePairing vytvořen (\(host):\(port)).")

        var hb: OpaquePointer?
        try check(heartbeat_connect_rsd(ad, hs, &hb), "Heartbeat")
        let thread = HeartbeatThread(client: hb)
        thread.start()
        heartbeat = thread
        steps.append("Heartbeat běží.")

        if try !isDDIMountedRSD() {
            let ecid = try uniqueChipIDRSD()
            let image = try Data(contentsOf: ddi.image)
            let tc = try Data(contentsOf: ddi.trustCache)
            let bm = try Data(contentsOf: ddi.manifest)
            var im: OpaquePointer?
            try check(image_mounter_connect_rsd(ad, hs, &im), "Image mounter")
            defer { image_mounter_free(im) }
            let merr = image.withUnsafeBytes { i in tc.withUnsafeBytes { t in bm.withUnsafeBytes { b in
                image_mounter_mount_personalized_rsd(im, ad, hs,
                                                     i.bindMemory(to: UInt8.self).baseAddress, i.count,
                                                     t.bindMemory(to: UInt8.self).baseAddress, t.count,
                                                     b.bindMemory(to: UInt8.self).baseAddress, b.count,
                                                     nil, ecid)
            } } }
            try check(merr, "Připojení vývojářského obrazu")
            steps.append("Vývojářský obraz připojen.")
        } else {
            steps.append("Vývojářský obraz už je připojen.")
        }

        var rs: OpaquePointer?
        try check(remote_server_connect_rsd(ad, hs, &rs), "Instruments server")
        remoteServer = rs
        var ls: OpaquePointer?
        try check(location_simulation_new(rs, &ls), "Služba simulace polohy")
        locationSim = ls
        steps.append("Služba simulace polohy připravena.")
        return steps
    }

    private func isDDIMountedRSD() throws -> Bool {
        var im: OpaquePointer?
        try check(image_mounter_connect_rsd(adapter, handshake, &im), "Image mounter")
        defer { image_mounter_free(im) }
        var sig: UnsafeMutablePointer<UInt8>?
        var len: Int = 0
        if let e = image_mounter_lookup_image(im, "Personalized", &sig, &len) { idevice_error_free(e); return false }
        if let s = sig { idevice_data_free(s, UInt(len)) }
        return len > 0
    }

    private func uniqueChipIDRSD() throws -> UInt64 {
        var ld: OpaquePointer?
        try check(lockdownd_connect_rsd(adapter, handshake, &ld), "Lockdown")
        defer { lockdownd_client_free(ld) }
        var value: plist_t?
        try check(lockdownd_get_value(ld, "UniqueChipID", nil, &value), "Čtení ECID")
        defer { plist_free(value) }
        var ecid: UInt64 = 0
        plist_get_uint_val(value, &ecid)
        guard ecid != 0 else { throw DeviceLinkError.io("iPhone nevrátil ECID.") }
        return ecid
    }

    /// Checks that bytes are an RPPairing record the library can read.
    static func isValidRemotePairing(_ data: Data) -> Bool {
        var rpf: OpaquePointer?
        let err = data.withUnsafeBytes { raw in rp_pairing_file_from_bytes(raw.bindMemory(to: UInt8.self).baseAddress, UInt(raw.count), &rpf) }
        if let e = err { idevice_error_free(e); return false }
        rp_pairing_file_free(rpf)
        return true
    }

    private func isDDIMounted() throws -> Bool {
        var im: OpaquePointer?
        try check(image_mounter_connect(provider, &im), "Image mounter")
        defer { image_mounter_free(im) }
        var sig: UnsafeMutablePointer<UInt8>?
        var len: Int = 0
        if let e = image_mounter_lookup_image(im, "Personalized", &sig, &len) { idevice_error_free(e); return false }
        if let s = sig { idevice_data_free(s, UInt(len)) }
        return len > 0
    }

    private func uniqueChipID() throws -> UInt64 {
        var ld: OpaquePointer?
        try check(lockdownd_connect(provider, &ld), "Lockdown")
        defer { lockdownd_client_free(ld) }
        var pf: OpaquePointer?
        try check(idevice_provider_get_pairing_file(provider, &pf), "Párovací soubor")
        defer { idevice_pairing_file_free(pf) }
        try check(lockdownd_start_session(ld, pf), "Lockdown relace")
        var value: plist_t?
        try check(lockdownd_get_value(ld, "UniqueChipID", nil, &value), "Čtení ECID")
        defer { plist_free(value) }
        var ecid: UInt64 = 0
        plist_get_uint_val(value, &ecid)
        guard ecid != 0 else { throw DeviceLinkError.io("iPhone nevrátil ECID.") }
        return ecid
    }

    func set(_ p: GeoPoint) throws {
        guard let ls = locationSim else { throw DeviceLinkError.notConnected }
        try check(location_simulation_set(ls, p.lat, p.lng), "Nastavení polohy")
    }

    func clear() throws {
        guard let ls = locationSim else { throw DeviceLinkError.notConnected }
        try check(location_simulation_clear(ls), "Zrušení simulace")
    }

    func disconnect(clearFirst: Bool) {
        if clearFirst, let ls = locationSim, let e = location_simulation_clear(ls) { idevice_error_free(e) }
        teardown()
    }

    private func teardown() {
        if let ls = locationSim { location_simulation_free(ls) }
        if let rs = remoteServer { remote_server_free(rs) }
        if let hs = handshake { rsd_handshake_free(hs) }
        if let ad = adapter { adapter_free(ad) }
        heartbeat?.stop()
        heartbeat = nil
        if let p = provider { idevice_provider_free(p) }
        locationSim = nil; remoteServer = nil; handshake = nil; adapter = nil; provider = nil
    }
    #else
    func connect(host: String, pairing: Data, ddi: DDIFiles) throws -> [String] { throw DeviceLinkError.unavailable }
    func connectRemotePairing(host: String, port: UInt16, rpPairing: Data, ddi: DDIFiles) throws -> [String] { throw DeviceLinkError.unavailable }
    static func isValidRemotePairing(_ data: Data) -> Bool { false }
    func set(_ p: GeoPoint) throws { throw DeviceLinkError.unavailable }
    func clear() throws { throw DeviceLinkError.unavailable }
    func disconnect(clearFirst: Bool) {}
    #endif
}

#if canImport(IDevice)
/// Answers the device's "marco" with "polo" so iOS keeps the network lockdown connection open.
final class HeartbeatThread: Thread, @unchecked Sendable {
    private let client: OpaquePointer?
    private let lock = NSLock()
    private var stopped = false

    init(client: OpaquePointer?) { self.client = client; super.init(); name = "gpstorner.heartbeat" }

    override func main() {
        var interval: UInt64 = 15
        while true {
            lock.lock(); let s = stopped; lock.unlock()
            if s { break }
            var next: UInt64 = 0
            if let e = heartbeat_get_marco(client, interval, &next) { idevice_error_free(e); break }
            if let e = heartbeat_send_polo(client) { idevice_error_free(e); break }
            interval = next + 5
        }
        heartbeat_client_free(client)
    }

    func stop() { lock.lock(); stopped = true; lock.unlock() }
}
#endif
