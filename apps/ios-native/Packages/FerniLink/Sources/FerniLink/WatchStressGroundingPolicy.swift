import Foundation

/// Privacy-safe on-watch biometric & context snapshot for JITAI micro-grounding (`#5383`).
public struct WatchBiometricSnapshot: Equatable, Sendable {
    public let heartRateBpm: Double
    public let baselineHeartRateBpm: Double
    public let hrvMs: Double?
    public let minutesToNextEvent: Int?
    public let isDriving: Bool
    public let isSleeping: Bool
    public let isExercising: Bool
    public let inCall: Bool
    public let hadCrisis: Bool

    public init(
        heartRateBpm: Double,
        baselineHeartRateBpm: Double,
        hrvMs: Double? = nil,
        minutesToNextEvent: Int? = nil,
        isDriving: Bool = false,
        isSleeping: Bool = false,
        isExercising: Bool = false,
        inCall: Bool = false,
        hadCrisis: Bool = false
    ) {
        self.heartRateBpm = heartRateBpm
        self.baselineHeartRateBpm = baselineHeartRateBpm
        self.hrvMs = hrvMs
        self.minutesToNextEvent = minutesToNextEvent
        self.isDriving = isDriving
        self.isSleeping = isSleeping
        self.isExercising = isExercising
        self.inCall = inCall
        self.hadCrisis = hadCrisis
    }
}

/// 30-second wrist breath guide (3 cycles of 4s inhale + 6s exhale).
public struct WatchBreathGuide: Equatable, Sendable {
    public let title: String
    public let prompt: String
    public let inhaleSeconds: Int
    public let exhaleSeconds: Int
    public let cycles: Int

    public var totalSeconds: Int { (inhaleSeconds + exhaleSeconds) * cycles }

    public static let preEventReset = WatchBreathGuide(
        title: "30-second reset",
        prompt: "Three slow breaths before you step in.",
        inhaleSeconds: 4,
        exhaleSeconds: 6,
        cycles: 3
    )

    public static let pulseReset = WatchBreathGuide(
        title: "30-second reset",
        prompt: "Three slow breaths to settle your pulse.",
        inhaleSeconds: 4,
        exhaleSeconds: 6,
        cycles: 3
    )
}

public enum WatchGroundingDecision: Equatable, Sendable {
    case trigger(WatchBreathGuide)
    case skip(reason: String)
}

/// Anti-fatigue JITAI stress-spike micro-grounding policy shared by iOS & watchOS (`#5383`).
/// Requires an HR spike paired with low HRV or an upcoming event within 20 minutes;
/// suppresses when disabled, in crisis, driving, sleeping, exercising, or on a call;
/// enforces <= 2 nudges/UTC day and 3h cooldown.
public struct WatchStressGroundingPolicy: Sendable {
    public static let maxDailyNudges = 2
    public static let cooldownSeconds: TimeInterval = 3 * 3600
    public static let hrSpikeThresholdBpm = 18.0
    public static let lowHrvThresholdMs = 28.0
    public static let preEventWindowMinutes = 20

    public private(set) var lastNudgeAt: Date?
    public private(set) var dailyNudgeCount: Int = 0
    public private(set) var trackedUtcDay: String = ""

    public init() {}

    public mutating func reset() {
        lastNudgeAt = nil
        dailyNudgeCount = 0
        trackedUtcDay = ""
    }

    public mutating func evaluate(
        snapshot: WatchBiometricSnapshot,
        enabled: Bool,
        now: Date = Date()
    ) -> WatchGroundingDecision {
        guard enabled else { return .skip(reason: "disabled") }
        if snapshot.hadCrisis {
            reset()
            return .skip(reason: "crisis")
        }
        guard !snapshot.isDriving else { return .skip(reason: "driving") }
        guard !snapshot.isSleeping else { return .skip(reason: "sleeping") }
        guard !snapshot.isExercising else { return .skip(reason: "exercising") }
        guard !snapshot.inCall else { return .skip(reason: "in_call") }
        guard snapshot.heartRateBpm.isFinite, snapshot.baselineHeartRateBpm.isFinite,
              snapshot.heartRateBpm > 0, snapshot.baselineHeartRateBpm > 0 else {
            return .skip(reason: "invalid_hr")
        }

        let day = Self.utcDay(now)
        if !trackedUtcDay.isEmpty && day < trackedUtcDay {
            return .skip(reason: "stale_sample")
        }
        if let last = lastNudgeAt {
            if now < last { return .skip(reason: "stale_sample") }
            if now.timeIntervalSince(last) < Self.cooldownSeconds {
                return .skip(reason: "cooldown")
            }
        }
        if trackedUtcDay.isEmpty || day > trackedUtcDay {
            trackedUtcDay = day
            dailyNudgeCount = 0
        }
        guard dailyNudgeCount < Self.maxDailyNudges else { return .skip(reason: "daily_cap") }

        let hrSpike = (snapshot.heartRateBpm - snapshot.baselineHeartRateBpm) >= Self.hrSpikeThresholdBpm
        let lowHrv = snapshot.hrvMs.map { $0.isFinite && $0 > 0 && $0 <= Self.lowHrvThresholdMs } ?? false
        let preEvent = snapshot.minutesToNextEvent.map { $0 >= 1 && $0 <= Self.preEventWindowMinutes } ?? false

        guard hrSpike && (lowHrv || preEvent) else {
            return .skip(reason: "calm")
        }

        lastNudgeAt = now
        dailyNudgeCount += 1
        return .trigger(preEvent ? .preEventReset : .pulseReset)
    }

    public static func utcDay(_ date: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withFullDate]
        f.timeZone = TimeZone(secondsFromGMT: 0)
        return f.string(from: date)
    }
}
