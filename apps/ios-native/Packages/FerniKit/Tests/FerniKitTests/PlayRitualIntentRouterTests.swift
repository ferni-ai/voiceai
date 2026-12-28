import Foundation
import XCTest
@testable import FerniKit

/// Unit tests for Siri & Shortcuts Play/Ritual intent routing and fail-closed gates (#5383).
final class PlayRitualIntentRouterTests: XCTestCase {
    func testIntentGateFailsClosedOnFlagOffAndCrisis() {
        XCTAssertEqual(PlayRitualIntentRouter.gate(playDelightEnabled: false, isCrisis: false), .flagOff)
        XCTAssertEqual(PlayRitualIntentRouter.gate(playDelightEnabled: false, isCrisis: true), .flagOff)
        XCTAssertEqual(PlayRitualIntentRouter.gate(playDelightEnabled: true, isCrisis: true), .crisisSuppressed)
        XCTAssertEqual(PlayRitualIntentRouter.gate(playDelightEnabled: true, isCrisis: false), .allow)
    }

    func testCanonicalRitualAndGameResolutionMatchesCatalog() {
        for expectedID in ["ferni-sky-check", "nayan-morning-stillness", "maya-habit-heartbeat", "jordan-todays-chapter"] {
            XCTAssertNotNil(PlayRitualIntentRouter.resolveRitual(id: expectedID), "Expected ritual \(expectedID)")
        }
        XCTAssertNil(PlayRitualIntentRouter.resolveRitual(id: "unknown-ritual"))

        for expectedID in ["20-questions", "would-you-rather", "word-association", "one-word-song", "story-builder", "tiny-win-tracker"] {
            XCTAssertNotNil(PlayRitualIntentRouter.resolveGame(id: expectedID), "Expected game \(expectedID)")
        }
        XCTAssertNil(PlayRitualIntentRouter.resolveGame(id: "unknown-game"))
    }

    func testDialogsStayWarmAndFreeOfAICopy() {
        let dialogs = [
            PlayRitualIntentRouter.unavailableDialog(for: .flagOff),
            PlayRitualIntentRouter.unavailableDialog(for: .crisisSuppressed),
            PlayRitualIntentRouter.ritualCompletedDialog(title: "Sky Check", streak: 1),
            PlayRitualIntentRouter.ritualCompletedDialog(title: "Sky Check", streak: 5),
            PlayRitualIntentRouter.gameReadyDialog(name: "20 Questions", alreadyLive: true),
            PlayRitualIntentRouter.gameReadyDialog(name: "20 Questions", alreadyLive: false),
        ]
        for line in dialogs {
            XCTAssertFalse(line.isEmpty)
            XCTAssertFalse(line.contains("AI"), "Standing decision D2: user-facing copy must not say AI: \(line)")
        }
        XCTAssertTrue(PlayRitualIntentRouter.ritualCompletedDialog(title: "Sky Check", streak: 5).contains("5 days"))
    }
}
