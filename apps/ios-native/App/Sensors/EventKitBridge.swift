#if FERNI_SENSOR_PACK
import EventKit
import Foundation

/// Ephemeral call-only schedule window. Never written to disk, UserDefaults, or Firestore.
public struct EphemeralEventWindow: Codable, Sendable, Equatable {
    public let startsAtIso: String
    public let endsAtIso: String
    public let busy: Bool
    public let ephemeralOnly: Bool

    public init(startsAtIso: String, endsAtIso: String, busy: Bool) {
        self.startsAtIso = startsAtIso
        self.endsAtIso = endsAtIso
        self.busy = busy
        self.ephemeralOnly = true
    }
}

/// Reads today's busy/free windows strictly for the active voice call and clears memory on call end.
public actor EventKitBridge {
    private let store = EKEventStore()
    private let bundle: Bundle
    private var activeCallWindows: [EphemeralEventWindow] = []

    public init(bundle: Bundle = .main) {
        self.bundle = bundle
    }

    public func loadEphemeralCallWindows(now: Date = Date(), horizonHours: Int = 18) async -> [EphemeralEventWindow] {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else {
            activeCallWindows = []
            return []
        }
        let granted: Bool
        do {
            granted = try await store.requestFullAccessToEvents()
        } catch {
            activeCallWindows = []
            return []
        }
        guard granted else {
            activeCallWindows = []
            return []
        }

        let end = now.addingTimeInterval(TimeInterval(max(1, min(horizonHours, 24)) * 3600))
        let predicate = store.predicateForEvents(withStart: now, end: end, calendars: nil)
        let formatter = ISO8601DateFormatter()
        let events = store.events(matching: predicate).prefix(24)
        activeCallWindows = events.compactMap { event in
            guard let startDate = event.startDate, let endDate = event.endDate else { return nil }
            return EphemeralEventWindow(
                startsAtIso: formatter.string(from: startDate),
                endsAtIso: formatter.string(from: endDate),
                busy: event.availability != .free
            )
        }
        return activeCallWindows
    }

    /// Invoked immediately when the voice call ends to guarantee zero retention.
    public func clearEphemeralWindows() {
        activeCallWindows.removeAll(keepingCapacity: false)
    }

    public func cachedWindowCount() -> Int {
        activeCallWindows.count
    }
}
#endif
