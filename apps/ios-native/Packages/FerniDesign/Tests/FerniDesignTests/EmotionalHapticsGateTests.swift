import CoreHaptics
import XCTest
@testable import FerniDesign

/// Policy, pattern, and adversarial safety tests for felt-presence emotional haptics
/// (`IOS_EMOTIONAL_HAPTICS`, default off).
final class EmotionalHapticsGateTests: XCTestCase {

    // MARK: - Pattern Integrity

    func testEveryEmotionalCueBuildsAValidPattern() throws {
        for cue in HapticCue.emotionalCases {
            let events = CoreHapticsPlayer.events(for: cue)
            XCTAssertFalse(events.isEmpty, "\(cue)")
            XCTAssertNoThrow(try CHHapticPattern(events: events, parameters: []), "\(cue)")
        }
    }

    func testWarmthSwellIs650msBellCurve() {
        let shape = CoreHapticsPlayer.shape(of: .warmthSwell)
        XCTAssertEqual(shape.map(\.intensity), [0.10, 0.30, 0.08])
        let total = shape.map { $0.time + $0.duration }.max() ?? 0
        XCTAssertEqual(total, 0.65, accuracy: 1e-6)
        XCTAssertTrue(shape.allSatisfy { $0.duration > 0 })
    }

    func testEarnedWinPopIsDualTransientAtFrames18And46() {
        let shape = CoreHapticsPlayer.shape(of: .earnedWinPop)
        XCTAssertEqual(shape.count, 2)
        XCTAssertEqual(shape[0].time, 18.0 / 60.0, accuracy: 1e-6)
        XCTAssertEqual(shape[1].time, 46.0 / 60.0, accuracy: 1e-6)
        XCTAssertEqual(shape.map(\.duration), [0, 0])
    }

    func testGroundingBreathIs4s4s6sSomaticWave() {
        let shape = CoreHapticsPlayer.shape(of: .groundingBreath)
        XCTAssertEqual(shape.map(\.time), [0.0, 4.0, 8.0])
        XCTAssertEqual(shape.map(\.duration), [4.0, 4.0, 6.0])
        let total = shape.map { $0.time + $0.duration }.max() ?? 0
        XCTAssertEqual(total, 14.0, accuracy: 1e-6)
    }

    func testWhisperTickIsFeatherLightTap() {
        let shape = CoreHapticsPlayer.shape(of: .whisperTick)
        XCTAssertEqual(shape.count, 1)
        XCTAssertEqual(shape[0].intensity, 0.15)
        XCTAssertEqual(shape[0].duration, 0)
    }

    func testTriggerMappingsMatchContract() {
        XCTAssertEqual(EmotionalHapticTrigger.memoryCallback.hapticCue, .warmthSwell)
        XCTAssertEqual(EmotionalHapticTrigger.keyedMoment(.win).hapticCue, .earnedWinPop)
        XCTAssertNil(EmotionalHapticTrigger.keyedMoment(.join).hapticCue)
        XCTAssertNil(EmotionalHapticTrigger.keyedMoment(.goodbye).hapticCue)
        XCTAssertEqual(EmotionalHapticTrigger.registerAttribute("whisper").hapticCue, .whisperTick)
        XCTAssertEqual(EmotionalHapticTrigger.registerAttribute("conspiratorial_whisper").hapticCue, .whisperTick)
        XCTAssertNil(EmotionalHapticTrigger.registerAttribute("warm").hapticCue)
        XCTAssertNil(EmotionalHapticTrigger.registerAttribute(nil).hapticCue)
        XCTAssertEqual(EmotionalHapticTrigger.groundingRequest.hapticCue, .groundingBreath)
    }

    // MARK: - Flag-Off Parity

    func testFlagDefaultsOffAndReadsInfoPlist() {
        XCTAssertFalse(EmotionalHapticsFlag.isOn(nil))
        XCTAssertFalse(EmotionalHapticsFlag.isOn([:]))
        XCTAssertFalse(EmotionalHapticsFlag.isOn([EmotionalHapticsFlag.infoKey: "NO"]))
        XCTAssertFalse(EmotionalHapticsFlag.isOn([EmotionalHapticsFlag.infoKey: "$(IOS_EMOTIONAL_HAPTICS)"]))
        XCTAssertTrue(EmotionalHapticsFlag.isOn([EmotionalHapticsFlag.infoKey: "YES"]))
        XCTAssertTrue(EmotionalHapticsFlag.isOn([EmotionalHapticsFlag.infoKey: true]))
    }

    func testFlagOffParityAllowsOnlyExistingSevenUtilityCues() {
        var gate = EmotionalHapticsGate()
        let baseline = EmotionalHapticsContext(
            crisisState: .none,
            suppressPlayfulSounds: false,
            suppressCelebrations: false,
            explicitGroundingOptIn: true
        )

        XCTAssertEqual(
            HapticCue.utilityCases,
            [.presence, .firstWord, .handoff, .goodbye, .error, .reconnected, .touch]
        )

        for cue in HapticCue.utilityCases {
            XCTAssertEqual(
                gate.evaluate(
                    cue,
                    flagEnabled: false,
                    context: baseline,
                    reduceMotion: false,
                    supportsHaptics: true,
                    now: .seconds(0)
                ),
                .allow,
                "Utility cue \(cue) must still fire when flag is off"
            )
        }

        for cue in HapticCue.emotionalCases {
            XCTAssertEqual(
                gate.evaluate(
                    cue,
                    flagEnabled: false,
                    context: baseline,
                    reduceMotion: false,
                    supportsHaptics: true,
                    now: .seconds(100)
                ),
                .flagOff,
                "Emotional cue \(cue) must not fire when flag is off"
            )
        }
    }

    // MARK: - Adversarial 1: Crisis & Suppression Gate

    func testAdversarialCrisisAndSuppressionGateFailsClosed() {
        var gate = EmotionalHapticsGate()
        let playfulCues: [HapticCue] = [.warmthSwell, .earnedWinPop, .whisperTick]

        // Missing snapshot fails closed for every emotional cue.
        for cue in HapticCue.emotionalCases {
            XCTAssertEqual(
                gate.evaluate(
                    cue,
                    flagEnabled: true,
                    context: nil,
                    reduceMotion: false,
                    supportsHaptics: true,
                    now: .seconds(0)
                ),
                .suppressed,
                "\(cue) must fail closed on nil context"
            )
        }

        // suppressPlayfulSounds blocks all emotional cues (including grounding).
        let playfulSuppressed = EmotionalHapticsContext(
            crisisState: .none,
            suppressPlayfulSounds: true,
            suppressCelebrations: false,
            explicitGroundingOptIn: true
        )
        for cue in HapticCue.emotionalCases {
            XCTAssertEqual(
                gate.evaluate(
                    cue,
                    flagEnabled: true,
                    context: playfulSuppressed,
                    reduceMotion: false,
                    supportsHaptics: true,
                    now: .seconds(60)
                ),
                .suppressed,
                "\(cue) must be suppressed when suppressPlayfulSounds is true"
            )
        }

        // suppressCelebrations blocks all emotional cues (including grounding).
        let celebrationsSuppressed = EmotionalHapticsContext(
            crisisState: .none,
            suppressPlayfulSounds: false,
            suppressCelebrations: true,
            explicitGroundingOptIn: true
        )
        for cue in HapticCue.emotionalCases {
            XCTAssertEqual(
                gate.evaluate(
                    cue,
                    flagEnabled: true,
                    context: celebrationsSuppressed,
                    reduceMotion: false,
                    supportsHaptics: true,
                    now: .seconds(120)
                ),
                .suppressed,
                "\(cue) must be suppressed when suppressCelebrations is true"
            )
        }

        // Non-baseline crisis states block playful cues; elevated/acute/postCrisisDeescalation block grounding too.
        let nonBaselineStates: [HapticCrisisState] = [.watch, .elevated, .acute, .postCrisisDeescalation]
        for state in nonBaselineStates {
            let ctx = EmotionalHapticsContext(
                crisisState: state,
                suppressPlayfulSounds: false,
                suppressCelebrations: false,
                explicitGroundingOptIn: true
            )
            for cue in playfulCues {
                XCTAssertEqual(
                    gate.evaluate(
                        cue,
                        flagEnabled: true,
                        context: ctx,
                        reduceMotion: false,
                        supportsHaptics: true,
                        now: .seconds(200)
                    ),
                    .suppressed,
                    "\(cue) must be suppressed in \(state)"
                )
            }
        }

        // Grounding requires explicit opt-in and is hard-blocked in elevated / acute / postCrisisDeescalation.
        for blockedState in [HapticCrisisState.elevated, .acute, .postCrisisDeescalation] {
            let ctx = EmotionalHapticsContext(
                crisisState: blockedState,
                suppressPlayfulSounds: false,
                suppressCelebrations: false,
                explicitGroundingOptIn: true
            )
            XCTAssertEqual(
                gate.evaluate(
                    .groundingBreath,
                    flagEnabled: true,
                    context: ctx,
                    reduceMotion: false,
                    supportsHaptics: true,
                    now: .seconds(300)
                ),
                .suppressed,
                "groundingBreath must be hard-blocked in \(blockedState)"
            )
        }

        // Grounding without explicit opt-in is suppressed even in .none.
        XCTAssertEqual(
            gate.evaluate(
                .groundingBreath,
                flagEnabled: true,
                context: EmotionalHapticsContext(crisisState: .none, explicitGroundingOptIn: false),
                reduceMotion: false,
                supportsHaptics: true,
                now: .seconds(360)
            ),
            .suppressed
        )

        // Grounding with explicit opt-in is allowed during .none and .watch when unsuppressed.
        XCTAssertEqual(
            gate.evaluate(
                .groundingBreath,
                flagEnabled: true,
                context: EmotionalHapticsContext(crisisState: .watch, explicitGroundingOptIn: true),
                reduceMotion: false,
                supportsHaptics: true,
                now: .seconds(420)
            ),
            .allow
        )
    }

    // MARK: - Adversarial 2: Cooldown & Reduce Motion

    func testAdversarialCooldownAndReduceMotion() {
        var gate = EmotionalHapticsGate()
        let clear = EmotionalHapticsContext(crisisState: .none, explicitGroundingOptIn: true)

        XCTAssertEqual(
            gate.evaluate(.warmthSwell, flagEnabled: true, context: clear, reduceMotion: false, supportsHaptics: true, now: .seconds(0)),
            .allow
        )

        // 10s later (< 45s) -> blocked by cooldown.
        XCTAssertEqual(
            gate.evaluate(.whisperTick, flagEnabled: true, context: clear, reduceMotion: false, supportsHaptics: true, now: .seconds(10)),
            .cooldown
        )

        // 44s later (< 45s) -> still blocked by cooldown.
        XCTAssertEqual(
            gate.evaluate(.earnedWinPop, flagEnabled: true, context: clear, reduceMotion: false, supportsHaptics: true, now: .seconds(44)),
            .cooldown
        )

        // At >= 45s -> allowed.
        XCTAssertEqual(
            gate.evaluate(.whisperTick, flagEnabled: true, context: clear, reduceMotion: false, supportsHaptics: true, now: .seconds(45)),
            .allow
        )

        // Reduce Motion skips playful emotional cues cleanly without crashing or consuming cooldown.
        for cue in [HapticCue.warmthSwell, .earnedWinPop, .whisperTick] {
            XCTAssertEqual(
                gate.evaluate(cue, flagEnabled: true, context: clear, reduceMotion: true, supportsHaptics: true, now: .seconds(100)),
                .reduceMotion,
                "\(cue) must be skipped when reduceMotion is true"
            )
        }

        // Calm somatic grounding on explicit opt-in remains available under Reduce Motion.
        XCTAssertEqual(
            gate.evaluate(.groundingBreath, flagEnabled: true, context: clear, reduceMotion: true, supportsHaptics: true, now: .seconds(100)),
            .allow
        )
    }

    // MARK: - Adversarial 3: Engine Unavailable Fallback

    @MainActor
    func testAdversarialEngineUnavailableFallbackHasZeroCrashAndZeroError() {
        var gate = EmotionalHapticsGate()
        let clear = EmotionalHapticsContext(crisisState: .none, explicitGroundingOptIn: true)

        for cue in HapticCue.allSupportedCases {
            XCTAssertEqual(
                gate.evaluate(
                    cue,
                    flagEnabled: true,
                    context: clear,
                    reduceMotion: false,
                    supportsHaptics: false,
                    now: .seconds(0)
                ),
                .unsupportedHardware,
                "\(cue) should cleanly report unsupportedHardware when supportsHaptics is false"
            )
        }

        // Exercising CoreHapticsPlayer directly with unsupported hardware and inactive state must never crash.
        let unsupportedPlayer = CoreHapticsPlayer(supportsHaptics: false, isForeground: { true })
        let backgroundPlayer = CoreHapticsPlayer(supportsHaptics: true, isForeground: { false })
        for cue in HapticCue.allSupportedCases {
            unsupportedPlayer.play(cue)
            backgroundPlayer.play(cue)
        }
    }
}
