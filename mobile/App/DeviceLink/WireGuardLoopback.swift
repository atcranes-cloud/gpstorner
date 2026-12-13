import Foundation
#if canImport(EMProxy)
import EMProxy
#endif

/// Which loopback VPN carries GPSTorner's connection to the iPhone's own developer services.
enum LoopbackVPN: String, CaseIterable, Identifiable {
    /// LocalDevVPN / StosVPN – a standalone app, nothing has to run inside GPSTorner.
    case localDevVPN
    /// The official WireGuard app + em_proxy running inside GPSTorner (works only while GPSTorner runs).
    case wireGuard

    var id: String { rawValue }
    var title: String {
        switch self {
        case .localDevVPN: "LocalDevVPN / StosVPN"
        case .wireGuard: "WireGuard"
        }
    }
}

/// em_proxy (MIT, jkcoxson) – reflects the WireGuard app's packets back to this iPhone, so 10.7.0.1 reaches the
/// device itself. Listens only on 127.0.0.1 (nothing is reachable from the network), sends nothing to the internet.
enum WireGuardLoopback {
    static let bindAddress = "127.0.0.1:51820"
    static var isAvailableInBuild: Bool {
        #if canImport(EMProxy)
        true
        #else
        false
        #endif
    }

    private static var running = false
    private static let lock = NSLock()

    /// Starts the listener (idempotent). Returns nil on success, otherwise an error message.
    @discardableResult
    static func start() -> String? {
        lock.lock(); defer { lock.unlock() }
        if running { return nil }
        #if canImport(EMProxy)
        let rc = bindAddress.withCString { start_emotional_damage($0) }
        if rc == 0 { running = true; return nil }
        return "WireGuard most se nespustil (kód \(rc))."
        #else
        return "Tato sestava neobsahuje WireGuard most (em_proxy)."
        #endif
    }

    static func stop() {
        lock.lock(); defer { lock.unlock() }
        guard running else { return }
        #if canImport(EMProxy)
        stop_emotional_damage()
        #endif
        running = false
    }

    /// em_proxy's worker thread exits silently when iOS suspends the app and reclaims its UDP socket, while its
    /// handle still says "running". So after every return to the foreground we stop and start it again.
    @discardableResult
    static func restart() -> String? {
        stop()
        return start()
    }

    static var isRunning: Bool { lock.lock(); defer { lock.unlock() }; return running }

    /// The ready-made tunnel for the WireGuard app (bundled in the app as GPSTorner-WireGuard.conf).
    static var configURL: URL? { Bundle.main.url(forResource: "GPSTorner-WireGuard", withExtension: "conf") }
}
