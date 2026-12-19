import Foundation

/// Safe hands-free action exposed on a CarPlay voice commute template (`#5383`).
public enum CarPlaySafeAction: String, CaseIterable, Codable, Equatable, Sendable {
    case startMorningBrief
    case captureQuickThought

    public var title: String {
        switch self {
        case .startMorningBrief: "Start commute brief"
        case .captureQuickThought: "Capture quick thought"
        }
    }
}

/// Driving-safe CarPlay commute brief descriptor: short glanceable title (<= 60 chars),
/// concise spoken prompt (<= 120 chars), and at most 2 hands-free actions.
public struct CarPlayCommuteBrief: Equatable, Sendable {
    public static let maxTitleChars = 60
    public static let maxSpokenChars = 120
    public static let maxActions = 2

    public let title: String
    public let spokenIntro: String
    public let actions: [CarPlaySafeAction]

    public init(title: String, spokenIntro: String, actions: [CarPlaySafeAction]) {
        self.title = String(title.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.maxTitleChars))
        self.spokenIntro = String(spokenIntro.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.maxSpokenChars))
        self.actions = Array(actions.prefix(Self.maxActions))
    }
}

/// Pure coordinator for CarPlay voice-first commute briefs (`#5383`).
/// Always fail-closed when `playDelightEnabled == false`, signed out, or in crisis.
public enum CarPlayCommuteCoordinator {
    public static func makeBrief(
        playDelightEnabled: Bool,
        isSignedIn: Bool,
        hadCrisis: Bool,
        nextEventTitle: String? = nil,
        openPromisesCount: Int = 0
    ) -> CarPlayCommuteBrief? {
        guard playDelightEnabled, isSignedIn, !hadCrisis else { return nil }
        let safePromises = max(0, openPromisesCount)
        let cleanEvent = nextEventTitle?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let title: String
        let spoken: String
        if !cleanEvent.isEmpty {
            let shortEvent = String(cleanEvent.prefix(34))
            title = "Before \(shortEvent)"
            spoken = "Eyes on the road. Ready for a quick voice prep before \(shortEvent)?"
        } else if safePromises > 0 {
            let noun = safePromises == 1 ? "promise" : "promises"
            title = "Commute brief · \(safePromises) \(noun)"
            spoken = "Hands-free check-in ready. You have \(safePromises) open \(noun) to review aloud."
        } else {
            title = "Ferni commute brief"
            spoken = "Hands-free voice check-in ready whenever you want to talk."
        }
        return CarPlayCommuteBrief(
            title: title,
            spokenIntro: spoken,
            actions: [.startMorningBrief, .captureQuickThought]
        )
    }
}

/// Kind of scheduled coaching transition alarm (`AlarmKit` on iOS 26, `#5383`).
public enum CoachingAlarmKind: String, CaseIterable, Codable, Equatable, Sendable {
    case morningRitual
    case preEventGrounding
    case eveningWindDown
}

/// Pure specification for a user-opted-in `AlarmKit` coaching transition alarm.
public struct CoachingAlarmSpec: Identifiable, Codable, Equatable, Sendable {
    public static let maxTitleChars = 60

    public let id: String
    public let kind: CoachingAlarmKind
    public let title: String
    public let fireDate: Date
    public let piercesFocus: Bool

    public init?(
        id: String,
        kind: CoachingAlarmKind,
        title: String,
        fireDate: Date,
        piercesFocus: Bool = false
    ) {
        let cleanId = id.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanId.isEmpty,
              cleanId.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }),
              !cleanTitle.isEmpty else {
            return nil
        }
        self.id = String(cleanId.prefix(64))
        self.kind = kind
        self.title = String(cleanTitle.prefix(Self.maxTitleChars))
        self.fireDate = fireDate
        self.piercesFocus = piercesFocus
    }
}

/// Platform driver seam for `AlarmKit` scheduling so domain rules stay 100% unit-testable.
public protocol CoachingAlarmDriver: Sendable {
    func schedule(_ alarm: CoachingAlarmSpec) async throws
    func cancel(id: String) async
    func cancelAll() async
}

/// No-op driver used when `IOS_PLAY_DELIGHT` is off or on platforms without `AlarmKit`.
public struct NoOpCoachingAlarmDriver: CoachingAlarmDriver {
    public init() {}
    public func schedule(_ alarm: CoachingAlarmSpec) async throws {}
    public func cancel(id: String) async {}
    public func cancelAll() async {}
}

public enum AlarmScheduleOutcome: Equatable, Sendable {
    case scheduled(CoachingAlarmSpec)
    case blockedFlagOff
    case blockedCrisis
    case blockedSignedOut
    case blockedPastDate
    case blockedLimitReached
    case cancelled
    case failed
}

/// Account-isolated, generation-guarded, crisis fail-closed scheduler for `AlarmKit` alarms (`#5383`).
/// Caps active alarms at 3 (including in-flight reservations), defaults `piercesFocus` to false,
/// serializes account/crisis `cancelAll` before subsequent schedules, and never resurrects cleared alarms.
@MainActor
public final class CoachingAlarmScheduler {
    public static let maxActiveAlarms = 3

    public private(set) var scheduledAlarms: [CoachingAlarmSpec] = []
    public private(set) var activeUid: String?

    private let driver: any CoachingAlarmDriver
    private let now: @Sendable () -> Date
    private var generation: UInt64 = 0
    private var idGenerations: [String: UInt64] = [:]
    private var inFlightIds: Set<String> = []
    private var pendingCancelAll: Task<Void, Never>?

    public init(
        driver: any CoachingAlarmDriver = NoOpCoachingAlarmDriver(),
        now: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.driver = driver
        self.now = now
    }

    public func useAccount(_ uid: String?) async {
        let clean = uid?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalized = (clean?.isEmpty == false) ? clean : nil
        if normalized != activeUid {
            activeUid = normalized
            await invalidateAndCancelAll()
        }
    }

    @discardableResult
    public func schedule(
        _ alarm: CoachingAlarmSpec,
        playDelightEnabled: Bool,
        hadCrisis: Bool
    ) async -> AlarmScheduleOutcome {
        if !playDelightEnabled {
            await invalidateAndCancelAll()
            return .blockedFlagOff
        }
        if hadCrisis {
            await invalidateAndCancelAll()
            return .blockedCrisis
        }
        guard let uidAtStart = activeUid else {
            await invalidateAndCancelAll()
            return .blockedSignedOut
        }
        guard alarm.fireDate > now() else {
            return .blockedPastDate
        }

        // Wait for any prior account/crisis cancelAll to complete before calling driver.schedule.
        if let pending = pendingCancelAll {
            let genBeforeWait = generation
            let idGenBeforeWait = idGenerations[alarm.id, default: 0]
            await pending.value
            if generation != genBeforeWait || idGenerations[alarm.id, default: 0] != idGenBeforeWait || activeUid != uidAtStart {
                return .cancelled
            }
        }

        // Reserve slot synchronously before suspending so concurrent calls cannot bypass maxActiveAlarms or duplicate IDs.
        let alreadyScheduled = scheduledAlarms.contains { $0.id == alarm.id }
        if inFlightIds.contains(alarm.id) {
            return .cancelled
        }
        let inFlightNewCount = inFlightIds.filter { id in !scheduledAlarms.contains { $0.id == id } }.count
        if !alreadyScheduled && (scheduledAlarms.count + inFlightNewCount) >= Self.maxActiveAlarms {
            return .blockedLimitReached
        }

        let startGen = generation
        let startIdGen = idGenerations[alarm.id, default: 0]
        inFlightIds.insert(alarm.id)
        defer { inFlightIds.remove(alarm.id) }

        do {
            try await driver.schedule(alarm)
            guard generation == startGen,
                  idGenerations[alarm.id, default: 0] == startIdGen,
                  activeUid == uidAtStart else {
                // Only cancel in the OS driver if no newer valid alarm owns this ID.
                if !scheduledAlarms.contains(where: { $0.id == alarm.id }) {
                    await driver.cancel(id: alarm.id)
                }
                return .cancelled
            }
            // Re-lookup by ID after await (never reuse pre-await array indices).
            if let idx = scheduledAlarms.firstIndex(where: { $0.id == alarm.id }) {
                scheduledAlarms[idx] = alarm
                return .scheduled(alarm)
            }
            guard scheduledAlarms.count < Self.maxActiveAlarms else {
                await driver.cancel(id: alarm.id)
                return .blockedLimitReached
            }
            scheduledAlarms.append(alarm)
            return .scheduled(alarm)
        } catch {
            return .failed
        }
    }

    public func cancel(id: String) async {
        idGenerations[id, default: 0] &+= 1
        scheduledAlarms.removeAll { $0.id == id }
        await driver.cancel(id: id)
    }

    public func cancelAll() async {
        await invalidateAndCancelAll()
    }

    private func invalidateAndCancelAll() async {
        generation &+= 1
        scheduledAlarms = []
        let previous = pendingCancelAll
        let driver = self.driver
        let task = Task {
            await previous?.value
            await driver.cancelAll()
        }
        pendingCancelAll = task
        await task.value
    }
}
