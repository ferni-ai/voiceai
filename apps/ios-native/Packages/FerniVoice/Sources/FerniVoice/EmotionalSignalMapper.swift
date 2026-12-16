import CoreFoundation
import FerniDesign
import Foundation

/// A felt-presence emotional cue parsed from the LiveKit data channel or
/// agent participant attributes, ready for `CallFeedback.playEmotional`.
public struct EmotionalSignal: Equatable, Sendable {
    public let trigger: EmotionalHapticTrigger
    public let explicitGroundingOptIn: Bool

    public init(trigger: EmotionalHapticTrigger, explicitGroundingOptIn: Bool = false) {
        self.trigger = trigger
        self.explicitGroundingOptIn = explicitGroundingOptIn
    }
}

/// Pure wire mapper for felt-presence emotional haptic cues (`IOS_EMOTIONAL_HAPTICS`).
///
/// Matches the backend/web data-channel payloads:
/// - `memory_callback` (or `humanization_signal` with `signalType: "memory_callback"`) -> `.memoryCallback`
/// - `celebration` or `humanization_signal` with `signalType: "breakthrough"` -> `.keyedMoment(.win)`
/// - `breathing_exercise` / `grounding_breath` -> `.groundingRequest` (with explicit opt-in tracking)
/// - Agent attributes `lk.agent.register` / `ferni.register` matching whisper -> `.registerAttribute`
public enum EmotionalSignalMapper: Sendable {
    public static let registerAttributeKeys: [String] = [
        "lk.agent.register",
        "ferni.register",
    ]

    public static func signal(from json: [String: Any]) -> EmotionalSignal? {
        guard let type = json["type"] as? String else { return nil }
        switch type {
        case "memory_callback":
            return EmotionalSignal(trigger: .memoryCallback)
        case "celebration":
            return EmotionalSignal(trigger: .keyedMoment(.win))
        case "humanization_signal":
            switch json["signalType"] as? String {
            case "breakthrough":
                return EmotionalSignal(trigger: .keyedMoment(.win))
            case "memory_callback":
                return EmotionalSignal(trigger: .memoryCallback)
            default:
                return nil
            }
        case "breathing_exercise":
            // Tool-invoked breathing exercises carry caller opt-in unless explicitly disabled.
            let optIn = strictBool(json["explicitOptIn"]) ?? strictBool(json["userRequested"]) ?? true
            return EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: optIn)
        case "grounding_breath":
            // Ambient grounding_breath fails closed unless the payload explicitly opts in.
            let optIn = (strictBool(json["explicitOptIn"]) ?? strictBool(json["userRequested"])) == true
            return EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: optIn)
        default:
            return nil
        }
    }

    public static func signal(fromAttributes attributes: [String: String]) -> EmotionalSignal? {
        for key in registerAttributeKeys {
            if let value = attributes[key] {
                return EmotionalHapticTrigger.isWhisperRegister(value)
                    ? EmotionalSignal(trigger: .registerAttribute(value))
                    : nil
            }
        }
        return nil
    }

    private static func strictBool(_ value: Any?) -> Bool? {
        guard let number = value as? NSNumber,
              CFGetTypeID(number) == CFBooleanGetTypeID() else {
            return nil
        }
        return number.boolValue
    }
}
