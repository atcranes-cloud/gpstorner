import WidgetKit
import SwiftUI
import ActivityKit

@main
struct GPSTornerWidgets: WidgetBundle {
    var body: some Widget {
        StatusWidget()
        GPSTornerLiveActivity()
    }
}

// MARK: - Home / Lock screen widget

struct StatusEntry: TimelineEntry {
    let date: Date
    let snapshot: SharedSnapshot
}

struct StatusProvider: TimelineProvider {
    func placeholder(in context: Context) -> StatusEntry {
        StatusEntry(date: .now, snapshot: SharedSnapshot(active: true, modeTitle: "Chůze", modeSymbol: "figure.walk", output: "app", lat: 50.0875, lng: 14.4213, placeName: "Praha", startedAt: .now, updatedAt: .now))
    }
    func getSnapshot(in context: Context, completion: @escaping (StatusEntry) -> Void) { completion(StatusEntry(date: .now, snapshot: SharedSnapshot.load())) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<StatusEntry>) -> Void) {
        let snap = SharedSnapshot.load()
        var entries = [StatusEntry(date: .now, snapshot: snap.expiredIfOld())]
        // A running app rewrites the snapshot every 30 s. If that stops (app closed or suspended), show "not active".
        if snap.active {
            let expiry = max(snap.updatedAt.addingTimeInterval(SharedSnapshot.maxAge), .now.addingTimeInterval(1))
            var off = snap; off.active = false; off.output = "app"
            entries.append(StatusEntry(date: expiry, snapshot: off))
        }
        completion(Timeline(entries: entries, policy: .after(.now.addingTimeInterval(15 * 60))))
    }
}

struct StatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "GPSTornerStatus", provider: StatusProvider()) { entry in
            StatusWidgetView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("Stav GPSTorner")
        .description("Aktivní simulace, režim a zda se mění poloha iPhonu.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular])
    }
}

struct StatusWidgetView: View {
    let entry: StatusEntry
    @Environment(\.widgetFamily) private var family

    private var s: SharedSnapshot { entry.snapshot }
    private var outputText: String {
        switch s.output { case "verified": "iPhone: ověřeno"; case "sent": "iPhone: ověřuji"; default: "Jen v aplikaci" }
    }
    private var outputColor: Color {
        switch s.output { case "verified": .green; case "sent": .yellow; default: .orange }
    }

    var body: some View {
        switch family {
        case .accessoryCircular:
            ZStack { AccessoryWidgetBackground(); Image(systemName: s.active ? s.modeSymbol : "location.slash").font(.title2) }
                .widgetURL(URL(string: "gpstorner://open"))
        case .accessoryRectangular:
            VStack(alignment: .leading) {
                Label(s.active ? s.modeTitle : "GPSTorner", systemImage: s.active ? s.modeSymbol : "location.slash").font(.headline)
                Text(s.active ? (s.placeName ?? coords) : "Simulace neběží").font(.caption).lineLimit(1)
                if s.active { Text(outputText).font(.caption2) }
            }
        default:
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Image(systemName: s.active ? s.modeSymbol : "location.slash").font(.title2).foregroundStyle(Color("AccentColor"))
                    Spacer()
                    Circle().fill(s.active ? outputColor : .gray).frame(width: 10, height: 10)
                }
                Text(s.active ? s.modeTitle : "Neaktivní").font(.headline)
                if s.active {
                    Text(s.placeName ?? coords).font(.caption).lineLimit(2)
                    Text(outputText).font(.caption2).foregroundStyle(.secondary)
                    if let st = s.startedAt, family == .systemMedium { Text(st, style: .relative).font(.caption2).foregroundStyle(.secondary) }
                } else {
                    Text("Otevřete GPSTorner a zvolte místo.").font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .widgetURL(URL(string: "gpstorner://open"))
        }
    }

    private var coords: String {
        guard let la = s.lat, let lo = s.lng else { return "–" }
        return String(format: "%.4f, %.4f", la, lo)
    }
}

// MARK: - Live Activity + Dynamic Island

struct GPSTornerLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: GPSTornerActivityAttributes.self) { context in
            LockScreenView(context: context)
                .activityBackgroundTint(Color.black.opacity(0.35))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(context.state.modeTitle, systemImage: context.state.modeSymbol).font(.headline)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text("\(Int(context.state.speedKmh)) km/h").font(.headline.monospacedDigit())
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(context.isStale ? "GPSTorner neběží" : context.state.status).font(.caption).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(String(format: "%.5f, %.5f", context.state.lat, context.state.lng)).font(.caption.monospacedDigit())
                            Spacer()
                            Text(context.attributes.startedAt, style: .timer).font(.caption.monospacedDigit())
                        }
                        if let p = context.state.progress { ProgressView(value: p) }
                        OutputLabel(code: context.state.output, text: context.state.outputLabel)
                    }
                }
            } compactLeading: {
                Image(systemName: context.state.modeSymbol).foregroundStyle(Color("AccentColor"))
            } compactTrailing: {
                Text("\(Int(context.state.speedKmh))").font(.caption.monospacedDigit())
            } minimal: {
                Image(systemName: context.state.modeSymbol)
            }
            .widgetURL(URL(string: "gpstorner://open"))
        }
    }
}

struct OutputLabel: View {
    var code: String
    var text: String
    var body: some View {
        HStack(spacing: 4) {
            Circle().fill(code == "verified" ? Color.green : code == "sent" ? .yellow : .orange).frame(width: 7, height: 7)
            Text(text).font(.caption2)
        }
    }
}

struct LockScreenView: View {
    let context: ActivityViewContext<GPSTornerActivityAttributes>
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label(context.state.modeTitle, systemImage: context.state.modeSymbol).font(.headline)
                Spacer()
                Text(context.attributes.startedAt, style: .timer).font(.headline.monospacedDigit())
            }
            if context.isStale {
                Label("GPSTorner neběží – aplikace byla ukončena nebo uspána. Otevřete ji.", systemImage: "pause.circle").font(.subheadline)
            } else {
                Text(context.state.status).font(.subheadline).lineLimit(1)
            }
            HStack {
                Text("\(Int(context.state.speedKmh)) km/h")
                Text("·")
                Text(context.state.travelledM < 1000 ? "\(Int(context.state.travelledM)) m" : String(format: "%.2f km", context.state.travelledM / 1000))
                Spacer()
                Text(String(format: "%.4f, %.4f", context.state.lat, context.state.lng)).monospacedDigit()
            }
            .font(.caption)
            if let p = context.state.progress { ProgressView(value: p).tint(Color("AccentColor")) }
            OutputLabel(code: context.state.output, text: context.state.outputLabel)
        }
        .padding()
        .foregroundStyle(.white)
    }
}
