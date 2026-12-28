import Foundation
import XCTest
@testable import FerniDesign

/// The avatar's voice spring (`IOS_AUDIO_ENVELOPE_SPRING`): the shared spec in
/// physics.json, the spring's behaviour, and its wiring into the rig.
final class AudioEnvelopeSpringTests: XCTestCase {
    private static let frame = 1.0 / 60

    private func speak(
        _ spring: inout AudioEnvelopeSpring,
        level: Double,
        seconds: Double,
        speaking: Bool = true
    ) -> AudioEnvelopeSpring.Snapshot {
        var last = spring.snapshot
        for _ in 0..<Int((seconds / Self.frame).rounded()) {
            last = spring.step(
                voiceLevel: level, dt: Self.frame, isSpeaking: speaking,
                reduceMotion: false, isSuppressed: false
            )
        }
        return last
    }

    // MARK: Flag

    func testTheFlagDefaultsOffAndRejectsTheUnsetPlaceholder() {
        XCTAssertFalse(AudioEnvelopeSpringFlag.isOn(nil))
        XCTAssertFalse(AudioEnvelopeSpringFlag.isOn([:]))
        XCTAssertFalse(AudioEnvelopeSpringFlag.isOn([AudioEnvelopeSpringFlag.infoKey: "NO"]))
        XCTAssertFalse(AudioEnvelopeSpringFlag.isOn(
            [AudioEnvelopeSpringFlag.infoKey: "$(IOS_AUDIO_ENVELOPE_SPRING)"]))
        XCTAssertTrue(AudioEnvelopeSpringFlag.isOn([AudioEnvelopeSpringFlag.infoKey: "YES"]))
        XCTAssertTrue(AudioEnvelopeSpringFlag.isOn([AudioEnvelopeSpringFlag.infoKey: true]))
    }

    // MARK: One spec

    func testTheConstantsMatchTheSharedSpecInPhysicsJson() throws {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<7 { root.deleteLastPathComponent() }
        let url = root.appendingPathComponent("design-system/tokens/physics.json")
        let data = try Data(contentsOf: url)
        let json = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        let physics = try XCTUnwrap(json["physics"] as? [String: Any])
        let spec = try XCTUnwrap(physics["audioEnvelope"] as? [String: Any], "physics.audioEnvelope")

        func spring(_ key: String) throws -> (k: Double, d: Double) {
            let s = try XCTUnwrap(spec[key] as? [String: Any], key)
            return (try XCTUnwrap(s["stiffness"] as? Double), try XCTUnwrap(s["damping"] as? Double))
        }
        func number(_ key: String) throws -> Double { try XCTUnwrap(spec[key] as? Double, key) }

        let scale = try spring("scale"), glow = try spring("glow"), inhale = try spring("inhale")
        XCTAssertEqual(AudioEnvelopeSpring.scaleStiffness, scale.k)
        XCTAssertEqual(AudioEnvelopeSpring.scaleDamping, scale.d)
        XCTAssertEqual(AudioEnvelopeSpring.glowStiffness, glow.k)
        XCTAssertEqual(AudioEnvelopeSpring.glowDamping, glow.d)
        XCTAssertEqual(AudioEnvelopeSpring.inhaleStiffness, inhale.k)
        XCTAssertEqual(AudioEnvelopeSpring.inhaleDamping, inhale.d)
        XCTAssertEqual(AudioEnvelopeSpring.maxScaleDelta, try number("maxScaleDelta"))
        XCTAssertEqual(AudioEnvelopeSpring.inhaleImpulseVelocity, try number("inhaleImpulseVelocity"))
        XCTAssertEqual(AudioEnvelopeSpring.substepSeconds, try number("substepSeconds"), accuracy: 1e-12)
        XCTAssertEqual(AudioEnvelopeSpring.maxDtSeconds, try number("maxDtSeconds"))
        XCTAssertEqual(AudioEnvelopeSpring.settleEpsilon, try number("settleEpsilon"))
    }

    // MARK: Behaviour

    func testSpeechRaisesTheBodyAndSilenceSettlesItToZero() {
        var spring = AudioEnvelopeSpring()
        let loud = speak(&spring, level: 0.8, seconds: 1)
        XCTAssertEqual(loud.scaleDelta, 0.8 * AudioEnvelopeSpring.maxScaleDelta, accuracy: 0.002)
        XCTAssertEqual(loud.glow, 0.8, accuracy: 0.05)

        let quiet = speak(&spring, level: 0.8, seconds: 2, speaking: false)
        XCTAssertTrue(quiet.settled)
        XCTAssertEqual(quiet.scaleDelta, 0, accuracy: AudioEnvelopeSpring.settleEpsilon)
        XCTAssertEqual(quiet.glow, 0, accuracy: AudioEnvelopeSpring.settleEpsilon)
        XCTAssertEqual(quiet.inhale, 0, accuracy: AudioEnvelopeSpring.settleEpsilon)
    }

    func testAnyLevelOrFrameTimeStaysInsideTheScaleBound() {
        let levels: [Double] = [
            .nan, .infinity, -.infinity, -1, 0, 0.3, 1, 1.0000001, 5, 1e9, .nan, 0.9, -0.5, 1, 0,
        ]
        let dts: [Double] = [Self.frame, 0, -1, .nan, .infinity, 0.2, Self.frame, 1e-6]
        var spring = AudioEnvelopeSpring()
        var peak = 0.0
        for round in 0..<40 {
            for (i, level) in levels.enumerated() {
                let snap = spring.step(
                    voiceLevel: level, dt: dts[(i + round) % dts.count], isSpeaking: (i + round) % 7 != 0,
                    reduceMotion: false, isSuppressed: false
                )
                XCTAssertTrue(snap.scaleDelta.isFinite && snap.glow.isFinite && snap.inhale.isFinite)
                XCTAssertLessThanOrEqual(abs(snap.scaleDelta), AudioEnvelopeSpring.maxScaleDelta)
                XCTAssertTrue((0...1).contains(snap.glow))
                XCTAssertTrue((0...1).contains(snap.inhale))
                peak = max(peak, abs(snap.scaleDelta))
            }
        }
        XCTAssertGreaterThan(peak, 0.02, "the sweep must actually drive the spring")

        let after = speak(&spring, level: 0, seconds: 2, speaking: false)
        XCTAssertTrue(after.settled, "no bad level or frame time leaves the spring stuck")
        XCTAssertEqual(after.scaleDelta, 0, accuracy: AudioEnvelopeSpring.settleEpsilon)

        // A full-voice step from rest overshoots its target; the output still holds the bound.
        var stepped = AudioEnvelopeSpring()
        var stepPeak = 0.0
        for _ in 0..<60 {
            stepPeak = max(stepPeak, abs(speak(&stepped, level: 1, seconds: Self.frame).scaleDelta))
        }
        XCTAssertLessThanOrEqual(stepPeak, AudioEnvelopeSpring.maxScaleDelta)
        XCTAssertGreaterThan(stepPeak, AudioEnvelopeSpring.maxScaleDelta * 0.99)
    }

    func testReduceMotionAndTheHoldReturnExactlyZeroAndReset() {
        for (reduceMotion, suppressed) in [(true, false), (false, true), (true, true)] {
            var spring = AudioEnvelopeSpring()
            _ = speak(&spring, level: 1, seconds: 0.5)
            XCTAssertNotEqual(spring.snapshot.scaleDelta, 0)

            let held = spring.step(
                voiceLevel: 1, dt: Self.frame, isSpeaking: true,
                reduceMotion: reduceMotion, isSuppressed: suppressed
            )
            XCTAssertEqual(held, AudioEnvelopeSpring.Snapshot(scaleDelta: 0, glow: 0, inhale: 0, settled: true))
            XCTAssertEqual(spring, AudioEnvelopeSpring(), "the hold leaves no state behind")
        }
    }

    func testTheInhaleKicksOnlyWhenSpeakingStarts() {
        var spring = AudioEnvelopeSpring()
        XCTAssertEqual(speak(&spring, level: 0.5, seconds: 0.5, speaking: false).inhale, 0)

        let onset = spring.step(
            voiceLevel: 0.5, dt: Self.frame, isSpeaking: true, reduceMotion: false, isSuppressed: false)
        XCTAssertGreaterThan(onset.inhale, 0.002, "speaking onset kicks the inhale")

        _ = speak(&spring, level: 0.5, seconds: 2)
        XCTAssertEqual(spring.snapshot.inhale, 0, accuracy: AudioEnvelopeSpring.settleEpsilon)
        var peak = 0.0
        for level in [0.0, 1, 0, 1, 0.2, 1, 0, 1] {
            peak = max(peak, speak(&spring, level: level, seconds: 0.1).inhale)
        }
        XCTAssertLessThan(peak, AudioEnvelopeSpring.settleEpsilon, "loudness jumps mid-speech never kick")

        _ = speak(&spring, level: 0, seconds: 1, speaking: false)
        let again = spring.step(
            voiceLevel: 0.5, dt: Self.frame, isSpeaking: true, reduceMotion: false, isSuppressed: false)
        XCTAssertGreaterThan(again.inhale, 0.002, "the next onset kicks again")
    }

    // MARK: Rig wiring

    @MainActor
    private func uniforms(enabled: Bool, suppressed: Bool = false, reduceMotion: Bool = false) -> [AliveUniforms] {
        let rig = AliveRig(persona: .ferni, seed: 31)
        rig.audioEnvelopeSpringEnabled = enabled
        rig.isSuppressed = suppressed
        rig.reduceMotion = reduceMotion
        rig.activity = .speaking
        rig.voiceLevel = 0.9
        var out: [AliveUniforms] = []
        var t = 0.0
        for _ in 0..<180 {
            t += Self.frame
            out.append(rig.frame(at: t))
        }
        return out
    }

    @MainActor
    func testFlagOffLeavesTheSpringAtRestThroughALevelSweep() {
        let rig = AliveRig(persona: .ferni, seed: 37)
        XCTAssertFalse(rig.audioEnvelopeSpringEnabled, "IOS_AUDIO_ENVELOPE_SPRING defaults off")
        rig.activity = .speaking
        var t = 0.0
        for level: Float in [0, 0.4, 1, .nan, 0.9, 5, -1, 0.7, .infinity, 0.2, 1, 0] {
            rig.voiceLevel = level
            for _ in 0..<20 {
                t += Self.frame
                _ = rig.frame(at: t)
            }
        }
        XCTAssertEqual(rig.audioSpring, AudioEnvelopeSpring(), "flag off: the spring never moves")
        XCTAssertEqual(
            rig.audioSpring.snapshot, AudioEnvelopeSpring.Snapshot(scaleDelta: 0, glow: 0, inhale: 0, settled: true))
    }

    @MainActor
    func testTheFlagChangesTheRigOnlyWhenOnAndUnheld() {
        let off = uniforms(enabled: false)
        XCTAssertNotEqual(uniforms(enabled: true), off, "flag on: the voice moves the avatar")
        XCTAssertEqual(uniforms(enabled: false), off, "same seed, same frames")
        XCTAssertEqual(
            uniforms(enabled: true, suppressed: true), uniforms(enabled: false, suppressed: true),
            "under the hold the flag changes nothing")
        XCTAssertEqual(
            uniforms(enabled: true, reduceMotion: true), uniforms(enabled: false, reduceMotion: true),
            "under Reduce Motion the flag changes nothing")
    }
}
