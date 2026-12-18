import CoreTransferable
import Foundation
import simd
import UniformTypeIdentifiers
import XCTest
@testable import FerniDesign

/// Unit tests for Living Craft (#5383): tilt-parallax gaze, circadian atmosphere wiring,
/// dual-voice resonance aura, and strict flag-off / crisis / Reduce Motion fail-closed guarantees.
final class LivingCraftTests: XCTestCase {
    func testLivingCraftFlagDefaultsOffAndRejectsPlaceholder() {
        XCTAssertFalse(LivingCraftFlag.isOn(nil))
        XCTAssertFalse(LivingCraftFlag.isOn([LivingCraftFlag.infoKey: "NO"]))
        XCTAssertFalse(LivingCraftFlag.isOn([LivingCraftFlag.infoKey: "$(IOS_LIVING_CRAFT)"]))
        XCTAssertTrue(LivingCraftFlag.isOn([LivingCraftFlag.infoKey: "YES"]))
        XCTAssertTrue(LivingCraftFlag.isOn([LivingCraftFlag.infoKey: true]))
    }

    func testTiltParallaxGazeEnforcesDeadzoneClampingAndFiniteSafety() {
        XCTAssertEqual(TiltParallaxGaze.fromGravity(x: 0.01, y: -0.55), .zero)
        XCTAssertEqual(TiltParallaxGaze.fromGravity(x: .nan, y: -0.5), .zero)
        XCTAssertEqual(TiltParallaxGaze.fromGravity(x: 0.2, y: .infinity), .zero)

        let tiltedRight = TiltParallaxGaze.fromGravity(x: 0.95, y: -0.1)
        XCTAssertLessThan(tiltedRight.gazeOffset.x, 0, "Eyes counter-track tilt to stay locked on you")
        XCTAssertGreaterThanOrEqual(tiltedRight.gazeOffset.x, -TiltParallaxGaze.maxGazeX)
        XCTAssertLessThanOrEqual(tiltedRight.gazeOffset.y, TiltParallaxGaze.maxGazeY)
        XCTAssertGreaterThan(tiltedRight.headLean.x, 0)

        let smoothed = TiltParallaxGaze.smooth(from: .zero, to: tiltedRight, alpha: 0.25)
        XCTAssertLessThan(abs(smoothed.gazeOffset.x), abs(tiltedRight.gazeOffset.x))
    }

    func testApplyLivingPresenceFailsClosedWhenOffCrisisOrReduceMotion() {
        let base = AliveUniforms()
        let baselineGate = AliveAtmosphere.GateSnapshot(state: "none", sessionPlayfulness: "subtle")
        let tilt = TiltParallaxGaze.fromGravity(x: 0.6, y: -0.2)

        // Flag off -> byte-identical untouched uniforms.
        var flagOff = base
        flagOff.applyLivingPresence(
            tilt: tilt, atmosphere: .goldenHour, enabled: false,
            gate: baselineGate, reduceMotion: false, isSuppressed: false
        )
        XCTAssertEqual(flagOff.gaze, base.gaze)
        XCTAssertEqual(flagOff.lean, base.lean)
        XCTAssertEqual(flagOff.atmosphere, SIMD4<Float>(0, 0, 0, 0))

        // Crisis suppressed -> untouched gaze/lean and neutral atmosphere.
        var crisis = base
        crisis.applyLivingPresence(
            tilt: tilt, atmosphere: .goldenHour, enabled: true,
            gate: baselineGate, reduceMotion: false, isSuppressed: true
        )
        XCTAssertEqual(crisis.gaze, base.gaze)
        XCTAssertEqual(crisis.lean, base.lean)
        XCTAssertEqual(crisis.atmosphere, SIMD4<Float>(0, 0, 0, 0))

        // Reduce Motion -> untouched gaze/lean and neutral atmosphere.
        var reduced = base
        reduced.applyLivingPresence(
            tilt: tilt, atmosphere: .goldenHour, enabled: true,
            gate: baselineGate, reduceMotion: true, isSuppressed: false
        )
        XCTAssertEqual(reduced.gaze, base.gaze)
        XCTAssertEqual(reduced.lean, base.lean)
        XCTAssertEqual(reduced.atmosphere, SIMD4<Float>(0, 0, 0, 0))

        // Enabled + baseline + calm -> applies both tilt-parallax gaze/lean and golden-hour shader.
        var active = base
        active.applyLivingPresence(
            tilt: tilt, atmosphere: .goldenHour, enabled: true,
            gate: baselineGate, reduceMotion: false, isSuppressed: false
        )
        XCTAssertNotEqual(active.gaze, base.gaze)
        XCTAssertNotEqual(active.lean, base.lean)
        XCTAssertGreaterThan(active.atmosphere.w, 0.4)
    }

    func testVoiceResonanceAuraBoundsAndSuppression() {
        let off = VoiceResonanceAura.metrics(
            voiceLevel: 0.8, personSpeaking: false, activity: .speaking,
            enabled: false, reduceMotion: false, isSuppressed: false
        )
        XCTAssertEqual(off.opacity, 0)

        let crisis = VoiceResonanceAura.metrics(
            voiceLevel: 0.8, personSpeaking: false, activity: .speaking,
            enabled: true, reduceMotion: false, isSuppressed: true
        )
        XCTAssertEqual(crisis.opacity, 0)

        let reduced = VoiceResonanceAura.metrics(
            voiceLevel: 0.8, personSpeaking: false, activity: .speaking,
            enabled: true, reduceMotion: true, isSuppressed: false
        )
        XCTAssertEqual(reduced.opacity, 0)

        let speaking = VoiceResonanceAura.metrics(
            voiceLevel: 0.75, personSpeaking: false, activity: .speaking,
            enabled: true, reduceMotion: false, isSuppressed: false
        )
        XCTAssertGreaterThan(speaking.scale, 1.1)
        XCTAssertGreaterThan(speaking.opacity, 0.2)
        XCTAssertFalse(speaking.isListening)

        let listening = VoiceResonanceAura.metrics(
            voiceLevel: 0, personSpeaking: true, activity: .listening,
            enabled: true, reduceMotion: false, isSuppressed: false
        )
        XCTAssertLessThan(listening.scale, 1.0)
        XCTAssertTrue(listening.isListening)
    }

    func testLivingPostcardShareTextFormatting() {
        let full = LivingPostcardView.shareText(
            title: "  Morning walk  ",
            excerpt: "You noticed how calm the trees felt.",
            dateLabel: "Dec 17"
        )
        XCTAssertEqual(full, "Morning walk\n\nYou noticed how calm the trees felt.\n\n— Dec 17")

        let noDate = LivingPostcardView.shareText(title: "Note", excerpt: "Keep going.", dateLabel: "   ")
        XCTAssertEqual(noDate, "Note\n\nKeep going.")

        let empty = LivingPostcardView.shareText(title: " ", excerpt: "", dateLabel: "")
        XCTAssertEqual(empty, "")
    }

    @MainActor
    func testLivingPostcardExportRendersValidPNGAndRejectsBlankContent() async throws {
        XCTAssertNil(LivingPostcardExport.renderPNG(title: " ", excerpt: "", dateLabel: ""))

        let png = LivingPostcardExport.renderPNG(
            title: "Morning walk",
            excerpt: "You noticed how calm the trees felt.",
            dateLabel: "Dec 18",
            persona: .ferni,
            scale: 2.0
        )
        XCTAssertNotNil(png, "Valid postcard should render PNG data")
        let signature: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
        if let png {
            XCTAssertGreaterThan(png.count, 100)
            XCTAssertEqual(Array(png.prefix(8)), signature, "Rendered postcard must start with valid PNG header")
        }

        let item = LivingPostcardShareItem(title: "Note", excerpt: "Keep going.", dateLabel: "Dec 18")
        XCTAssertEqual(item.fallbackText, "Note\n\nKeep going.\n\n— Dec 18")
        let exportedPNG = try await item.exported(as: .png)
        XCTAssertEqual(Array(exportedPNG.prefix(8)), signature, "Transferable PNG export must produce valid PNG bytes")

        let blankItem = LivingPostcardShareItem(title: "  ", excerpt: "", dateLabel: "")
        do {
            _ = try await blankItem.exported(as: .png)
            XCTFail("Blank keepsake must throw LivingPostcardExportError.emptyContent")
        } catch LivingPostcardExportError.emptyContent {
            // expected fail-closed path
        }
    }
}
