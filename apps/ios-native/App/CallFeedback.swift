import AVFAudio
import CoreHaptics
import FerniDesign
import FerniKit
import FerniVoice
import SwiftUI
import UIKit

/// Plays what the avatar's state machine asks for: one haptic per moment,
/// VoiceOver announcements, and the call's few sounds when the sound
/// director allows them and Sounds is on. Once the call is marked crisis,
/// only what the person relies on plays (`AvatarEffect.playsDuringCrisis`).
@MainActor
final class CallFeedback {
    private let haptics: any HapticPlaying
    private let announce: @MainActor (String) -> Void
    /// Plays a bundled sound by name; nil plays the real file.
    private let sound: (@MainActor (String) -> Void)?
    private let now: @MainActor () -> Duration
    private let emotionalHapticsEnabled: Bool
    private let reduceMotion: @MainActor () -> Bool
    private let supportsHaptics: Bool
    private var emotionalGate = EmotionalHapticsGate()
    private var director = EarconDirector()
    private var players: [String: AVAudioPlayer] = [:]
    /// Who's speaking right now; set once the call exists.
    var isSomeoneSpeaking: () -> (agent: Bool, user: Bool) = { (false, false) }
    /// Structural safety/suppression state for felt-presence emotional haptics.
    /// Defaults to baseline `.none` on a normal call; nil fails closed.
    var emotionalContext: EmotionalHapticsContext? = EmotionalHapticsContext()

    static let soundsKey = "ferni.earcons"

    /// The defaults are the real outputs; tests pass recorders and a clock.
    init(
        haptics: any HapticPlaying = CoreHapticsPlayer(),
        announce: @escaping @MainActor (String) -> Void = { AccessibilityNotification.Announcement($0).post() },
        sound: (@MainActor (String) -> Void)? = nil,
        now: (@MainActor () -> Duration)? = nil,
        emotionalHapticsEnabled: Bool = EmotionalHapticsFlag.isOn(),
        reduceMotion: @escaping @MainActor () -> Bool = { UIAccessibility.isReduceMotionEnabled },
        supportsHaptics: Bool = CHHapticEngine.capabilitiesForHardware().supportsHaptics
    ) {
        self.haptics = haptics
        self.announce = announce
        self.sound = sound
        let started = ContinuousClock.now
        self.now = now ?? { ContinuousClock.now - started }
        self.emotionalHapticsEnabled = emotionalHapticsEnabled
        self.reduceMotion = reduceMotion
        self.supportsHaptics = supportsHaptics
    }

    func newCall() {
        director.newCall()
        emotionalGate.reset()
        emotionalContext = EmotionalHapticsContext()
        CrisisMarker.beginCall()
    }

    func play(_ effect: AvatarEffect) {
        // #2868 item 2: no decoration in a crisis, from the mark through the goodbye.
        guard effect.playsDuringCrisis || !CrisisMarker.latestCallHadCrisis else { return }
        switch effect {
        case .haptic(let cue):
            if cue.isEmotional {
                _ = playEmotionalCue(cue)
            } else {
                haptics.play(cue)
            }
        case .announce(let text):
            announce(text)
        case .earcon(let earcon):
            guard UserDefaults.standard.object(forKey: Self.soundsKey) as? Bool ?? true else { return }
            let speaking = isSomeoneSpeaking()
            guard director.allow(earcon, now: now(),
                                 agentSpeaking: speaking.agent, userSpeaking: speaking.user) else { return }
            if let sound { sound(earcon.fileName) } else { player(for: earcon.fileName)?.play() }
        }
    }

    /// Maps felt-presence call triggers to emotional haptic cues.
    nonisolated static func emotionalCue(for trigger: EmotionalHapticTrigger) -> HapticCue? {
        trigger.hapticCue
    }

    /// Evaluates and, when permitted, plays a felt-presence emotional haptic cue.
    /// Returns the gate decision so callers and tests can observe suppression,
    /// flag-off parity, cooldown, Reduce Motion, and hardware fallback.
    @discardableResult
    func playEmotional(
        _ trigger: EmotionalHapticTrigger,
        explicitGroundingOptIn: Bool = false
    ) -> EmotionalHapticsDecision {
        guard let cue = Self.emotionalCue(for: trigger) else {
            return .suppressed
        }
        return playEmotionalCue(cue, explicitGroundingOptIn: explicitGroundingOptIn)
    }

    /// Plays `.warmthSwell` when a memory/callback cue fires (gated behind `IOS_EMOTIONAL_HAPTICS`).
    @discardableResult
    func playMemoryCallback() -> EmotionalHapticsDecision {
        playEmotional(.memoryCallback)
    }

    /// Plays `.earnedWinPop` for `KeyedMoment.win` (gated behind `IOS_EMOTIONAL_HAPTICS`).
    @discardableResult
    func play(_ moment: KeyedMoment) -> EmotionalHapticsDecision {
        playEmotional(.keyedMoment(moment))
    }

    /// Plays `.whisperTick` when a whisper register attribute is active (gated behind `IOS_EMOTIONAL_HAPTICS`).
    @discardableResult
    func play(registerAttribute: String?) -> EmotionalHapticsDecision {
        playEmotional(.registerAttribute(registerAttribute))
    }

    /// Plays `.groundingBreath` only on explicit non-acute opt-in (gated behind `IOS_EMOTIONAL_HAPTICS`).
    @discardableResult
    func playGroundingBreath(explicitOptIn: Bool) -> EmotionalHapticsDecision {
        playEmotional(.groundingRequest, explicitGroundingOptIn: explicitOptIn)
    }

    @discardableResult
    private func playEmotionalCue(
        _ cue: HapticCue,
        explicitGroundingOptIn: Bool = false
    ) -> EmotionalHapticsDecision {
        let context = effectiveEmotionalContext(explicitGroundingOptIn: explicitGroundingOptIn)
        let decision = emotionalGate.evaluate(
            cue,
            flagEnabled: emotionalHapticsEnabled,
            context: context,
            reduceMotion: reduceMotion(),
            supportsHaptics: supportsHaptics,
            now: now()
        )
        if decision == .allow {
            haptics.play(cue)
        }
        return decision
    }

    private func effectiveEmotionalContext(explicitGroundingOptIn: Bool) -> EmotionalHapticsContext? {
        guard var context = emotionalContext else { return nil }
        if CrisisMarker.latestCallHadCrisis {
            context.crisisState = .acute
            context.suppressPlayfulSounds = true
            context.suppressCelebrations = true
        }
        if explicitGroundingOptIn {
            context.explicitGroundingOptIn = true
        }
        return context
    }

    /// The feedback for a cue from Ferni's body: the join's note and landing
    /// tap, and a touch's soft tap. The others stay silent.
    nonisolated static func effect(for cue: KeyedCue) -> AvatarEffect? {
        switch cue {
        case .arrivalChime: .earcon(.arrival)
        case .land: .haptic(.presence)
        case .touch: .haptic(.touch)
        default: nil
        }
    }

    /// A cue from Ferni's body (the rig already limits a touch's tap to one every 2 s).
    func play(_ cue: KeyedCue) {
        if let effect = Self.effect(for: cue) { play(effect) } // earcons still pass the sound director's gates
        #if DEBUG
        if cue == .touch { UITestScenario.Counters.shared.touches += 1 }
        #endif
    }

    /// One prepared player per sound, on the call's own audio session.
    private func player(for name: String) -> AVAudioPlayer? {
        if let player = players[name] { return player }
        guard let url = Bundle.main.url(forResource: name, withExtension: "mp3"),
              let player = try? AVAudioPlayer(contentsOf: url) else { return nil }
        player.volume = 0.6
        player.prepareToPlay()
        players[name] = player
        return player
    }
}
