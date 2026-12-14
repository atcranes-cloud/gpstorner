import ActivityKit
import Foundation

/// Lock screen + Dynamic Island. Updated locally by the running app (no push server – nothing leaves the phone).
@MainActor
final class LiveActivityManager {
    private var activity: Activity<GPSTornerActivityAttributes>?
    private var lastState: GPSTornerActivityAttributes.ContentState?
    private var lastPush = Date.distantPast
    /// Short stale window: if GPSTorner is killed or suspended, iOS greys the activity out within a minute.
    private static let staleAfter: TimeInterval = 45

    init() {
        // Leftovers from a previous run that was killed (iOS does not tell a suspended app it is being closed).
        LiveActivityManager.endAll()
    }

    /// Ends every GPSTorner Live Activity, including ones from earlier runs.
    nonisolated static func endAll() {
        for a in Activity<GPSTornerActivityAttributes>.activities {
            Task { await a.end(nil, dismissalPolicy: .immediate) }
        }
    }

    var isSupported: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }

    func start(startedAt: Date, state: GPSTornerActivityAttributes.ContentState) {
        guard isSupported else { return }
        if let a = activity, a.activityState == .active, a.attributes.startedAt == startedAt { update(state); return }
        end()
        do {
            activity = try Activity.request(attributes: GPSTornerActivityAttributes(startedAt: startedAt),
                                            content: .init(state: state, staleDate: Date().addingTimeInterval(Self.staleAfter)), pushType: nil)
            lastState = state
            lastPush = .now
        } catch {
            activity = nil
        }
    }

    func update(_ state: GPSTornerActivityAttributes.ContentState) {
        // Re-send an unchanged state every 20 s so the stale date keeps moving while the app is alive.
        guard let a = activity, state != lastState || Date().timeIntervalSince(lastPush) > 20 else { return }
        lastState = state
        lastPush = .now
        Task { await a.update(.init(state: state, staleDate: Date().addingTimeInterval(Self.staleAfter))) }
    }

    func end() {
        guard let a = activity else { return }
        activity = nil
        lastState = nil
        Task { await a.end(nil, dismissalPolicy: .immediate) }
    }
}
