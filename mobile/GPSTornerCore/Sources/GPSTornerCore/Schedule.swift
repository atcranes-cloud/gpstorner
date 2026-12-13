import Foundation

/// When a saved route should start. Evaluated in its own IANA time zone (DST-safe via Calendar).
public struct RouteSchedule: Codable, Hashable, Sendable {
    public enum Repeat: String, Codable, Sendable, CaseIterable { case once, daily, weekly }
    public var enabled: Bool
    public var hour: Int
    public var minute: Int
    public var repeatRule: Repeat
    /// for `.once`
    public var date: Date?
    /// for `.weekly`: 1 = Sunday … 7 = Saturday (Calendar weekday)
    public var weekdays: Set<Int>
    public var timeZoneID: String

    public init(enabled: Bool = true, hour: Int, minute: Int, repeatRule: Repeat, date: Date? = nil, weekdays: Set<Int> = [], timeZoneID: String = TimeZone.current.identifier) {
        self.enabled = enabled; self.hour = hour; self.minute = minute; self.repeatRule = repeatRule
        self.date = date; self.weekdays = weekdays; self.timeZoneID = timeZoneID
    }

    var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: timeZoneID) ?? .current
        return c
    }

    /// Next run strictly after `from`, nil when disabled or a past one-off.
    public func nextRun(after from: Date) -> Date? {
        guard enabled, (0..<24).contains(hour), (0..<60).contains(minute) else { return nil }
        let cal = calendar
        switch repeatRule {
        case .once:
            guard let day = date else { return nil }
            var c = cal.dateComponents([.year, .month, .day], from: day)
            c.hour = hour; c.minute = minute; c.second = 0
            guard let at = cal.date(from: c) else { return nil }
            return at > from ? at : nil
        case .daily, .weekly:
            let startDay = cal.startOfDay(for: from)
            for i in 0..<8 {
                guard let day = cal.date(byAdding: .day, value: i, to: startDay) else { continue }
                if repeatRule == .weekly && !weekdays.contains(cal.component(.weekday, from: day)) { continue }
                var c = cal.dateComponents([.year, .month, .day], from: day)
                c.hour = hour; c.minute = minute; c.second = 0
                if let at = cal.date(from: c), at > from { return at }
            }
            return nil
        }
    }

    /// All runs in [from, to).
    public func runs(from: Date, to: Date, max: Int = 500) -> [Date] {
        var out: [Date] = []
        var cursor = from.addingTimeInterval(-0.001)
        while out.count < max, let n = nextRun(after: cursor), n < to { out.append(n); cursor = n }
        return out
    }

    public var summary: String {
        let t = String(format: "%02d:%02d", hour, minute)
        switch repeatRule {
        case .once:
            let f = DateFormatter(); f.dateStyle = .medium; f.timeZone = calendar.timeZone; f.locale = Locale(identifier: "cs_CZ")
            return "Jednou \(date.map { f.string(from: $0) } ?? "–") v \(t)"
        case .daily: return "Denně v \(t)"
        case .weekly:
            let names = ["ne", "po", "út", "st", "čt", "pá", "so"]
            let days = weekdays.sorted { (($0 + 5) % 7) < (($1 + 5) % 7) }.map { names[($0 - 1) % 7] }.joined(separator: ", ")
            return "Týdně (\(days)) v \(t)"
        }
    }
}

public struct ScheduleConflict: Sendable, Equatable { public var a: Int; public var b: Int; public var at: Date }

public enum ScheduleMath {
    /// Overlapping run windows between schedules in the next `days` days. `items` = (schedule, expected duration s).
    public static func conflicts(_ items: [(RouteSchedule, Double)], from: Date, days: Int = 7) -> [ScheduleConflict] {
        let to = from.addingTimeInterval(Double(days) * 86_400)
        var w: [(id: Int, s: Date, e: Date)] = []
        for (i, it) in items.enumerated() where it.0.enabled {
            for r in it.0.runs(from: from, to: to) { w.append((i, r, r.addingTimeInterval(max(60, it.1)))) }
        }
        w.sort { $0.s < $1.s }
        var out: [ScheduleConflict] = []
        for i in w.indices {
            var j = i + 1
            while j < w.count && w[j].s < w[i].e {
                if w[i].id != w[j].id { out.append(ScheduleConflict(a: w[i].id, b: w[j].id, at: w[j].s)) }
                j += 1
            }
        }
        return out
    }
}
