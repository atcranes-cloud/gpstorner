import Foundation
import Darwin
import Observation
#if canImport(IDevice)
import IDevice
#endif

/// iOS 27 "Pair with …" flow: GPSTorner advertises itself as a pairable host over Bonjour
/// (`_remotepairing-pairable-host._tcp`), the user taps "Pair with GPSTorner" in
/// Settings › Privacy & Security › Developer Mode, and the iPhone creates an RPPairing record with GPSTorner.
/// No computer involved. The record stays in GPSTorner (file-protected, excluded from backups).
@Observable
@MainActor
final class OnDevicePairing: NSObject, NetServiceDelegate {
    enum Phase: Equatable {
        case idle
        case waiting
        case pairing
        case success(String)
        case failed(String)

        var isRunning: Bool { self == .waiting || self == .pairing }
    }

    static let hostName = "GPSTorner"
    private(set) var phase: Phase = .idle
    private var service: NetService?
    private var listenerFD: Int32 = -1
    private var runID = UUID()
    /// Called with the serialized RPPairing record when pairing succeeds.
    var onPaired: ((Data) -> Void)?

    func start() {
        guard !phase.isRunning else { return }
        #if canImport(IDevice)
        let id = UUID(); runID = id
        phase = .waiting
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Self.run(ready: { fd, serviceID, txt in
                DispatchQueue.main.sync {
                    MainActor.assumeIsolated {
                        guard self.runID == id else { return false }
                        self.listenerFD = Darwin.dup(fd)
                        self.advertise(serviceID: serviceID, port: Self.port(of: fd), txt: txt)
                        return true
                    }
                }
            }, connected: {
                DispatchQueue.main.async { MainActor.assumeIsolated { if self.runID == id { self.phase = .pairing } } }
            })
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard self.runID == id else { return }
                    self.stopAdvertising()
                    switch result {
                    case .success(let (data, name)):
                        self.onPaired?(data)
                        self.phase = .success(name)
                    case .failure(let e):
                        self.phase = .failed(e.localizedDescription)
                    }
                }
            }
        }
        #else
        phase = .failed("Tato sestava neobsahuje knihovnu idevice.")
        #endif
    }

    func cancel() {
        runID = UUID()
        stopAdvertising()
        phase = .idle
    }

    private func advertise(serviceID: String, port: UInt16, txt: [String: Data]) {
        let s = NetService(domain: "local.", type: "_remotepairing-pairable-host._tcp.", name: serviceID, port: Int32(port))
        s.setTXTRecord(NetService.data(fromTXTRecord: txt))
        s.delegate = self
        s.publish()
        service = s
    }

    private func stopAdvertising() {
        service?.stop(); service = nil
        if listenerFD >= 0 { Darwin.shutdown(listenerFD, SHUT_RDWR); Darwin.close(listenerFD); listenerFD = -1 }
    }

    nonisolated func netService(_ sender: NetService, didNotPublish errorDict: [String: NSNumber]) {
        Task { @MainActor in
            self.stopAdvertising()
            self.phase = .failed("Bonjour se nepodařilo spustit (\(errorDict)). Povolte GPSTorneru Místní síť v Nastavení › Soukromí a zabezpečení.")
        }
    }

    struct PairingError: LocalizedError { let message: String; var errorDescription: String? { message } }

    nonisolated private static func port(of fd: Int32) -> UInt16 {
        var a = sockaddr_in(); var l = socklen_t(MemoryLayout<sockaddr_in>.size)
        _ = withUnsafeMutablePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &l) } }
        return UInt16(bigEndian: a.sin_port)
    }

    #if canImport(IDevice)
    nonisolated private static func run(ready: (Int32, String, [String: Data]) -> Bool,
                                        connected: () -> Void) -> Result<(Data, String), Error> {
        var host: OpaquePointer?
        var sid: UnsafeMutablePointer<CChar>?
        var txtPtr: UnsafeMutablePointer<UInt8>?
        var txtLen: UInt = 0
        if let e = prepare(&host, &sid, &txtPtr, &txtLen) { return .failure(PairingError(message: message(e, "Příprava párování"))) }
        defer { pairable_host_free(host); idevice_string_free(sid); if let t = txtPtr { idevice_data_free(t, txtLen) } }
        guard let sid, let txtPtr else { return .failure(PairingError(message: "Párování nevrátilo údaje pro Bonjour.")) }
        let serviceID = String(cString: sid)
        let txtData = Data(bytes: txtPtr, count: Int(txtLen))
        guard let dict = (try? PropertyListSerialization.propertyList(from: txtData, format: nil)) as? [String: String] else {
            return .failure(PairingError(message: "Neplatné údaje pro Bonjour."))
        }
        let txt = dict.mapValues { Data($0.utf8) }

        let listener = socket(AF_INET, SOCK_STREAM, 0)
        guard listener >= 0 else { return .failure(PairingError(message: "Nelze otevřít socket (\(errno)).")) }
        defer { close(listener) }
        var yes: Int32 = 1
        setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        var a = sockaddr_in()
        a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); a.sin_family = sa_family_t(AF_INET)
        a.sin_addr.s_addr = INADDR_ANY.bigEndian; a.sin_port = 0
        let b = withUnsafePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(listener, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
        guard b == 0, listen(listener, 1) == 0 else { return .failure(PairingError(message: "Nelze naslouchat (\(errno)).")) }

        guard ready(listener, serviceID, txt) else { return .failure(PairingError(message: "Zrušeno.")) }
        let conn = accept(listener, nil, nil)
        guard conn >= 0 else { return .failure(PairingError(message: "Párování zrušeno.")) }
        defer { close(conn) }
        connected()

        var peer: UnsafeMutablePointer<RpPairingPeerDeviceC>?
        var rpf: OpaquePointer?
        if let e = pairable_host_accept_fd(host, conn, nil, nil, &peer, &rpf) { return .failure(PairingError(message: message(e, "Párování"))) }
        defer { rppairing_peer_device_free(peer); rp_pairing_file_free(rpf) }
        var out: UnsafeMutablePointer<UInt8>?
        var outLen: UInt = 0
        if let e = rp_pairing_file_to_bytes(rpf, &out, &outLen) { return .failure(PairingError(message: message(e, "Uložení párování"))) }
        guard let out else { return .failure(PairingError(message: "Prázdné párování.")) }
        let data = Data(bytes: out, count: Int(outLen))
        idevice_data_free(out, outLen)
        let name = peer?.pointee.name.map { String(cString: $0) } ?? "iPhone"
        return .success((data, name))
    }

    nonisolated private static func prepare(_ host: inout OpaquePointer?, _ sid: inout UnsafeMutablePointer<CChar>?,
                                            _ txt: inout UnsafeMutablePointer<UInt8>?, _ len: inout UInt) -> UnsafeMutablePointer<IdeviceFfiError>? {
        pairable_host_prepare(hostName, "Mac17,7", true, &host, &sid, &txt, &len, nil)
    }

    nonisolated private static func message(_ e: UnsafeMutablePointer<IdeviceFfiError>, _ step: String) -> String {
        let m = e.pointee.message.map { String(cString: $0) } ?? "neznámá chyba"
        let c = e.pointee.code
        idevice_error_free(e)
        return "\(step) selhalo [\(c)]: \(m)"
    }
    #endif
}
