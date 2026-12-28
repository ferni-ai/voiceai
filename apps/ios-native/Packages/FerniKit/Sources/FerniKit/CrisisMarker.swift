import Foundation
import Observation

/// A crisis during a call (#2868 item 38): the server's `crisis_detected`,
/// `emotional_intervention`, or `humanization_signal` (`concernLevel: "crisis"`)
/// signals (CallSession), and 988 opened during the call (`isCrisisLine`; hooked up
/// with the final crisis call screen after the landing train). Such a call is never
/// a "good call", and the check-in ask stays away until a later good call without one.
@MainActor
public enum CrisisMarker {
    @MainActor
    @Observable
    final class State {
        var thisCall = false
        var latestCallHadCrisis = false
        var isEnabled = true
        fileprivate init() {}
    }

    private static let state = State()

    /// Set during the current call; read and cleared as the call ends.
    public static var thisCall: Bool { state.thisCall }

    /// Whether the latest call had a crisis, for its sounds and avatar (#2868 items 2 & 46):
    /// set by `mark()` and, unlike `thisCall`, kept through the call's end, because
    /// the goodbye plays after `endCall()` has cleared `thisCall`. Cleared only
    /// when the next call begins (`beginCall()`). Backed by `@Observable` so SwiftUI
    /// views such as `CallAvatar` update live mid-call.
    public static var latestCallHadCrisis: Bool { state.latestCallHadCrisis }

    /// Remote safety kill switch from `GET /api/app-config/ios` (`crisisMode`).
    /// Fail-safe default is `true`; only an explicit server `false` turns it off.
    public static var isEnabled: Bool { state.isEnabled }

    public static func mark() {
        guard state.isEnabled else { return }
        state.thisCall = true
        state.latestCallHadCrisis = true
        CheckInAsk.afterCrisis.withLock { $0 = true }
    }

    /// Applies the remote `crisisMode` setting. Disabling clears any active
    /// in-memory crisis mark so an emergency kill switch takes effect immediately.
    public static func setEnabled(_ enabled: Bool) {
        state.isEnabled = enabled
        if !enabled {
            state.thisCall = false
            state.latestCallHadCrisis = false
            CheckInAsk.afterCrisis.withLock { $0 = false }
        }
    }

    /// A new call is starting: its sounds play again until it's marked.
    public static func beginCall() {
        state.latestCallHadCrisis = false
    }

    /// Forgets any mark (tests). It's in memory only, so the app's end forgets it too.
    public static func reset() {
        state.isEnabled = true
        state.thisCall = false
        state.latestCallHadCrisis = false
        CheckInAsk.afterCrisis.withLock { $0 = false }
    }

    /// Whether this call had a crisis, cleared for the next one. A call that
    /// fails never gets here, so its mark carries to the next call: that one
    /// isn't counted either, which errs toward not asking.
    public static func endCall() -> Bool {
        defer { state.thisCall = false }
        return state.thisCall
    }

    /// The server's crisis signals (the same messages ExpressionEventMapper handles):
    /// `crisis_detected`, `emotional_intervention`, or `humanization_signal` with
    /// `concernLevel == "crisis"`.
    public static func isCrisisSignal(_ json: [String: Any]) -> Bool {
        guard let type = json["type"] as? String else { return false }
        switch type {
        case "crisis_detected", "emotional_intervention":
            return true
        case "humanization_signal":
            return json["concernLevel"] as? String == "crisis"
        default:
            return false
        }
    }

    /// `tel:988`, `sms:988`, or the 988 Lifeline online chat (`https://988lifeline.org/chat`).
    public static func isCrisisLine(_ url: URL) -> Bool {
        let scheme = url.scheme?.lowercased() ?? ""
        if ["tel", "sms"].contains(scheme) && url.absoluteString.hasSuffix(":988") {
            return true
        }
        return scheme == "https"
            && url.host?.lowercased() == "988lifeline.org"
            && url.path.lowercased().hasPrefix("/chat")
    }
}
