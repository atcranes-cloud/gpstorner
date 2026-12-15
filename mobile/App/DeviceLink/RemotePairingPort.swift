import Foundation
import Network

/// Finds the port of the iPhone's own RemotePairing service (`_remotepairing._tcp`, advertised by iOS on loopback).
/// Falls back to 49152, the usual first dynamic port. A manual override can be set in Advanced settings.
enum RemotePairingPort {
    static let fallback: UInt16 = 49152

    static func discover(timeout: TimeInterval = 5) async -> (port: UInt16, source: String) {
        if let o = UserDefaults.standard.string(forKey: "remotePairingPort"), let p = UInt16(o.trimmingCharacters(in: .whitespaces)), p != 0 {
            return (p, "ručně")
        }
        let found = await Finder().run(timeout: timeout)
        return found.map { ($0, "Bonjour") } ?? (fallback, "výchozí")
    }

    private final class Finder: @unchecked Sendable {
        private let queue = DispatchQueue(label: "gpstorner.rpport")
        private var browser: NWBrowser?
        private var connection: NWConnection?
        private var done = false
        private var cont: CheckedContinuation<UInt16?, Never>?

        func run(timeout: TimeInterval) async -> UInt16? {
            await withCheckedContinuation { c in
                queue.async {
                    self.cont = c
                    let params = NWParameters.tcp
                    params.includePeerToPeer = true
                    let b = NWBrowser(for: .bonjour(type: "_remotepairing._tcp", domain: "local."), using: params)
                    self.browser = b
                    b.browseResultsChangedHandler = { results, _ in
                        guard !self.done, self.connection == nil else { return }
                        let services = results.filter { if case .service = $0.endpoint { return true } else { return false } }
                        let pick = services.first(where: { $0.interfaces.contains { $0.name.hasPrefix("lo") } }) ?? services.first
                        guard let pick else { return }
                        let conn = NWConnection(to: pick.endpoint, using: .tcp)
                        self.connection = conn
                        conn.stateUpdateHandler = { st in
                            if case .ready = st, case let .hostPort(_, port)? = conn.currentPath?.remoteEndpoint {
                                self.finish(port.rawValue)
                            } else if case .failed = st {
                                self.connection = nil
                            }
                        }
                        conn.start(queue: self.queue)
                    }
                    b.start(queue: self.queue)
                    self.queue.asyncAfter(deadline: .now() + timeout) { self.finish(nil) }
                }
            }
        }

        private func finish(_ port: UInt16?) {
            guard !done else { return }
            done = true
            browser?.cancel(); connection?.cancel()
            cont?.resume(returning: port); cont = nil
        }
    }
}
