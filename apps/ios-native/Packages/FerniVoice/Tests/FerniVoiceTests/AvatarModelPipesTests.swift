import FerniDesign
import FerniVoice
import XCTest

@MainActor
final class AvatarModelPipesTests: XCTestCase {
    func testPipesStayInertWhenFlagOffByDefault() {
        let model = AvatarModel()
        XCTAssertFalse(model.aliveGuestReactionsEnabled)
        model.consumeSideEvent(["type": "music_bpm", "bpm": 122])
        model.consumeSideEvent(["type": "guest_micro_react", "reaction": "mini_cheer"])
        model.consumeSideEvent(["type": "ambient_weather", "is_raining": true])
        model.consumeAttributes(["music_bpm": "120", "guest_micro_react": "perk", "ferni.is_raining": "true"])

        XCTAssertNil(model.musicBpm)
        XCTAssertNil(model.guestReaction)
        XCTAssertEqual(model.guestReactionSequence, 0)
        XCTAssertFalse(model.isRaining)
    }

    func testPipesIngestMusicGuestAndRainWhenEnabledAndClearOnCrisisOrEnd() {
        let model = AvatarModel()
        model.aliveGuestReactionsEnabled = true

        model.consumeSideEvent(["type": "music_bpm", "bpm": 116])
        model.consumeSideEvent(["type": "guest_micro_react", "reaction": "deadpan_blink"])
        model.consumeSideEvent(["type": "ambient_weather", "condition": "rain"])

        XCTAssertEqual(model.musicBpm, 116)
        XCTAssertEqual(model.guestReaction, .deadpanBlink)
        XCTAssertEqual(model.guestReactionSequence, 1)
        XCTAssertTrue(model.isRaining)

        model.consumeAttributes(["music_bpm": "92", "guest_micro_react": "mini_cheer", "is_raining": "false"])
        XCTAssertEqual(model.musicBpm, 92)
        XCTAssertEqual(model.guestReaction, .miniCheer)
        XCTAssertEqual(model.guestReactionSequence, 2)
        XCTAssertFalse(model.isRaining)

        model.consumeAttributes(["ferni.is_raining": "true"])
        XCTAssertTrue(model.isRaining)

        // Crisis hard-clears every playful pipe immediately.
        model.crisisState = .acute
        XCTAssertNil(model.musicBpm)
        XCTAssertNil(model.guestReaction)
        XCTAssertFalse(model.isRaining)

        // Call end resets ambient rain cleanly too.
        model.crisisState = .none
        model.consumeSideEvent(["type": "ambient_weather", "is_raining": true])
        XCTAssertTrue(model.isRaining)
        model.send(.ended)
        XCTAssertFalse(model.isRaining)
    }
}
