import CoreHaptics
import UIKit

/// The call's moments you can feel (ios-motion-spec §6.7). One per call event
/// at most; never per turn, per expression or per breath.
public enum HapticCue: String, CaseIterable, Equatable, Sendable {
    case presence, firstWord, handoff, goodbye, error, reconnected
    /// Ferni was touched at rest: the softest single tap.
    case touch

    // Felt-presence emotional cues (gated behind IOS_EMOTIONAL_HAPTICS=off).
    /// 650ms bell curve (0.10 -> 0.30 -> 0.08) for memory/callback warmth.
    case warmthSwell
    /// Dual transient synced to KeyedMoment.win frames 18 & 46 (at 60 fps).
    case earnedWinPop
    /// 4s-4s-6s somatic wave for explicit non-acute grounding opt-in.
    case groundingBreath
    /// Feather-light 0.15 tap for whisper register presence.
    case whisperTick

    /// The 7 baseline utility cues that always fire regardless of `IOS_EMOTIONAL_HAPTICS`.
    public static let utilityCases: [HapticCue] = [
        .presence, .firstWord, .handoff, .goodbye, .error, .reconnected, .touch,
    ]

    /// The 4 felt-presence emotional cues gated behind `IOS_EMOTIONAL_HAPTICS=off`.
    public static let emotionalCases: [HapticCue] = [
        .warmthSwell, .earnedWinPop, .groundingBreath, .whisperTick,
    ]

    /// Every utility and felt-presence haptic cue.
    public static let allSupportedCases: [HapticCue] = utilityCases + emotionalCases

    /// Keeps `CaseIterable` parity with the 7 always-on utility cues while
    /// `IOS_EMOTIONAL_HAPTICS` defaults to `off`.
    public static var allCases: [HapticCue] { utilityCases }

    /// Whether this cue is one of the 4 flag-gated felt-presence emotional cues.
    public var isEmotional: Bool {
        switch self {
        case .warmthSwell, .earnedWinPop, .groundingBreath, .whisperTick: true
        case .presence, .firstWord, .handoff, .goodbye, .error, .reconnected, .touch: false
        }
    }

    /// Non-essential playful emotional cues skipped under Reduce Motion and
    /// blocked whenever safety state is above `.none`.
    public var isPlayfulEmotional: Bool {
        switch self {
        case .warmthSwell, .earnedWinPop, .whisperTick: true
        case .groundingBreath, .presence, .firstWord, .handoff, .goodbye, .error, .reconnected, .touch: false
        }
    }
}

/// Mirror of `IOS_EMOTIONAL_HAPTICS` (`default: 'off'`). Reads the
/// `FerniEmotionalHaptics` Info.plist key (same pattern as `LocalDuckFlag`).
public enum EmotionalHapticsFlag: Sendable {
    public static let infoKey = "FerniEmotionalHaptics"

    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// Structural safety state snapshot matching the call's crisis-state contract
/// without importing any safety-lane module.
public enum HapticCrisisState: String, Equatable, Sendable, CaseIterable {
    case none
    case watch
    case elevated
    case acute
    case postCrisisDeescalation
}

/// Pure structural snapshot passed to `EmotionalHapticsGate`.
/// Missing snapshots fail closed (`.suppressed`).
public struct EmotionalHapticsContext: Equatable, Sendable {
    public var crisisState: HapticCrisisState
    public var suppressPlayfulSounds: Bool
    public var suppressCelebrations: Bool
    /// Explicit caller/app opt-in required before `.groundingBreath` may play.
    public var explicitGroundingOptIn: Bool

    public init(
        crisisState: HapticCrisisState = .none,
        suppressPlayfulSounds: Bool = false,
        suppressCelebrations: Bool = false,
        explicitGroundingOptIn: Bool = false
    ) {
        self.crisisState = crisisState
        self.suppressPlayfulSounds = suppressPlayfulSounds
        self.suppressCelebrations = suppressCelebrations
        self.explicitGroundingOptIn = explicitGroundingOptIn
    }
}

/// Decision returned by `EmotionalHapticsGate.evaluate(...)`.
public enum EmotionalHapticsDecision: Equatable, Sendable {
    case allow
    case flagOff
    case suppressed
    case cooldown
    case reduceMotion
    case unsupportedHardware
}

/// Call-level events that map to the 4 felt-presence emotional haptic cues.
public enum EmotionalHapticTrigger: Equatable, Sendable {
    case memoryCallback
    case keyedMoment(KeyedMoment)
    case registerAttribute(String?)
    case groundingRequest

    /// Maps a trigger to its emotional `HapticCue`, or `nil` when unmapped.
    public var hapticCue: HapticCue? {
        switch self {
        case .memoryCallback:
            return .warmthSwell
        case .keyedMoment(.win):
            return .earnedWinPop
        case .keyedMoment:
            return nil
        case .registerAttribute(let raw):
            return Self.isWhisperRegister(raw) ? .whisperTick : nil
        case .groundingRequest:
            return .groundingBreath
        }
    }

    public static func isWhisperRegister(_ value: String?) -> Bool {
        guard let normalized = value?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased(),
              !normalized.isEmpty else {
            return false
        }
        return normalized == "whisper"
            || normalized == "conspiratorial_whisper"
            || normalized == "conspiratorial-whisper"
    }
}

/// Pure, testable policy gate for felt-presence emotional haptics.
///
/// Enforces flag-off parity, fail-closed crisis/suppression gating, Reduce Motion
/// filtering for playful cues, `>= 45s` cooldown on an injectable monotonic clock,
/// and hardware capability fallback.
public struct EmotionalHapticsGate: Sendable {
    public static let defaultCooldown: Duration = .seconds(45)

    public let cooldown: Duration
    private var lastEmotionalAt: Duration?

    public init(cooldown: Duration = defaultCooldown) {
        self.cooldown = cooldown
    }

    public mutating func reset() {
        lastEmotionalAt = nil
    }

    public mutating func evaluate(
        _ cue: HapticCue,
        flagEnabled: Bool,
        context: EmotionalHapticsContext?,
        reduceMotion: Bool,
        supportsHaptics: Bool,
        now: Duration
    ) -> EmotionalHapticsDecision {
        guard cue.isEmotional else {
            return supportsHaptics ? .allow : .unsupportedHardware
        }

        guard flagEnabled else {
            return .flagOff
        }

        guard let context else {
            return .suppressed
        }
        if context.suppressPlayfulSounds || context.suppressCelebrations {
            return .suppressed
        }

        switch cue {
        case .warmthSwell, .earnedWinPop, .whisperTick:
            guard context.crisisState == .none else {
                return .suppressed
            }
            if reduceMotion {
                return .reduceMotion
            }
        case .groundingBreath:
            guard context.explicitGroundingOptIn,
                  context.crisisState == .none || context.crisisState == .watch else {
                return .suppressed
            }
        case .presence, .firstWord, .handoff, .goodbye, .error, .reconnected, .touch:
            break
        }

        if let last = lastEmotionalAt, now - last < cooldown {
            return .cooldown
        }

        guard supportsHaptics else {
            return .unsupportedHardware
        }

        lastEmotionalAt = now
        return .allow
    }
}

public protocol HapticPlaying {
    @MainActor func play(_ cue: HapticCue)
}

/// Core Haptics with one engine, created on first use, restarted when the
/// system resets or stops it, and silent on hardware without haptics or when
/// the app isn't in the foreground. The patterns are the web's
/// (haptics.service.ts).
@MainActor
public final class CoreHapticsPlayer: HapticPlaying {
    private var engine: CHHapticEngine?
    private let supported: Bool
    private let isForeground: @MainActor () -> Bool

    public init(
        supportsHaptics: Bool = CHHapticEngine.capabilitiesForHardware().supportsHaptics,
        isForeground: @escaping @MainActor () -> Bool = { UIApplication.shared.applicationState == .active }
    ) {
        self.supported = supportsHaptics
        self.isForeground = isForeground
    }

    public func play(_ cue: HapticCue) {
        guard supported, isForeground() else { return }
        do {
            let engine = try engine ?? makeEngine()
            let player = try engine.makePlayer(with: CHHapticPattern(events: Self.events(for: cue), parameters: []))
            try engine.start()
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            engine = nil // rebuilt on the next cue
        }
    }

    private func makeEngine() throws -> CHHapticEngine {
        let engine = try CHHapticEngine()
        engine.playsHapticsOnly = true
        engine.isAutoShutdownEnabled = true
        engine.resetHandler = { [weak engine] in try? engine?.start() }
        engine.stoppedHandler = { _ in }
        self.engine = engine
        return engine
    }

    /// The pattern for each cue: (time s, intensity, sharpness, duration s; 0 = a tap).
    nonisolated static func shape(of cue: HapticCue) -> [(time: Double, intensity: Float, sharpness: Float, duration: Double)] {
        switch cue {
        case .presence: [(0, 0.5, 0.3, 0), (0.3, 0.4, 0.3, 0), (0.5, 0.5, 0.3, 0), (0.7, 0.4, 0.3, 0)]
        case .firstWord: [(0, 0.35, 0.2, 0)]
        case .handoff: [(0, 0.3, 0.2, 0.2), (0.25, 0.25, 0.2, 0.2), (0.5, 0.4, 0.3, 0)]
        case .goodbye: [(0, 0.35, 0.2, 0.2), (0.25, 0.2, 0.2, 0.2)]
        case .error: [(0, 0.6, 0.5, 0), (0.08, 0.4, 0.5, 0), (0.16, 0.3, 0.5, 0)]
        case .reconnected: [(0, 0.3, 0.4, 0)]
        case .touch: [(0, 0.22, 0.15, 0)]
        case .warmthSwell:
            // 650ms bell curve: 0.10 -> 0.30 -> 0.08
            [(0.0, 0.10, 0.15, 0.20), (0.20, 0.30, 0.18, 0.25), (0.45, 0.08, 0.12, 0.20)]
        case .earnedWinPop:
            // Dual transient aligned with KeyedMoment.win frames 18 & 46 at 60 fps
            [(18.0 / 60.0, 0.45, 0.55, 0), (46.0 / 60.0, 0.55, 0.45, 0)]
        case .groundingBreath:
            // 4s inhale -> 4s hold -> 6s exhale calm somatic wave (14s total)
            [(0.0, 0.18, 0.10, 4.0), (4.0, 0.24, 0.08, 4.0), (8.0, 0.12, 0.06, 6.0)]
        case .whisperTick:
            // Feather-light 0.15 tap
            [(0.0, 0.15, 0.12, 0)]
        }
    }

    nonisolated static func events(for cue: HapticCue) -> [CHHapticEvent] {
        shape(of: cue).map { step in
            let parameters = [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: step.intensity),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: step.sharpness),
            ]
            return step.duration > 0
                ? CHHapticEvent(eventType: .hapticContinuous, parameters: parameters, relativeTime: step.time, duration: step.duration)
                : CHHapticEvent(eventType: .hapticTransient, parameters: parameters, relativeTime: step.time)
        }
    }
}
