import ActivityKit
import Foundation

/// Lock screen + Dynamic Island. Updated locally by the running app (no push server – nothing leaves the phone).
@MainActor
final class LiveActivityManager {
    private var activity: Activity<GPSTornerActivityAttributes>?
    private var lastState: GPSTornerActivityAttributes.ContentState?

    var isSupported: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }

    func start(startedAt: Date, state: GPSTornerActivityAttributes.ContentState) {
        guard isSupported else { return }
        if let a = activity, a.activityState == .active, a.attributes.startedAt == startedAt { update(state); return }
        end()
        do {
            activity = try Activity.request(attributes: GPSTornerActivityAttributes(startedAt: startedAt),
                                            content: .init(state: state, staleDate: Date().addingTimeInterval(120)), pushType: nil)
            lastState = state
        } catch {
            activity = nil
        }
    }

    func update(_ state: GPSTornerActivityAttributes.ContentState) {
        guard let a = activity, state != lastState else { return }
        lastState = state
        Task { await a.update(.init(state: state, staleDate: Date().addingTimeInterval(120))) }
    }

    func end() {
        guard let a = activity else { return }
        activity = nil
        lastState = nil
        Task { await a.end(nil, dismissalPolicy: .immediate) }
    }
}
