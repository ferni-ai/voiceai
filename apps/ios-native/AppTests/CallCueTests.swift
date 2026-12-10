import FerniDesign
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
}
