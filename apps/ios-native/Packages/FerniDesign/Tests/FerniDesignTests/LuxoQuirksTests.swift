import Foundation
import simd
import XCTest
@testable import FerniDesign

/// Unit tests for Luxo Jr. choreography moments and `LuxoQuirkEngine` (#5383).
@MainActor
final class LuxoQuirksTests: XCTestCase {
    private func run(_ rig: AliveRig, for seconds: Double, each: (Double, AliveUniforms) -> Void = { _, _ in }) -> AliveUniforms {
        var u = AliveUniforms()
        var t = 0.0
        while t < seconds {
            t += 1.0 / 60.0
            u = rig.frame(at: t)
            each(t, u)
        }
        return u
    }

    func testLuxoChoreographyMomentsDriveRigAndSettleCleanly() {
        // 1. Curious tilt cocks head noticeably then returns to rest.
        let tiltRig = AliveRig(seed: 10)
        tiltRig.play(.curiousTilt)
        var maxRoll: Float = 0
        let tiltEnd = run(tiltRig, for: 2.0) { _, u in maxRoll = max(maxRoll, abs(u.lean.x)) }
        XCTAssertGreaterThan(maxRoll, 0.14, "Curious tilt should visibly cock Ferni's head")
        XCTAssertEqual(tiltEnd.lean.x, 0, accuracy: 0.06, "Curious tilt settles back to upright")

        // 2. Double-take fires hop (never call-arrival .land) and moves gaze sideways.
        let dtRig = AliveRig(seed: 11)
        dtRig.play(.doubleTake)
        var dtCues: [KeyedCue] = []
        var maxGazeX: Float = 0
        _ = run(dtRig, for: 2.0) { _, u in
            dtCues += dtRig.cues
            maxGazeX = max(maxGazeX, abs(u.gaze.x))
        }
        XCTAssertTrue(dtCues.contains(.hop))
        XCTAssertFalse(dtCues.contains(.land), "Double-take must not emit call-arrival .land cue")
        XCTAssertGreaterThan(maxGazeX, 0.25)

        // 3. Chuckle emits giggle + sparkle cues and raises happy smile arch.
        let chuckleRig = AliveRig(seed: 12)
        chuckleRig.play(.chuckle)
        var chuckleCues: [KeyedCue] = []
        var maxArch: Float = 0
        _ = run(chuckleRig, for: 2.0) { _, u in
            chuckleCues += chuckleRig.cues
            maxArch = max(maxArch, u.arch.x)
        }
        XCTAssertTrue(chuckleCues.contains(.giggle))
        XCTAssertTrue(chuckleCues.contains(.sparkle))
        XCTAssertGreaterThan(maxArch, 0.45)

        // 4. Cozy yawn stretches up, drops drowsy lids, and re-opens cleanly
        //    (2.0s finishes after cozyYawn's 1.6s duration and before AliveRig's 2.5s natural blink).
        let yawnRig = AliveRig(seed: 13)
        yawnRig.play(.cozyYawn)
        var maxTopLid: Float = 0
        let yawnEnd = run(yawnRig, for: 2.0) { _, u in maxTopLid = max(maxTopLid, u.lids.x) }
        XCTAssertGreaterThan(maxTopLid, 0.65)
        XCTAssertLessThan(yawnEnd.lids.x, 0.35, "Eyes open again after cozy yawn")
    }

    func testLuxoQuirkEngineTouchCombosCooldownAndSuppression() {
        var engine = LuxoQuirkEngine()

        // Flag off fails closed without mutating engine state.
        let baseline = engine
        for i in 0..<3 {
            XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: Double(i) * 0.2, inCall: false, enabled: false, isSuppressed: false, reduceMotion: false))
        }
        XCTAssertEqual(engine, baseline, "Flag-off touch evaluation must be side-effect-free")

        // Active call, crisis, Reduce Motion, and non-finite inputs all fail closed.
        for i in 0..<3 {
            XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: 2 + Double(i) * 0.2, inCall: true, enabled: true, isSuppressed: false, reduceMotion: false))
            XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: 5 + Double(i) * 0.2, inCall: false, enabled: true, isSuppressed: true, reduceMotion: false))
            XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: 10 + Double(i) * 0.2, inCall: false, enabled: true, isSuppressed: false, reduceMotion: true))
        }
        XCTAssertNil(engine.onTouch(at: SIMD2(.nan, 0), now: 15, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: .infinity, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false))

        // Triple tap near center within 1.8s -> .chuckle.
        XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.0), now: 20.0, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: 20.4, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertEqual(
            engine.onTouch(at: SIMD2(0.0, 0.1), now: 20.8, enabled: true, isSuppressed: false, reduceMotion: false),
            .chuckle
        )

        // Taps during the 12s cooldown are ignored and must NOT accumulate to fire right after cooldown.
        XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.0), now: 32.0, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.0), now: 32.4, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.0), now: 33.0, enabled: true, isSuppressed: false, reduceMotion: false))

        // After cooldown: double tap on right rim -> .doubleTake; left rim -> .curiousTilt.
        XCTAssertNil(engine.onTouch(at: SIMD2(0.75, 0.0), now: 40.0, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertEqual(
            engine.onTouch(at: SIMD2(0.75, 0.1), now: 40.4, enabled: true, isSuppressed: false, reduceMotion: false),
            .doubleTake
        )
        XCTAssertNil(engine.onTouch(at: SIMD2(-0.75, 0.0), now: 55.0, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertEqual(
            engine.onTouch(at: SIMD2(-0.75, 0.0), now: 55.3, enabled: true, isSuppressed: false, reduceMotion: false),
            .curiousTilt
        )

        // Backwards clock jump recovers instead of wedging cooldown.
        XCTAssertNil(engine.onTouch(at: SIMD2(0.75, 0.0), now: 10.0, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertEqual(
            engine.onTouch(at: SIMD2(0.75, 0.0), now: 10.3, enabled: true, isSuppressed: false, reduceMotion: false),
            .doubleTake
        )

        // resetAll restores clean initial state.
        engine.resetAll()
        XCTAssertEqual(engine, LuxoQuirkEngine())
    }

    func testLuxoQuirkEngineEarnedIdleQuirksAndSharedCooldown() {
        var engine = LuxoQuirkEngine()

        // Flag off, not enough quiet time, in call, suppressed, Reduce Motion, or NaN -> nil.
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 25, localHour: 14, now: 30, inCall: false, enabled: false, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 10, localHour: 14, now: 30, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 25, localHour: 14, now: 30, inCall: true, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 25, localHour: 14, now: 30, inCall: false, enabled: true, isSuppressed: true, reduceMotion: false))
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 25, localHour: 14, now: 30, inCall: false, enabled: true, isSuppressed: false, reduceMotion: true))
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: .nan, localHour: 14, now: 30, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false))

        // Late night boundaries (22.0, 0.0, 24.0, -1.0) -> cozy yawn, once per quiet stretch.
        for (idx, hour) in [22.0, 0.0, 24.0, -1.0].enumerated() {
            engine.resetAll()
            XCTAssertEqual(
                engine.nextIdleQuirk(quietSeconds: 20, localHour: hour, now: 50 + Double(idx) * 20, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
                .cozyYawn,
                "Expected late-night cozyYawn at hour \(hour)"
            )
        }
        XCTAssertNil(
            engine.nextIdleQuirk(quietSeconds: 40, localHour: 23.5, now: 200, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
            "At most one idle quirk per quiet stretch"
        )

        // Flag-off touch must not reset idleQuirkPlayedThisStretch.
        _ = engine.onTouch(at: SIMD2(0.1, 0.1), now: 205, enabled: false, isSuppressed: false, reduceMotion: false)
        XCTAssertNil(
            engine.nextIdleQuirk(quietSeconds: 40, localHour: 12.0, now: 250, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
            "Flag-off touch must not unlock a second idle quirk"
        )

        // Shared 12s cooldown: an idle quirk blocks a touch quirk within 12s.
        engine.resetAll()
        XCTAssertEqual(
            engine.nextIdleQuirk(quietSeconds: 20, localHour: 5.0, now: 100.0, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
            .curiousTilt,
            "Hour 5.0 is daytime, not late-night"
        )
        XCTAssertNil(engine.onTouch(at: SIMD2(0.75, 0.0), now: 105.0, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.onTouch(at: SIMD2(0.75, 0.0), now: 105.3, enabled: true, isSuppressed: false, reduceMotion: false))

        // After 12s cooldown + quiet stretch reset -> alternates to doubleTake.
        engine.resetQuietStretch()
        XCTAssertEqual(
            engine.nextIdleQuirk(quietSeconds: 20, localHour: 15.0, now: 115.0, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
            .doubleTake
        )
    }

    func testAvatarQuirkSessionEnforcesD9PostGoodbyeCrisisAndFlagOff() {
        let session = AvatarQuirkSession()

        // Flag off stays completely silent on touch and idle.
        XCTAssertNil(session.stepFrame(now: 30, localHour: 14, activity: .idle, enabled: false, isSuppressed: false, reduceMotion: false))
        for i in 0..<3 {
            XCTAssertNil(session.handleTouch(at: SIMD2(0.1, 0.1), now: 31 + Double(i) * 0.2, activity: .idle, enabled: false, isSuppressed: false, reduceMotion: false))
        }

        // Calm idle after 18 s earns a daytime curiousTilt.
        XCTAssertEqual(
            session.stepFrame(now: 20, localHour: 14, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false),
            .curiousTilt
        )

        // Ending an active call enters D9 post-goodbye quiet + 3.5 s goodbye settle window.
        session.noteActivityChange(from: .speaking, to: .idle, now: 50)
        XCTAssertTrue(session.postGoodbyeQuiet)
        // Taps during goodbye settle must not interrupt the goodbye animation.
        XCTAssertNil(session.handleTouch(at: SIMD2(0.75, 0), now: 51.0, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(session.handleTouch(at: SIMD2(0.75, 0), now: 51.3, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false))
        // Even a tap after the 3.5 s goodbye settle window must NOT clear D9 postGoodbyeQuiet.
        XCTAssertNil(session.handleTouch(at: SIMD2(0.1, 0.1), now: 55.0, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertTrue(session.postGoodbyeQuiet)
        XCTAssertNil(session.stepFrame(now: 85, localHour: 23, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false))

        // Fresh calm wake clears post-goodbye quiet; noteResume restarts quiet clock (sheet/background).
        session.noteWake(now: 90, isSuppressed: false)
        XCTAssertFalse(session.postGoodbyeQuiet)
        session.noteResume(now: 105)
        XCTAssertNil(session.stepFrame(now: 115, localHour: 23, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertEqual(
            session.stepFrame(now: 125, localHour: 23, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false),
            .cozyYawn
        )

        // Active call and Reduce Motion always fail closed on touch and idle.
        XCTAssertNil(session.handleTouch(at: SIMD2(0.75, 0), now: 140, activity: .speaking, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(session.stepFrame(now: 165, localHour: 14, activity: .listening, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(session.stepFrame(now: 165, localHour: 14, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: true))

        // Crisis suppression resets partial touch history within the 1.8 s tickle window and blocks quirks.
        session.noteWake(now: 170, isSuppressed: false)
        XCTAssertNil(session.handleTouch(at: SIMD2(0.1, 0.0), now: 171.0, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(session.handleTouch(at: SIMD2(0.1, 0.0), now: 171.2, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(session.handleTouch(at: SIMD2(0.1, 0.0), now: 171.4, activity: .idle, enabled: true, isSuppressed: true, reduceMotion: false))
        XCTAssertTrue(session.postGoodbyeQuiet)
        // Even within 1.8 s of the first tap, a third tap after crisis reset must NOT complete a triple tap.
        session.noteWake(now: 171.5, isSuppressed: false)
        XCTAssertNil(session.handleTouch(at: SIMD2(0.1, 0.0), now: 171.6, activity: .idle, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(session.stepFrame(now: 200, localHour: 14, activity: .idle, enabled: true, isSuppressed: true, reduceMotion: false))
        XCTAssertTrue(session.postGoodbyeQuiet)
    }
}
