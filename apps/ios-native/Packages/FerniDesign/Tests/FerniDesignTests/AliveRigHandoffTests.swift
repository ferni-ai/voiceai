import FerniDesign
import XCTest

@MainActor
final class AliveRigHandoffTests: XCTestCase {
    /// #2868 item 18: a second handoff arriving while the first is in flight must queue, not drop.
    func testSecondHandoffMidFlightQueuesAndLandsOnFinalPersona() {
        let rig = AliveRig(persona: .ferni, seed: 42)
        _ = rig.frame(at: 0)
        rig.handOff(to: .maya)
        // Step partway through Ferni -> Maya, then request Maya -> Peter mid-flight.
        _ = rig.frame(at: 0.8)
        rig.handOff(to: .peter)

        var t = 0.8
        while t < 8.0 {
            t += 1.0 / 30.0
            _ = rig.frame(at: t)
        }
        XCTAssertEqual(rig.persona, .peter, "Ferni -> Maya -> Peter must land on Peter, not drop the second handoff")
    }

    /// #2868 item 19: Reduce Motion must scale down the handoff slide travel and scale shrink.
    func testReduceMotionScalesDownHandoffStageTravelAndShrink() {
        func measure(reduceMotion: Bool) -> (maxTravel: Float, minScale: Float) {
            let rig = AliveRig(persona: .ferni, seed: 7)
            rig.reduceMotion = reduceMotion
            _ = rig.frame(at: 0)
            rig.handOff(to: .maya)

            var maxTravel: Float = 0
            var minScale: Float = 1
            var t = 0.0
            while t < 4.0 {
                t += 1.0 / 30.0
                let u = rig.frame(at: t)
                maxTravel = max(maxTravel, abs(u.pos.x))
                minScale = min(minScale, u.bg0.w)
            }
            return (maxTravel, minScale)
        }

        let normal = measure(reduceMotion: false)
        let reduced = measure(reduceMotion: true)
        XCTAssertGreaterThan(normal.maxTravel, 0.5)
        XCTAssertLessThan(reduced.maxTravel, normal.maxTravel * 0.55, "Reduce Motion must cut handoff horizontal travel")
        XCTAssertGreaterThan(reduced.minScale, 0.7, "Reduce Motion must keep handoff scale gentle")
    }
}
