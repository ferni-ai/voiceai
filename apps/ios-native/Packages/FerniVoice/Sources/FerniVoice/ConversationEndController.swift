import CoreFoundation
import Foundation

/// Wire signals for the goodbye wrap-up window (#2463, mirroring
/// `apps/web/src/app/conversation-continue.ts` and `planned-goodbye.ts`).
public enum ConversationEndSignal: Equatable, Sendable {
    /// Planned goodbye: wait `disconnectDelay`, then hang up unless held or continued.
    case end(reason: String, disconnectDelay: Duration)
    /// Caller is still speaking (interim transcript): hold the pending hang-up up to 8 s.
    case hold(reason: String)
    /// Server reopened the call (`crisis_hold` or `caller_spoke`): cancel hang-up and resume listening.
    case `continue`(reason: String)

    /// Reasons that represent a planned goodbye (matching `PLANNED_GOODBYE_REASONS`).
    /// Non-planned reasons (`idle_timeout`, `graceful_exit_failures`, unknown) do not auto-disconnect.
    public static let plannedGoodbyeReasons: Set<String> = [
        "goodbye_complete",
        "idle_after_goodbye",
        "user_request",
        "agent_exit",
    ]

    public static let defaultDisconnectDelay: Duration = .seconds(2)
    public static let agentExitDisconnectDelay: Duration = .milliseconds(1500)
    public static let maxDisconnectDelayMs: Double = 8_000
    public static let maxDisconnectDelay: Duration = .milliseconds(Int64(maxDisconnectDelayMs))

    public static func isPlannedGoodbye(_ reason: String) -> Bool {
        plannedGoodbyeReasons.contains(reason)
    }

    public static func parse(_ json: [String: Any]) -> ConversationEndSignal? {
        guard let type = json["type"] as? String else { return nil }
        switch type {
        case "conversation_end":
            guard let reason = json["reason"] as? String, isPlannedGoodbye(reason) else { return nil }
            let fallback = reason == "agent_exit" ? agentExitDisconnectDelay : defaultDisconnectDelay
            let delay = parseDelay(json["disconnectDelay"]) ?? fallback
            return .end(reason: reason, disconnectDelay: delay)
        case "conversation_hold":
            let reason = (json["reason"] as? String) ?? "caller_speaking"
            return .hold(reason: reason)
        case "conversation_continue":
            let reason = (json["reason"] as? String) ?? "caller_spoke"
            return .continue(reason: reason)
        default:
            return nil
        }
    }

    private static func parseDelay(_ raw: Any?) -> Duration? {
        guard let number = raw as? NSNumber,
              CFGetTypeID(number) != CFBooleanGetTypeID() else {
            return nil
        }
        let ms = number.doubleValue
        guard ms.isFinite, ms >= 0 else { return nil }
        let clampedMs = min(ms, maxDisconnectDelayMs)
        return .milliseconds(Int64(clampedMs.rounded()))
    }
}

/// Pure, clocked state machine for the post-goodbye disconnect window (#2463).
///
/// Mirrors `apps/web/src/app/conversation-continue.ts`:
/// - `schedule` starts a pending disconnect at `now + delay`.
/// - `hold` shifts the pending disconnect to `min(now + delay, endedAt + maxEndHold)`.
///   A hold never reopens a call or schedules one if none is pending.
/// - `cancel` clears the pending disconnect so the call carries on.
public struct ConversationEndController: Equatable, Sendable {
    public static let maxEndHold: Duration = .seconds(8)

    public struct Pending: Equatable, Sendable {
        public let reason: String
        public let delay: Duration
        public let endedAt: ContinuousClock.Instant
        public let deadline: ContinuousClock.Instant
    }

    public private(set) var pending: Pending?
    public var isEnding: Bool { pending != nil }

    public init() {}

    @discardableResult
    public mutating func schedule(
        reason: String,
        delay: Duration,
        now: ContinuousClock.Instant
    ) -> ContinuousClock.Instant {
        let clamped = min(max(.zero, delay), ConversationEndSignal.maxDisconnectDelay)
        let deadline = now + clamped
        pending = Pending(reason: reason, delay: clamped, endedAt: now, deadline: deadline)
        return deadline
    }

    @discardableResult
    public mutating func hold(now: ContinuousClock.Instant) -> ContinuousClock.Instant? {
        guard let current = pending else { return nil }
        let extended = min(now + current.delay, current.endedAt + Self.maxEndHold)
        let deadline = max(now, extended)
        pending = Pending(
            reason: current.reason,
            delay: current.delay,
            endedAt: current.endedAt,
            deadline: deadline
        )
        return deadline
    }

    @discardableResult
    public mutating func cancel() -> Bool {
        guard pending != nil else { return false }
        pending = nil
        return true
    }
}
