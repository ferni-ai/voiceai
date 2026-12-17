import Foundation

/// Breathing rhythm patterns matching `apps/web/src/ui/breathing-guide-modal.ui.ts` (#5380).
public enum BreathingPattern: String, CaseIterable, Identifiable, Equatable, Sendable {
    case relaxing
    case box
    case sleep
    case focus

    public var id: String { rawValue }

    public struct Phase: Equatable, Sendable {
        public enum Kind: String, Equatable, Sendable {
            case inhale, hold, exhale, rest
        }
        public let kind: Kind
        public let seconds: Int
        public let cue: String

        public init(kind: Kind, seconds: Int, cue: String) {
            self.kind = kind; self.seconds = seconds; self.cue = cue
        }
    }

    public var title: String {
        switch self {
        case .relaxing: "Gentle calm"
        case .box: "Box breathing"
        case .sleep: "4-7-8 unwind"
        case .focus: "Coherent steady"
        }
    }

    public var subtitle: String {
        switch self {
        case .relaxing: "4s in · 2s hold · 6s out"
        case .box: "4s in · 4s hold · 4s out · 4s rest"
        case .sleep: "4s in · 7s hold · 8s out"
        case .focus: "5s in · 5s out"
        }
    }

    public var phases: [Phase] {
        switch self {
        case .relaxing:
            [.init(kind: .inhale, seconds: 4, cue: "Breathe in"),
             .init(kind: .hold, seconds: 2, cue: "Hold gently"),
             .init(kind: .exhale, seconds: 6, cue: "Let it go")]
        case .box:
            [.init(kind: .inhale, seconds: 4, cue: "Breathe in"),
             .init(kind: .hold, seconds: 4, cue: "Hold"),
             .init(kind: .exhale, seconds: 4, cue: "Breathe out"),
             .init(kind: .rest, seconds: 4, cue: "Rest")]
        case .sleep:
            [.init(kind: .inhale, seconds: 4, cue: "Breathe in"),
             .init(kind: .hold, seconds: 7, cue: "Hold softly"),
             .init(kind: .exhale, seconds: 8, cue: "Slow exhale")]
        case .focus:
            [.init(kind: .inhale, seconds: 5, cue: "Breathe in"),
             .init(kind: .exhale, seconds: 5, cue: "Breathe out")]
        }
    }

    /// Maps `breathing_exercise` voice payloads using the same precedence as web (`technique` -> `purpose` -> `pattern`).
    public static func from(technique: String? = nil, purpose: String? = nil, pattern: String? = nil) -> BreathingPattern {
        switch technique?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "simple": return .relaxing
        case "box": return .box
        case "4-7-8": return .sleep
        case "coherent": return .focus
        default: break
        }
        switch purpose?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "calm": return .relaxing
        case "presence": return .box
        case "sleep": return .sleep
        case "energize": return .focus
        default: break
        }
        if let raw = pattern?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
           let parsed = BreathingPattern(rawValue: raw) {
            return parsed
        }
        return .relaxing
    }

    /// Tactile CoreHaptics breathing swells require explicit opt-in and never play during crisis or Reduce Motion.
    public static func allowsTactileHaptics(hadCrisis: Bool, reduceMotion: Bool, userOptedIn: Bool) -> Bool {
        userOptedIn && !hadCrisis && !reduceMotion
    }
}
