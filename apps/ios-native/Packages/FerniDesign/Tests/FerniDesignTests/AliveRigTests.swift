import XCTest
@testable import FerniDesign

/// The rig, driven frame by frame at 60 fps with a fixed seed.
@MainActor
final class AliveRigTests: XCTestCase {
    private func run(_ rig: AliveRig, from t0: Double = 0, for seconds: Double, each: (Double, AliveUniforms) -> Void = { _, _ in }) -> AliveUniforms {
        var u = AliveUniforms()
        var t = t0
        while t < t0 + seconds {
            t += 1.0 / 60
            u = rig.frame(at: t)
            each(t, u)
        }
        return u
    }

    func testAStillFaceSitsExactlyOnItsTokens() {
        let rig = AliveRig(seed: 1)
        rig.still = true
        rig.expression = "joyful"
        let u = run(rig, for: 0.5)
        let f = Face.of("joyful")
        XCTAssertEqual(Double(u.lids.x), f.left.top, accuracy: 1e-4)
        XCTAssertEqual(Double(u.arch.x), f.left.arch, accuracy: 1e-4)
        XCTAssertEqual(Double(u.eyes.y), f.left.sy, accuracy: 1e-4)
        XCTAssertEqual(Double(u.lean.w), f.crease, accuracy: 1e-4)
    }

    func testListeningWithNoExpressionLooksAttentive() {
        let rig = AliveRig(seed: 1)
        rig.activity = .listening
        XCTAssertEqual(rig.faceID(), "attentive")
        rig.expression = "joyful"
        XCTAssertEqual(rig.faceID(), "joyful", "an expression from the agent wins")
    }

    func testTheArrivalRisesFromBelowAndSettles() {
        let rig = AliveRig(seed: 2)
        rig.play(.arrival)
        var cues: [KeyedCue] = []
        let first = rig.frame(at: 0.001)
        XCTAssertEqual(first.pos.y, -2.5, accuracy: 0.05, "starts below the frame")
        XCTAssertEqual(first.lids.x, 1, accuracy: 0.01, "eyes closed until it lands")
        let last = run(rig, from: 0.001, for: 3) { _, _ in cues += rig.cues }
        XCTAssertEqual(last.pos.y, 0, accuracy: 0.08, "settled at rest")
        XCTAssertLessThan(last.lids.x, 0.5, "eyes open")
        XCTAssertEqual(cues.filter { $0 == .arrivalChime }.count, 1)
        XCTAssertTrue(cues.contains(.pop))
    }

    /// Ferni's real voice level moves the body: louder means more glow and
    /// lower lids lifting (the speaking squint), silence leaves them be.
    func testTheVoiceLevelDrivesTheBody() {
        func glow(level: Float, activity: AvatarActivity) -> (glow: Float, bot: Float) {
            let rig = AliveRig(seed: 3)
            rig.activity = activity
            rig.voiceLevel = level
            var g: Float = 0, b: Float = 0
            _ = run(rig, for: 1.5) { t, u in if t > 1 { g = max(g, u.bg1.w); b = max(b, u.lids.z) } }
            return (g, b)
        }
        let loud = glow(level: 0.8, activity: .speaking), quiet = glow(level: 0, activity: .speaking)
        XCTAssertGreaterThan(loud.glow, quiet.glow + 0.2)
        XCTAssertGreaterThan(loud.bot, quiet.bot + 0.1)
        let notSpeaking = glow(level: 0.8, activity: .listening)
        XCTAssertLessThan(notSpeaking.glow, loud.glow - 0.2, "only Ferni's own speech moves Ferni")
    }

    func testTheEnvelopeIsTheRealVoicesLoudness() {
        XCTAssertEqual(AliveRig.envelopeTarget(0), 0)
        XCTAssertEqual(AliveRig.envelopeTarget(1), 1)
        let steps = stride(from: Float(0.05), through: 1, by: 0.05).map(AliveRig.envelopeTarget)
        XCTAssertEqual(steps, steps.sorted(), "louder is never smaller")
    }

    /// The family table: Maya peeks in, they greet, swap, and Ferni waits in the corner.
    func testAHandoffStagesTheFamilyTable() {
        let rig = AliveRig(persona: .ferni, seed: 4)
        _ = run(rig, for: 0.5)
        rig.handOff(to: .maya)
        var sawGuestWhileFerniLed = false
        var cues: [KeyedCue] = []
        _ = run(rig, from: 0.5, for: 1.5) { _, u in
            if u.guest.w == 1, rig.persona == .ferni { sawGuestWhileFerniLed = true }
            cues += rig.cues
        }
        XCTAssertTrue(sawGuestWhileFerniLed, "Maya appears before taking over")
        XCTAssertEqual(rig.persona, .ferni, "not yet")
        let settled = run(rig, from: 2, for: 3) { _, _ in cues += rig.cues }
        XCTAssertEqual(rig.persona, .maya)
        XCTAssertEqual(rig.guestPersona, .ferni)
        XCTAssertEqual(settled.body.x, AliveRig.colours(.maya).body.x, accuracy: 1e-5)
        XCTAssertEqual(settled.pos.x, 0, accuracy: 0.1, "Maya at centre")
        XCTAssertEqual(settled.guest.x, -1.2, accuracy: 0.1, "Ferni in the corner")
        XCTAssertEqual(settled.guest.z, 0.42, accuracy: 0.05, "small")
        XCTAssertEqual(cues.filter { $0 == .hop }.count, 2)
        XCTAssertTrue(cues.contains(.whoosh))
        XCTAssertEqual(cues.filter { $0 == .arrivalChime }.count, 1, "one chime per handoff")
    }

    func testTheCornerTeammateLeavesWhenAsked() {
        let rig = AliveRig(seed: 5)
        rig.handOff(to: .peter)
        _ = run(rig, for: 4)
        XCTAssertEqual(rig.guestPersona, .ferni)
        rig.dismissGuest()
        let u = run(rig, from: 4, for: 1)
        XCTAssertNil(rig.guestPersona)
        XCTAssertEqual(u.guest.w, 0)
    }

    func testReduceMotionKeepsTheBreathSmall() {
        func swing(_ reduce: Bool) -> Float {
            let rig = AliveRig(seed: 6)
            rig.reduceMotion = reduce
            var lo: Float = 9, hi: Float = -9
            _ = run(rig, for: 8) { t, u in if t > 2 { lo = min(lo, u.body.w); hi = max(hi, u.body.w) } }
            return hi - lo
        }
        let full = swing(false), reduced = swing(true)
        XCTAssertGreaterThan(full, 0.004)
        XCTAssertEqual(Double(reduced / full), 0.35, accuracy: 0.12)
    }

    // MARK: ALIVE_GUEST_REACTIONS & BPM/2 Sway Tests

    private func assertAllFinite(_ u: AliveUniforms, file: StaticString = #filePath, line: UInt = #line) {
        let vecs: [SIMD4<Float>] = [
            u.res, u.body, u.bg0, u.bg1, u.glowCol, u.pos, u.lean, u.gaze, u.eyes,
            u.arch, u.ring, u.fly, u.guest, u.guestEye, u.guestCol, u.lids, u.poke, u.tear,
        ]
        for v in vecs {
            XCTAssertTrue(v.x.isFinite && v.y.isFinite && v.z.isFinite && v.w.isFinite, "non-finite uniform \(v)", file: file, line: line)
        }
    }

    func testFlagOffParityLeavesPhysicsAndUniformsIdentical() {
        let baseline = AliveRig(persona: .ferni, seed: 42)
        let flaggedOff = AliveRig(persona: .ferni, seed: 42)
        XCTAssertFalse(flaggedOff.guestReactionsEnabled, "ALIVE_GUEST_REACTIONS defaults off")

        baseline.handOff(to: .maya)
        flaggedOff.handOff(to: .maya)
        _ = run(baseline, for: 3.5)
        _ = run(flaggedOff, for: 3.5)

        flaggedOff.musicBpm = 124
        XCTAssertFalse(flaggedOff.reactGuest(.perk))
        XCTAssertFalse(flaggedOff.reactGuest(.deadpanBlink))
        XCTAssertFalse(flaggedOff.reactGuest(.miniCheer))

        var t = 3.5
        for _ in 0..<120 {
            t += 1.0 / 60
            let u0 = baseline.frame(at: t)
            let u1 = flaggedOff.frame(at: t)
            XCTAssertEqual(u0, u1, "flag-off uniforms must match baseline bit-for-bit")
        }
        XCTAssertEqual(flaggedOff.musicSwayTarget, 0)
        XCTAssertEqual(flaggedOff.musicSwayLevel, 0)
    }

    func testCornerGuestReactionsDriveGuestSpringsAndRelax() {
        let rig = AliveRig(persona: .ferni, seed: 7)
        rig.guestReactionsEnabled = true
        rig.handOff(to: .maya)
        _ = run(rig, for: 3.5)
        XCTAssertEqual(rig.guestPersona, .ferni)

        // .perk drives squash, arch, roll
        XCTAssertTrue(rig.reactGuest(.perk))
        var maxRoll: Float = 0
        var maxArch: Float = 0
        var maxSq: Float = 0
        _ = run(rig, from: 3.5, for: 0.4) { _, u in
            maxRoll = max(maxRoll, abs(u.guestCol.w))
            maxArch = max(maxArch, u.ring.z)
            maxSq = max(maxSq, u.guestEye.w)
        }
        XCTAssertGreaterThan(maxRoll, 0.05)
        XCTAssertGreaterThan(maxArch, 0.1)
        XCTAssertGreaterThan(maxSq, 1.02)

        // Let .perk relax
        let afterPerk = run(rig, from: 3.9, for: 0.8)
        XCTAssertEqual(afterPerk.guestCol.w, 0, accuracy: 0.02)
        XCTAssertEqual(afterPerk.ring.z, 0, accuracy: 0.02)

        // .deadpanBlink drives blink & slight roll
        XCTAssertTrue(rig.reactGuest(.deadpanBlink))
        var maxBlink: Float = 0
        _ = run(rig, from: 4.7, for: 0.3) { _, u in
            maxBlink = max(maxBlink, u.guestEye.z)
        }
        XCTAssertGreaterThan(maxBlink, 0.7)

        // .miniCheer drives happy arch + bounce + roll oscillation
        _ = run(rig, from: 5.0, for: 0.5)
        XCTAssertTrue(rig.reactGuest(.miniCheer))
        var cheerArch: Float = 0
        var cheerRoll: Float = 0
        _ = run(rig, from: 5.5, for: 0.45) { _, u in
            cheerArch = max(cheerArch, u.ring.z)
            cheerRoll = max(cheerRoll, abs(u.guestCol.w))
        }
        XCTAssertGreaterThan(cheerArch, 0.4)
        XCTAssertGreaterThan(cheerRoll, 0.05)
    }

    func testMusicBpmSwayRespectsCapsAndDampsWithin120msOnSpeechOrSuppression() {
        // Adversarial 1 (Speech & Suppression Freeze)
        for freezeBySpeech in [true, false] {
            let rig = AliveRig(persona: .ferni, seed: 11)
            rig.guestReactionsEnabled = true
            rig.handOff(to: .maya)
            _ = run(rig, for: 3.5)

            rig.musicBpm = 124
            var peakSquash = 0.0
            var peakRoll = 0.0
            _ = run(rig, from: 3.5, for: 1.5) { _, u in
                self.assertAllFinite(u)
                XCTAssertLessThanOrEqual(abs(rig.musicSwaySquash), AliveRig.maxMusicSwaySquash + 1e-9)
                XCTAssertLessThanOrEqual(abs(rig.musicSwayRoll), AliveRig.maxMusicSwayRoll + 1e-9)
                peakSquash = max(peakSquash, abs(rig.musicSwaySquash))
                peakRoll = max(peakRoll, abs(rig.musicSwayRoll))
            }
            XCTAssertGreaterThan(peakSquash, 0.008)
            XCTAssertGreaterThan(peakRoll, 0.015)
            XCTAssertEqual(rig.musicSwayTarget, 1)
            XCTAssertEqual(rig.musicSwayLevel, 1, accuracy: 1e-6)

            // Flip speech or suppression -> sway target snaps to 0 immediately & damps to 0 within 120ms
            if freezeBySpeech {
                rig.isUserSpeaking = true
            } else {
                rig.isSuppressed = true
            }
            _ = rig.frame(at: 5.0 + 1.0 / 60)
            XCTAssertEqual(rig.musicSwayTarget, 0, "sway target must snap to 0 immediately")
            XCTAssertFalse(rig.reactGuest(.perk), "corner-guest reaction must be dropped when frozen")
            XCTAssertFalse(rig.reactGuest(.miniCheer))

            // After 120ms (0.12s), sway level & offsets must be exactly 0
            _ = run(rig, from: 5.0 + 1.0 / 60, for: 0.12)
            XCTAssertEqual(rig.musicSwayLevel, 0, accuracy: 1e-9)
            XCTAssertEqual(rig.musicSwaySquash, 0, accuracy: 1e-9)
            XCTAssertEqual(rig.musicSwayRoll, 0, accuracy: 1e-9)
        }
    }

    func testGarbageBpmBoundsNeverPropagateNaNOrSway() {
        // Adversarial 2 (Garbage BPM Bounds)
        let garbageValues: [Double] = [0, -40, 49.9, 180.1, 9999, .nan, .infinity, -.infinity]
        for bad in garbageValues {
            XCTAssertNil(AliveRig.normalizedBpm(bad), "expected nil for \(bad)")
            let rig = AliveRig(seed: 13)
            rig.guestReactionsEnabled = true
            rig.musicBpm = bad
            let u = run(rig, for: 0.5) { _, frameUniforms in
                self.assertAllFinite(frameUniforms)
            }
            assertAllFinite(u)
            XCTAssertEqual(rig.musicSwayTarget, 0)
            XCTAssertEqual(rig.musicSwayLevel, 0)
            XCTAssertEqual(rig.musicSwaySquash, 0)
            XCTAssertEqual(rig.musicSwayRoll, 0)
            for spring in rig.s {
                XCTAssertTrue(spring.x.isFinite && spring.v.isFinite && spring.t.isFinite)
            }
        }
        // Inclusive bounds 50 and 180 are valid
        XCTAssertEqual(AliveRig.normalizedBpm(50), 50)
        XCTAssertEqual(AliveRig.normalizedBpm(180), 180)
    }

    func testNoGuestSafetyIsCleanNoOpWithZeroCrash() {
        // Adversarial 3 (No-Guest Safety)
        let rig = AliveRig(persona: .ferni, seed: 17)
        rig.guestReactionsEnabled = true
        XCTAssertNil(rig.guestPersona)
        for reaction in GuestReaction.allCases {
            XCTAssertFalse(rig.reactGuest(reaction), "reactGuest(\(reaction)) must no-op when guestPersona == nil")
        }
        let u = run(rig, for: 0.5)
        assertAllFinite(u)
        XCTAssertEqual(u.guest.w, 0)
    }

    /// #2868 item 46: no sparkle or celebratory particles while crisis suppression is active,
    /// whichever expression the server sends (`delighted`, `glad`, `amazed`) or even a keyed win.
    func testCrisisSuppressionStopsAllSparklesAndCelebratoryParticles() {
        for expression in ["delighted", "glad", "amazed"] {
            let unsuppressed = AliveRig(persona: .ferni, seed: 23)
            unsuppressed.expression = expression
            var sawSparkle = false
            _ = run(unsuppressed, for: 1.0) { _, _ in
                if !unsuppressed.particles.isEmpty { sawSparkle = true }
            }
            XCTAssertTrue(sawSparkle, "precondition: \(expression) normally emits sparkles")

            let suppressed = AliveRig(persona: .ferni, seed: 23)
            suppressed.expression = expression
            suppressed.isSuppressed = true
            suppressed.play(.win)
            _ = run(suppressed, for: 1.2) { _, _ in
                XCTAssertTrue(suppressed.particles.isEmpty, "\(expression) must emit no particles during crisis suppression")
            }
        }
    }
}

final class FrameMeterTests: XCTestCase {
    func testItReportsTheDrawRateOncePerWindow() {
        var meter = FrameMeter()
        var reports: [Double] = []
        for i in 0...(60 * 11) {
            if let fps = meter.tick(at: Double(i) / 60) { reports.append(fps) }
        }
        XCTAssertEqual(reports.count, 2, "one report per 5 s")
        for fps in reports { XCTAssertEqual(fps, 60, accuracy: 0.5) }
    }
}
