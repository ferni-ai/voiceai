import FerniDesign
import XCTest
@testable import FerniVoice

/// The avatar state machine against a hand-driven clock (ios-motion-spec §7.1).
final class AvatarDirectorTests: XCTestCase {
    private func ms(_ value: Int) -> Duration { .milliseconds(value) }

    /// A call that has connected and heard its first turn (listening) at t = 0.
    private func live() -> AvatarDirector {
        var d = AvatarDirector()
        _ = d.send(.connectTapped(personaID: "ferni"), now: .zero)
        _ = d.send(.agentJoined, now: .zero)
        _ = d.send(.agentState(.listening), now: .zero)
        return d
    }

    func testArrivingUntilFerniJoinsThenTheFirstTurnShowsAtOnce() {
        var d = AvatarDirector()
        _ = d.send(.connectTapped(personaID: "ferni"), now: .zero)
        XCTAssertEqual(d.pose, .arriving)
        XCTAssertEqual(d.send(.agentJoined, now: ms(500)), [], "the body's keyed join plays the chime and haptic (gap 4)")
        _ = d.send(.agentState(.speaking), now: ms(500))
        XCTAssertEqual(d.pose, .speaking, "the first turn of a call doesn't wait")
    }

    /// Under Reduce Motion there's no keyed join, so the director still gives
    /// the arrival its note and its tap.
    func testUnderReduceMotionTheJoinIsStillHeardAndFelt() {
        var d = AvatarDirector()
        d.reduceMotion = true
        _ = d.send(.connectTapped(personaID: "ferni"), now: .zero)
        XCTAssertEqual(d.send(.agentJoined, now: ms(500)), [.haptic(.presence), .earcon(.arrival)])
        XCTAssertEqual(d.send(.agentJoined, now: ms(900)), [], "once per call")
    }

    func testAQuickFlickerNeverShows() {
        var d = live()
        _ = d.send(.agentState(.speaking), now: ms(1000))
        _ = d.send(.agentState(.listening), now: ms(1100))
        _ = d.tick(now: ms(1300))
        XCTAssertEqual(d.pose, .listening)
        XCTAssertNil(d.nextDeadline)
    }

    func testATurnShowsAfterHoldingFor150ms() {
        var d = live()
        _ = d.send(.agentState(.thinking), now: ms(1000))
        XCTAssertEqual(d.pose, .listening)
        XCTAssertEqual(d.nextDeadline, ms(1150))
        _ = d.tick(now: ms(1150))
        XCTAssertEqual(d.pose, .thinking)
        XCTAssertEqual(d.expression, .thinking)
    }

    func testReduceMotionSettlesLonger() {
        var d = live()
        d.reduceMotion = true
        _ = d.send(.agentState(.speaking), now: ms(1000))
        _ = d.tick(now: ms(1200))
        XCTAssertEqual(d.pose, .listening)
        _ = d.tick(now: ms(1400))
        XCTAssertEqual(d.pose, .speaking)
    }

    /// Regression for B6: an emotional face expires, and the turn face comes back.
    func testExpressionsHoldThenTheTurnFaceReturns() {
        var d = live()
        _ = d.send(.expression(.warm, hold: nil), now: ms(1000))
        XCTAssertEqual(d.expression, .warm)
        _ = d.send(.agentState(.thinking), now: ms(1000))
        _ = d.tick(now: ms(3499))
        XCTAssertEqual(d.expression, .warm)
        _ = d.tick(now: ms(3500))
        XCTAssertEqual(d.expression, .thinking)

        _ = d.send(.expression(.curious, hold: ms(800)), now: ms(4000))
        _ = d.tick(now: ms(4800))
        XCTAssertEqual(d.expression, .thinking)
    }

    func testFirstWordsHapticOncePerCallAndAgainAfterAHandoff() {
        var d = live()
        XCTAssertEqual(d.send(.agentState(.speaking), now: ms(100)), [])
        XCTAssertEqual(d.tick(now: ms(250)), [.haptic(.firstWord)])
        _ = d.send(.agentState(.listening), now: ms(300))
        _ = d.tick(now: ms(450))
        _ = d.send(.agentState(.speaking), now: ms(500))
        XCTAssertEqual(d.tick(now: ms(650)), [], "only the first words of a call")

        _ = d.send(.handoffStarted(to: "maya"), now: ms(700))
        XCTAssertEqual(d.pose, .handoffArriving(to: "maya"))
        XCTAssertEqual(d.send(.handoffCompleted(to: "maya", name: "Maya"), now: ms(900)),
                       [.haptic(.handoff), .earcon(.handoff(to: "maya")), .announce("Maya joined.")])
        XCTAssertEqual(d.personaID, "maya")
        _ = d.send(.agentState(.listening), now: ms(1000))
        _ = d.tick(now: ms(1150))
        _ = d.send(.agentState(.speaking), now: ms(1200))
        XCTAssertEqual(d.tick(now: ms(1350)), [.haptic(.firstWord)])
    }

    func testPriorityErrorOverReconnectingOverTurns() {
        var d = live()
        _ = d.send(.agentState(.speaking), now: ms(100))
        _ = d.tick(now: ms(250))
        _ = d.send(.reconnecting, now: ms(300))
        XCTAssertEqual(d.pose, .speaking, "a blip under a second doesn't show")
        _ = d.tick(now: ms(1300))
        XCTAssertEqual(d.pose, .reconnecting)
        XCTAssertEqual(d.expression, .sleepy)
        XCTAssertEqual(d.send(.failed, now: ms(1400)), [.haptic(.error)])
        XCTAssertEqual(d.pose, .error)
        XCTAssertEqual(d.expression, .concerned)
    }

    func testAShortBlipRecoversWithoutAHaptic() {
        var d = live()
        _ = d.send(.reconnecting, now: ms(100))
        XCTAssertEqual(d.send(.reconnected, now: ms(600)), [])
        _ = d.send(.reconnecting, now: ms(1000))
        _ = d.tick(now: ms(2000))
        XCTAssertEqual(d.send(.reconnected, now: ms(2500)), [.haptic(.reconnected)])
        XCTAssertEqual(d.pose, .listening)
    }

    func testHangingUpSaysGoodbyeThenRests() {
        var d = live()
        XCTAssertEqual(d.send(.ended, now: ms(5000)), [.haptic(.goodbye), .earcon(.goodbye)])
        XCTAssertEqual(d.pose, .departing)
        _ = d.tick(now: ms(6500))
        XCTAssertEqual(d.pose, .idle)
        XCTAssertEqual(d.expression, .neutral)
    }

    func testCancellingBeforeFerniArrivesHasNoGoodbye() {
        var d = AvatarDirector()
        _ = d.send(.connectTapped(personaID: "ferni"), now: .zero)
        XCTAssertEqual(d.send(.ended, now: ms(800)), [])
    }

    func testNoEventEverPlaysTwoHaptics() {
        var d = AvatarDirector()
        let events: [CallEvent] = [.connectTapped(personaID: "ferni"), .agentJoined, .agentState(.speaking), .agentJoined,
                                   .reconnecting, .reconnected, .failed, .ended]
        for (i, event) in events.enumerated() {
            let haptics = d.send(event, now: ms(i * 2000)).filter { if case .haptic = $0 { true } else { false } }
            XCTAssertLessThanOrEqual(haptics.count, 1, "\(event)")
        }
    }

    // MARK: ALIVE_GUEST_REACTIONS & BPM Gate Tests

    func testGuestReactionsAndMusicBpmStrictFlagOffParity() {
        var baseline = live()
        var d = live()
        XCTAssertFalse(d.aliveGuestReactionsEnabled, "ALIVE_GUEST_REACTIONS defaults off")

        XCTAssertEqual(d.send(.musicBpm(124), now: ms(100)), [])
        XCTAssertEqual(d.send(.guestMicroReact(.perk), now: ms(150)), [])
        XCTAssertEqual(d.consumeSideEvent(["type": "guest_micro_react", "reaction": "mini_cheer"], now: ms(200)), [])
        XCTAssertEqual(d.consumeSideEvent(["type": "music_bpm", "bpm": 124], now: ms(250)), [])
        XCTAssertEqual(d.consumeAttributes(["music_bpm": "124", "guest_micro_react": "deadpan_blink"], now: ms(300)), [])
        _ = baseline.tick(now: ms(300))

        XCTAssertNil(d.musicBpm)
        XCTAssertNil(d.guestReaction)
        XCTAssertEqual(d.guestReactionSequence, 0)
        XCTAssertEqual(d, baseline, "flag-off director state must match baseline")
    }

    func testConsumesSideEventsAndAttributesWhenEnabledAndUngated() {
        var d = live()
        d.aliveGuestReactionsEnabled = true

        XCTAssertEqual(d.consumeSideEvent(["type": "music_bpm", "bpm": 124], now: ms(100)), [])
        XCTAssertEqual(d.musicBpm, 124)

        XCTAssertEqual(d.consumeSideEvent(["type": "guest_micro_react", "reaction": "deadpan_blink"], now: ms(200)), [])
        XCTAssertEqual(d.guestReaction, .deadpanBlink)
        XCTAssertEqual(d.guestReactionSequence, 1)

        XCTAssertEqual(d.consumeAttributes(["music_bpm": "96", "guest_micro_react": "mini_cheer"], now: ms(300)), [])
        XCTAssertEqual(d.musicBpm, 96)
        XCTAssertEqual(d.guestReaction, .miniCheer)
        XCTAssertEqual(d.guestReactionSequence, 2)

        _ = d.send(.ended, now: ms(1000))
        XCTAssertNil(d.musicBpm)
        XCTAssertNil(d.guestReaction)
    }

    func testSpeechSuppressionReduceMotionAndCrisisFreezeSwayAndDropGuestReactions() {
        // Adversarial 1 (Speech & Crisis Freeze)
        func enabledWithBpm() -> AvatarDirector {
            var d = live()
            d.aliveGuestReactionsEnabled = true
            _ = d.send(.musicBpm(124), now: ms(100))
            _ = d.send(.guestMicroReact(.perk), now: ms(120))
            XCTAssertEqual(d.musicBpm, 124)
            XCTAssertEqual(d.guestReaction, .perk)
            return d
        }

        // User speaking
        var speaking = enabledWithBpm()
        speaking.isUserSpeaking = true
        XCTAssertNil(speaking.musicBpm, "sway target must snap to nil when user speaks")
        XCTAssertNil(speaking.guestReaction)
        let seqBefore = speaking.guestReactionSequence
        _ = speaking.send(.guestMicroReact(.miniCheer), now: ms(200))
        XCTAssertEqual(speaking.guestReactionSequence, seqBefore, "corner-guest reaction must be dropped during speech")

        // suppressPlayfulSounds
        var playfulSuppressed = enabledWithBpm()
        playfulSuppressed.suppressPlayfulSounds = true
        XCTAssertNil(playfulSuppressed.musicBpm)
        XCTAssertNil(playfulSuppressed.guestReaction)
        _ = playfulSuppressed.consumeSideEvent(["type": "guest_micro_react", "reaction": "perk"], now: ms(200))
        XCTAssertNil(playfulSuppressed.guestReaction)

        // suppressCelebrations
        var celebrationSuppressed = enabledWithBpm()
        celebrationSuppressed.suppressCelebrations = true
        XCTAssertNil(celebrationSuppressed.musicBpm)
        XCTAssertNil(celebrationSuppressed.guestReaction)
        _ = celebrationSuppressed.consumeSideEvent(["type": "guest_micro_react", "reaction": "mini_cheer"], now: ms(200))
        XCTAssertNil(celebrationSuppressed.guestReaction)

        // reduceMotion
        var reduced = enabledWithBpm()
        reduced.reduceMotion = true
        XCTAssertNil(reduced.musicBpm)
        XCTAssertNil(reduced.guestReaction)
        _ = reduced.consumeAttributes(["music_bpm": "120", "guest_micro_react": "perk"], now: ms(200))
        XCTAssertNil(reduced.musicBpm)
        XCTAssertNil(reduced.guestReaction)

        // Every non-.none crisis state hard-blocks sway and reactions
        for tier in CallCrisisState.allCases where tier != .none {
            var crisis = enabledWithBpm()
            crisis.crisisState = tier
            XCTAssertFalse(crisis.allowsGuestReactions, "expected block for \(tier)")
            XCTAssertNil(crisis.musicBpm, "expected nil bpm for \(tier)")
            XCTAssertNil(crisis.guestReaction)
            _ = crisis.consumeSideEvent(["type": "music_bpm", "bpm": 120], now: ms(200))
            _ = crisis.consumeSideEvent(["type": "guest_micro_react", "reaction": "perk"], now: ms(210))
            XCTAssertNil(crisis.musicBpm)
            XCTAssertNil(crisis.guestReaction)
        }
    }

    func testGarbageBpmBoundsAreRejectedCleanly() {
        // Adversarial 2 (Garbage BPM Bounds)
        var d = live()
        d.aliveGuestReactionsEnabled = true

        let garbageDoubles: [Double] = [0, -40, 49.9, 180.1, 9999, .nan, .infinity, -.infinity]
        for bad in garbageDoubles {
            _ = d.send(.musicBpm(bad), now: ms(100))
            XCTAssertNil(d.musicBpm, "expected nil for \(bad)")
        }

        let garbageAttrs = ["0", "-40", "9999", "NaN", "Infinity", "-Infinity", "not-a-number", ""]
        for raw in garbageAttrs {
            _ = d.consumeAttributes(["music_bpm": raw], now: ms(200))
            XCTAssertNil(d.musicBpm, "expected nil for attribute \(raw)")
        }

        _ = d.send(.musicBpm(50), now: ms(300))
        XCTAssertEqual(d.musicBpm, 50)
        _ = d.send(.musicBpm(180), now: ms(400))
        XCTAssertEqual(d.musicBpm, 180)
    }
}
