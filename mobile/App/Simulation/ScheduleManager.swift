import Foundation
import SwiftData
import UserNotifications
import GPSTornerCore

/// Scheduled routes. iOS does not let a sideloaded app wake itself up at an exact time, so:
/// • app open at the scheduled time → the route starts automatically;
/// • app in background/closed → a local notification asks you to tap it, which opens GPSTorner and starts the route.
@MainActor
final class ScheduleManager: NSObject, UNUserNotificationCenterDelegate {
    static let shared = ScheduleManager()
    private weak var sim: SimulationController?
    private var context: ModelContext?
    private var timer: Timer?
    private var lastCheck = Date()

    func attach(sim: SimulationController, context: ModelContext) {
        self.sim = sim
        self.context = context
        UNUserNotificationCenter.current().delegate = self
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { _ in Task { @MainActor in ScheduleManager.shared.checkDue() } }
        lastCheck = Date()
        reschedule()
    }

    func requestPermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    private func routes() -> [SavedRoute] { (try? context?.fetch(FetchDescriptor<SavedRoute>())) ?? [] }

    /// Re-creates local notifications for the next run of every scheduled route.
    func reschedule() {
        let center = UNUserNotificationCenter.current()
        center.removeAllPendingNotificationRequests()
        for r in routes() {
            guard let s = r.schedule, let next = s.nextRun(after: Date()) else { continue }
            let content = UNMutableNotificationContent()
            content.title = "Naplánovaná trasa: \(r.name)"
            content.body = "Klepněte pro spuštění v GPSTorner."
            content.sound = .default
            content.userInfo = ["route": r.persistentModelID.hashValue, "name": r.name]
            let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: next)
            let req = UNNotificationRequest(identifier: "route-\(r.name)-\(next.timeIntervalSince1970)", content: content,
                                            trigger: UNCalendarNotificationTrigger(dateMatching: comps, repeats: false))
            center.add(req)
        }
    }

    /// Starts any route whose scheduled time passed since the last check (only while the app runs).
    func checkDue() {
        let now = Date()
        defer { lastCheck = now }
        for r in routes() {
            guard let s = r.schedule, let due = s.nextRun(after: lastCheck), due <= now, now.timeIntervalSince(due) < 15 * 60 else { continue }
            sim?.startRoute(r)
            break
        }
        reschedule()
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let name = response.notification.request.content.userInfo["name"] as? String
        await MainActor.run {
            guard let name, let r = self.routes().first(where: { $0.name == name }) else { return }
            self.sim?.startRoute(r)
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
}
