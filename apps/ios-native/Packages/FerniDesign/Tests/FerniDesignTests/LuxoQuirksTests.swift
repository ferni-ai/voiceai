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

    func testPlayDelightFlagDefaultsOffAndRejectsPlaceholder() {
        XCTAssertFalse(PlayDelightFlag.isOn(nil))
        XCTAssertFalse(PlayDelightFlag.isOn([PlayDelightFlag.infoKey: "NO"]))
        XCTAssertFalse(PlayDelightFlag.isOn([PlayDelightFlag.infoKey: "$(IOS_PLAY_DELIGHT)"]))
        XCTAssertTrue(PlayDelightFlag.isOn([PlayDelightFlag.infoKey: "YES"]))
        XCTAssertTrue(PlayDelightFlag.isOn([PlayDelightFlag.infoKey: true]))
    }

    func testLuxoChoreographyMomentsDriveRigAndSettleCleanly() {
        // 1. Curious tilt cocks head noticeably then returns to rest.
        let tiltRig = AliveRig(seed: 10)
        tiltRig.play(.curiousTilt)
        var maxRoll: Float = 0
        let tiltEnd = run(tiltRig, for: 2.0) { _, u in maxRoll = max(maxRoll, abs(u.lean.x)) }
        XCTAssertGreaterThan(maxRoll, 0.14, "Curious tilt should visibly cock Ferni's head")
        XCTAssertEqual(tiltEnd.lean.x, 0, accuracy: 0.06, "Curious tilt settles back to upright")

        // 2. Double-take fires hop + land cues and moves gaze sideways.
        let dtRig = AliveRig(seed: 11)
        dtRig.play(.doubleTake)
        var dtCues: [KeyedCue] = []
        var maxGazeX: Float = 0
        _ = run(dtRig, for: 2.0) { _, u in
            dtCues += dtRig.cues
            maxGazeX = max(maxGazeX, abs(u.gaze.x))
        }
        XCTAssertTrue(dtCues.contains(.hop))
        XCTAssertTrue(dtCues.contains(.land))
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

        // 4. Cozy yawn stretches up, drops drowsy lids, and re-opens cleanly.
        let yawnRig = AliveRig(seed: 13)
        yawnRig.play(.cozyYawn)
        var maxTopLid: Float = 0
        let yawnEnd = run(yawnRig, for: 2.6) { _, u in maxTopLid = max(maxTopLid, u.lids.x) }
        XCTAssertGreaterThan(maxTopLid, 0.65)
        XCTAssertLessThan(yawnEnd.lids.x, 0.35, "Eyes open again after cozy yawn")
    }

    func testLuxoQuirkEngineTouchCombosCooldownAndSuppression() {
        var engine = LuxoQuirkEngine()

        // Flag off fails closed even on rapid tickle taps.
        for i in 0..<3 {
            XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: Double(i) * 0.2, enabled: false, isSuppressed: false, reduceMotion: false))
        }

        // Crisis or Reduce Motion fails closed.
        for i in 0..<3 {
            XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: 5 + Double(i) * 0.2, enabled: true, isSuppressed: true, reduceMotion: false))
            XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: 10 + Double(i) * 0.2, enabled: true, isSuppressed: false, reduceMotion: true))
        }

        // Triple tap near center within 1.8s -> .chuckle.
        XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.0), now: 20.0, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.onTouch(at: SIMD2(0.1, 0.1), now: 20.4, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertEqual(
            engine.onTouch(at: SIMD2(0.0, 0.1), now: 20.8, enabled: true, isSuppressed: false, reduceMotion: false),
            .chuckle
        )

        // Inside 12s cooldown -> suppressed.
        XCTAssertNil(engine.onTouch(at: SIMD2(0.7, 0.0), now: 25.0, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.onTouch(at: SIMD2(0.7, 0.0), now: 25.3, enabled: true, isSuppressed: false, reduceMotion: false))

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
    }

    func testLuxoQuirkEngineEarnedIdleQuirks() {
        var engine = LuxoQuirkEngine()

        // Not enough quiet time, or in call, or suppressed, or Reduce Motion -> nil.
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 10, localHour: 14, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 25, localHour: 14, inCall: true, enabled: true, isSuppressed: false, reduceMotion: false))
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 25, localHour: 14, inCall: false, enabled: true, isSuppressed: true, reduceMotion: false))
        XCTAssertNil(engine.nextIdleQuirk(quietSeconds: 25, localHour: 14, inCall: false, enabled: true, isSuppressed: false, reduceMotion: true))

        // Late night -> cozy yawn, once per quiet stretch.
        XCTAssertEqual(
            engine.nextIdleQuirk(quietSeconds: 20, localHour: 23.0, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
            .cozyYawn
        )
        XCTAssertNil(
            engine.nextIdleQuirk(quietSeconds: 40, localHour: 23.5, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
            "At most one idle quirk per quiet stretch"
        )

        // Reset quiet stretch -> daytime alternates curiousTilt & doubleTake.
        engine.resetQuietStretch()
        XCTAssertEqual(
            engine.nextIdleQuirk(quietSeconds: 20, localHour: 11.0, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
            .curiousTilt
        )
        engine.resetQuietStretch()
        XCTAssertEqual(
            engine.nextIdleQuirk(quietSeconds: 20, localHour: 15.0, inCall: false, enabled: true, isSuppressed: false, reduceMotion: false),
            .doubleTake
        )
    }
}
