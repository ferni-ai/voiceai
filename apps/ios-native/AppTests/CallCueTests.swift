import FerniDesign
import FerniKit
import FerniVoice
import XCTest
@testable import Ferni

/// What each cue from Ferni's body becomes. Earcons still go through the
/// sound director's gates (never over speech, a few per call).
final class CallCueTests: XCTestCase {
    func testTheJoinsCuesAreTheArrivalNoteAndTap() {
        XCTAssertEqual(CallFeedback.effect(for: .arrivalChime), .earcon(.arrival))
        XCTAssertEqual(CallFeedback.effect(for: .land), .haptic(.presence))
        XCTAssertEqual(CallFeedback.effect(for: .touch), .haptic(.touch))
    }

    func testTheRestStaySilent() {
        for cue in [KeyedCue.pop, .sparkle, .hop, .whoosh, .giggle, .heart] {
            XCTAssertNil(CallFeedback.effect(for: cue), "\(cue)")
        }
    }

    @MainActor
    func testEmotionalHapticsFlagOffParityAndCrisisFailClosed() {
        final class RecordingHaptics: HapticPlaying {
            var played: [HapticCue] = []
            func play(_ cue: HapticCue) { played.append(cue) }
        }

        var now = Duration.zero
        let offRecorder = RecordingHaptics()
        let offFeedback = CallFeedback(
            haptics: offRecorder,
            announce: { _ in },
            sound: { _ in },
            now: { now },
            emotionalHapticsEnabled: false,
            reduceMotion: { false },
            supportsHaptics: true
        )
        offFeedback.newCall()

        XCTAssertEqual(offFeedback.playMemoryCallback(), .flagOff)
        XCTAssertEqual(offFeedback.play(KeyedMoment.win), .flagOff)
        XCTAssertEqual(offFeedback.play(registerAttribute: "whisper"), .flagOff)
        XCTAssertEqual(offFeedback.playGroundingBreath(explicitOptIn: true), .flagOff)
        XCTAssertEqual(offRecorder.played, [])

        let onRecorder = RecordingHaptics()
        let onFeedback = CallFeedback(
            haptics: onRecorder,
            announce: { _ in },
            sound: { _ in },
            now: { now },
            emotionalHapticsEnabled: true,
            reduceMotion: { false },
            supportsHaptics: true
        )
        onFeedback.newCall()

        XCTAssertEqual(onFeedback.playMemoryCallback(), .allow)
        XCTAssertEqual(onRecorder.played, [.warmthSwell])

        now += .seconds(10)
        XCTAssertEqual(onFeedback.play(registerAttribute: "whisper"), .cooldown)

        now += .seconds(35)
        XCTAssertEqual(onFeedback.play(KeyedMoment.win), .allow)
        XCTAssertEqual(onRecorder.played, [.warmthSwell, .earnedWinPop])

        now += .seconds(45)
        onFeedback.emotionalContext = EmotionalHapticsContext(
            crisisState: .acute,
            suppressPlayfulSounds: false,
            suppressCelebrations: false,
            explicitGroundingOptIn: true
        )
        XCTAssertEqual(onFeedback.playMemoryCallback(), .suppressed)
        XCTAssertEqual(onFeedback.playGroundingBreath(explicitOptIn: true), .suppressed)
        XCTAssertEqual(onRecorder.played, [.warmthSwell, .earnedWinPop])
    }

    @MainActor
    func testEmotionalHapticsNeverPlayDuringCrisis() {
        let expectedEmotional: [HapticCue] = [.warmthSwell, .earnedWinPop, .groundingBreath, .whisperTick]
        XCTAssertEqual(HapticCue.emotionalCases.count, expectedEmotional.count)
        XCTAssertEqual(Set(HapticCue.emotionalCases), Set(expectedEmotional))

        for cue in HapticCue.emotionalCases {
            XCTAssertFalse(
                AvatarEffect.haptic(cue).playsDuringCrisis,
                "\(cue) must stay silent during crisis"
            )
        }

        // Also verify CallFeedback.play(.haptic(cue)) stays silent once CrisisMarker is active.
        final class RecordingHaptics: HapticPlaying {
            var played: [HapticCue] = []
            func play(_ cue: HapticCue) { played.append(cue) }
        }

        CrisisMarker.reset()
        defer { CrisisMarker.reset() }

        let recorder = RecordingHaptics()
        var now = Duration.zero
        let feedback = CallFeedback(
            haptics: recorder,
            announce: { _ in },
            sound: { _ in },
            now: { now },
            emotionalHapticsEnabled: true,
            reduceMotion: { false },
            supportsHaptics: true
        )
        feedback.newCall()
        CrisisMarker.mark()

        for cue in HapticCue.emotionalCases {
            now += .seconds(60)
            feedback.play(.haptic(cue))
        }
        XCTAssertEqual(recorder.played, [], "No emotional haptic may fire through AvatarEffect after CrisisMarker.mark()")
    }

    @MainActor
    func testAppModelWiresCallEmotionalSignalsToCallFeedbackAndBundleFlagDefaultsOff() {
        XCTAssertFalse(EmotionalHapticsFlag.isOn(), "IOS_EMOTIONAL_HAPTICS must default to NO in Info.plist")

        final class RecordingHaptics: HapticPlaying {
            var played: [HapticCue] = []
            func play(_ cue: HapticCue) { played.append(cue) }
        }

        CrisisMarker.reset()
        defer { CrisisMarker.reset() }

        let recorder = RecordingHaptics()
        var now = Duration.zero
        let feedback = CallFeedback(
            haptics: recorder,
            announce: { _ in },
            sound: { _ in },
            now: { now },
            emotionalHapticsEnabled: true,
            reduceMotion: { false },
            supportsHaptics: true
        )
        feedback.newCall()
        let model = AppModel(config: UITestScenario.config, firebaseReady: false, scenario: "home", feedback: feedback)

        model.call.onEmotionalSignal?(EmotionalSignal(trigger: .memoryCallback))
        XCTAssertEqual(recorder.played, [.warmthSwell])

        now += .seconds(50)
        model.call.onEmotionalSignal?(EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: true))
        XCTAssertEqual(recorder.played, [.warmthSwell, .groundingBreath])

        now += .seconds(50)
        CrisisMarker.mark()
        model.call.onEmotionalSignal?(EmotionalSignal(trigger: .keyedMoment(.win)))
        XCTAssertEqual(recorder.played, [.warmthSwell, .groundingBreath], "Crisis marker must suppress emotional haptics")
    }
}
