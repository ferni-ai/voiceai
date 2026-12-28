import Foundation

/// Privacy-safe non-PII daily ritual glance shared between the main app and the
/// `FerniLive` Lock Screen / Home Screen widget (#5383).
/// Stores ONLY integer counts and a UTC `YYYY-MM-DD` date stamp: zero names,
/// zero UIDs, zero ritual titles, and zero journal content.
public struct RitualStreakSnapshot: Equatable, Sendable {
    public let completedTodayCount: Int
    public let totalRituals: Int
    public let bestStreak: Int
    public let dayISO: String

    public init(completedTodayCount: Int, totalRituals: Int = 4, bestStreak: Int, dayISO: String) {
        let clampedTotal = min(max(totalRituals, 1), 8)
        self.totalRituals = clampedTotal
        self.completedTodayCount = min(max(completedTodayCount, 0), clampedTotal)
        self.bestStreak = max(0, bestStreak)
        self.dayISO = dayISO
    }

    public static func empty(dayISO: String = utcDayString(Date())) -> RitualStreakSnapshot {
        RitualStreakSnapshot(completedTodayCount: 0, totalRituals: 4, bestStreak: 0, dayISO: dayISO)
    }

    /// Rolls daily check-in count back to 0 once UTC date advances, while keeping best streak.
    public func effectiveCompletedToday(on currentDayISO: String = utcDayString(Date())) -> Int {
        dayISO == currentDayISO ? completedTodayCount : 0
    }

    public func fractionCompleted(on currentDayISO: String = utcDayString(Date())) -> Double {
        Double(effectiveCompletedToday(on: currentDayISO)) / Double(max(totalRituals, 1))
    }

    public static func utcDayString(_ date: Date = Date()) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withFullDate]
        f.timeZone = TimeZone(secondsFromGMT: 0)
        return f.string(from: date)
    }

    public static func nextUTCMidnight(after date: Date = Date()) -> Date {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        let start = cal.startOfDay(for: date)
        return cal.date(byAdding: .day, value: 1, to: start) ?? date.addingTimeInterval(86_400)
    }
}

/// App Group UserDefaults bridge for `RitualStreakSnapshot`.
/// Fails closed (clears stored data) on crisis, sign-out, or account deletion.
public struct RitualStreakSnapshotStore: Sendable {
    public static let appGroupID = "group.com.sethdford.ferni"
    public static let widgetKind = "FerniDailyRitualStreak"
    public static let shared = RitualStreakSnapshotStore()

    private static let completedKey = "ferni.widget.rituals.completedToday"
    private static let totalKey = "ferni.widget.rituals.total"
    private static let bestStreakKey = "ferni.widget.rituals.bestStreak"
    private static let dayKey = "ferni.widget.rituals.dayISO"

    private let suiteName: String

    public init(suiteName: String = RitualStreakSnapshotStore.appGroupID) {
        self.suiteName = suiteName
    }

    private func defaults() -> UserDefaults? {
        UserDefaults(suiteName: suiteName)
    }

    public func load(todayISO: String = RitualStreakSnapshot.utcDayString()) -> RitualStreakSnapshot {
        guard let d = defaults(), let storedDay = d.string(forKey: Self.dayKey), !storedDay.isEmpty else {
            return .empty(dayISO: todayISO)
        }
        return RitualStreakSnapshot(
            completedTodayCount: d.integer(forKey: Self.completedKey),
            totalRituals: d.object(forKey: Self.totalKey) != nil ? d.integer(forKey: Self.totalKey) : 4,
            bestStreak: d.integer(forKey: Self.bestStreakKey),
            dayISO: storedDay
        )
    }

    public func save(_ snapshot: RitualStreakSnapshot, isCrisis: Bool) {
        if isCrisis {
            clear()
            return
        }
        guard let d = defaults() else { return }
        d.set(snapshot.completedTodayCount, forKey: Self.completedKey)
        d.set(snapshot.totalRituals, forKey: Self.totalKey)
        d.set(snapshot.bestStreak, forKey: Self.bestStreakKey)
        d.set(snapshot.dayISO, forKey: Self.dayKey)
    }

    public func clear() {
        guard let d = defaults() else { return }
        d.removeObject(forKey: Self.completedKey)
        d.removeObject(forKey: Self.totalKey)
        d.removeObject(forKey: Self.bestStreakKey)
        d.removeObject(forKey: Self.dayKey)
    }
}
