import Foundation
import XCTest
@testable import FerniDesign

/// Unit tests for procedural ambient soundscapes policy and synthesizer (#5383).
final class AmbientSoundscapeTests: XCTestCase {
    func testSoundscapePolicyFailsClosedWhenOffCrisisInCallOrBackground() {
        XCTAssertFalse(SoundscapePolicy.canPlay(enabled: false, isCrisis: false, inCall: false, isActiveScene: true))
        XCTAssertFalse(SoundscapePolicy.canPlay(enabled: true, isCrisis: true, inCall: false, isActiveScene: true))
        XCTAssertFalse(SoundscapePolicy.canPlay(enabled: true, isCrisis: false, inCall: true, isActiveScene: true))
        XCTAssertFalse(SoundscapePolicy.canPlay(enabled: true, isCrisis: false, inCall: false, isActiveScene: false))
        XCTAssertTrue(SoundscapePolicy.canPlay(enabled: true, isCrisis: false, inCall: false, isActiveScene: true))
    }

    func testSoundscapeVolumeClampsSafelyAndRejectsNonFinite() {
        XCTAssertEqual(SoundscapePolicy.clampedVolume(.nan), 0)
        XCTAssertEqual(SoundscapePolicy.clampedVolume(.infinity), 0)
        XCTAssertEqual(SoundscapePolicy.clampedVolume(-0.5), 0)
        XCTAssertEqual(SoundscapePolicy.clampedVolume(0.95), SoundscapePolicy.maxVolume)
        XCTAssertEqual(SoundscapePolicy.clampedVolume(0.20), 0.20, accuracy: 0.0001)
    }

    func testSynthesizerProducesFiniteBoundedNonSilentSamplesForAllSoundscapes() {
        for kind in AmbientSoundscape.allCases {
            var synth = SoundscapeSynthesizer(seed: 42)
            var peak: Float = 0
            // Render ~0.35 s at 44.1 kHz so the 250 ms fade-in ramp completes.
            for _ in 0..<15_500 {
                let sample = synth.nextSample(kind: kind, sampleRate: 44_100, targetVolume: SoundscapePolicy.defaultVolume)
                XCTAssertTrue(sample.isFinite, "Sample must be finite for \(kind)")
                XCTAssertLessThanOrEqual(abs(sample), 1.0, "Sample must stay within [-1, 1] for \(kind)")
                peak = max(peak, abs(sample))
            }
            XCTAssertGreaterThan(peak, 0.005, "Soundscape \(kind) should produce audible signal")
            XCTAssertLessThanOrEqual(peak, SoundscapePolicy.maxVolume + 0.05, "Soundscape \(kind) stays gentle")
        }
    }

    func testSynthesizerHandlesZeroOrNonFiniteSampleRateAndZeroVolume() {
        var synth = SoundscapeSynthesizer(seed: 7)
        for _ in 0..<128 {
            let s = synth.nextSample(kind: .warmRain, sampleRate: .nan, targetVolume: 0)
            XCTAssertEqual(s, 0)
        }
        let s2 = synth.nextSample(kind: .hearth, sampleRate: 0, targetVolume: .infinity)
        XCTAssertEqual(s2, 0)
    }
}
