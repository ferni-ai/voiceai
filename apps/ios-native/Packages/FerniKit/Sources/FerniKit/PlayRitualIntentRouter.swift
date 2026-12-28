import Foundation

/// Pure routing and fail-closed gating for Siri & Shortcuts Play/Ritual intents (#5383).
/// Keeps AppIntents testable in `FerniKitTests` and guarantees zero "AI" copy (D2).
public enum PlayRitualIntentRouter {
    public enum GateOutcome: Equatable, Sendable {
        case allow
        case flagOff
        case crisisSuppressed
    }

    public static func gate(playDelightEnabled: Bool, isCrisis: Bool) -> GateOutcome {
        guard playDelightEnabled else { return .flagOff }
        guard !isCrisis else { return .crisisSuppressed }
        return .allow
    }

    public static func resolveRitual(id: String) -> DailyRitualCard? {
        DailyRitualCard.defaults.first { $0.id == id }
    }

    public static func resolveGame(id: String) -> PlayGame? {
        PlayGame.curatedCatalog.first { $0.id == id }
    }

    public static func unavailableDialog(for outcome: GateOutcome) -> String {
        switch outcome {
        case .flagOff:
            return "Play and daily rituals aren't turned on in this build yet."
        case .crisisSuppressed:
            return "Ferni is keeping things quiet right now. Open Ferni whenever you'd like to talk."
        case .allow:
            return ""
        }
    }

    public static func ritualCompletedDialog(title: String, streak: Int, posture: FerniFocusPosture = .personal) -> String {
        if posture.prefersBriefReplies {
            return streak > 1 ? "Logged \(title) (\(streak)d)." : "Logged \(title)."
        }
        if streak > 1 {
            return "\(title) is logged. That's \(streak) days in a row."
        }
        return "\(title) is logged for today."
    }

    public static func gameReadyDialog(name: String, alreadyLive: Bool, posture: FerniFocusPosture = .personal) -> String {
        if posture.prefersBriefReplies {
            return alreadyLive ? "Starting \(name)." : "Opening Ferni for \(name)."
        }
        return alreadyLive
            ? "Starting \(name) with Ferni."
            : "Opening Ferni so you can play \(name) together."
    }

    public static func capturedThoughtDialog(kind: DistilledNoteKind, posture: FerniFocusPosture = .personal) -> String {
        let label = switch kind {
        case .promise: "promise"
        case .rehearsal: "conversation prep"
        case .energy: "energy note"
        case .reflection: "reflection"
        }
        if posture.prefersBriefReplies {
            return "Saved locally: \(label)."
        }
        return "Saved locally as a private \(label)."
    }
}
