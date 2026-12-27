import XCTest
@testable import FerniDesign

final class AliveAtmosphereTests: XCTestCase {
    private let baseline = AliveAtmosphere.GateSnapshot(
        state: "none",
        suppressPlayfulSounds: false,
        suppressCelebrations: false,
        heavyCallSticky: false,
        sessionPlayfulness: "subtle"
    )

    func testUniformsMatchDeclaredSlotCount() {
        XCTAssertEqual(AliveUniforms.slots, 22)
        XCTAssertEqual(MemoryLayout<AliveUniforms>.size, AliveUniforms.slots * 16)
    }

    func testResolvesWeatherAndCircadianBandsWhenAllowed() {
        XCTAssertEqual(
            AliveAtmosphere.resolve(localHour: 17.5, isRaining: true, enabled: true, gate: baseline),
            .rainShimmer
        )
        XCTAssertEqual(
            AliveAtmosphere.resolve(localHour: 17.0, isRaining: false, enabled: true, gate: baseline),
            .goldenHour
        )
        XCTAssertEqual(
            AliveAtmosphere.resolve(localHour: 23.0, isRaining: false, enabled: true, gate: baseline),
            .lateAmber
        )
        XCTAssertEqual(
            AliveAtmosphere.resolve(localHour: 6.5, isRaining: false, enabled: true, gate: baseline),
            .morningMist
        )
        XCTAssertEqual(
            AliveAtmosphere.resolve(localHour: 12.0, isRaining: false, enabled: true, gate: baseline),
            .none
        )
    }

    func testFailsClosedOnFlagOffReduceMotionOrBlockedGate() {
        // Flag off
        XCTAssertEqual(
            AliveAtmosphere.resolve(localHour: 17.0, isRaining: true, enabled: false, gate: baseline),
            .none
        )
        // Reduce motion
        XCTAssertEqual(
            AliveAtmosphere.resolve(
                localHour: 17.0, isRaining: true, enabled: true, gate: baseline, reduceMotion: true
            ),
            .none
        )
        // Missing gate
        XCTAssertEqual(
            AliveAtmosphere.resolve(localHour: 17.0, isRaining: true, enabled: true, gate: nil),
            .none
        )
        // Non-baseline, suppressed, heavy, quiet gates
        let blocked: [AliveAtmosphere.GateSnapshot] = [
            .init(state: "watch"),
            .init(state: "elevated"),
            .init(state: "acute"),
            .init(state: "post_crisis_deescalation"),
            .init(state: "none", suppressPlayfulSounds: true),
            .init(state: "none", suppressCelebrations: true),
            .init(state: "none", heavyCallSticky: true),
            .init(state: "none", sessionPlayfulness: "quiet"),
        ]
        for gate in blocked {
            XCTAssertFalse(gate.isAllowed)
            XCTAssertEqual(
                AliveAtmosphere.resolve(localHour: 17.0, isRaining: true, enabled: true, gate: gate),
                .none
            )
        }
    }

    func testApplyAtmosphereWritesAndClearsUniformsCleanly() {
        var u = AliveUniforms()
        u.applyAtmosphere(.rainShimmer, enabled: true, gate: baseline, reduceMotion: false)
        XCTAssertGreaterThan(u.atmosphere.w, 0.1)
        XCTAssertGreaterThan(u.ring.w, 0.1)

        // Reduce motion zeros both atmosphere and shimmer
        u.applyAtmosphere(.rainShimmer, enabled: true, gate: baseline, reduceMotion: true)
        XCTAssertEqual(u.atmosphere, .zero)
        XCTAssertEqual(u.ring.w, 0)

        // Flag off zeros both
        u.applyAtmosphere(.goldenHour, enabled: true, gate: baseline, reduceMotion: false)
        XCTAssertGreaterThan(u.atmosphere.w, 0.1)
        u.applyAtmosphere(.goldenHour, enabled: false, gate: baseline, reduceMotion: false)
        XCTAssertEqual(u.atmosphere, .zero)
        XCTAssertEqual(u.ring.w, 0)
    }

    func testMetalShaderCompilesAndRendersNeutralParityWhenFlagOff() throws {
        let renderer = try XCTUnwrap(AliveRenderer.shared, "AliveShader compiles cleanly on Metal")
        let ferni = linear(hex: "#4a6741")
        let ferniLight = linear(hex: "#6b8760")

        var neutral = AliveUniforms.settled(Face.of("neutral"), body: ferni, glow: ferniLight)
        neutral.light(dark: false, roomTop: linear(hex: "#faf8f5"), roomBottom: linear(hex: "#efe9e0"))
        neutral.frame(size: SIMD2(120, 120), radius: 30)

        var flagOff = neutral
        flagOff.applyAtmosphere(.goldenHour, enabled: false, gate: baseline, reduceMotion: false)

        var tinted = neutral
        tinted.applyAtmosphere(.goldenHour, enabled: true, gate: baseline, reduceMotion: false)

        let neutralBytes = try XCTUnwrap(renderer.image(neutral, width: 120, height: 120))
        let flagOffBytes = try XCTUnwrap(renderer.image(flagOff, width: 120, height: 120))
        let tintedBytes = try XCTUnwrap(renderer.image(tinted, width: 120, height: 120))

        XCTAssertEqual(neutralBytes, flagOffBytes, "flag-off output is byte-identical to neutral")
        XCTAssertNotEqual(neutralBytes, tintedBytes, "golden_hour adds a subtle atmospheric tint")
    }
}
