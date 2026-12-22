import Foundation

/// Second-order damped spring solver that translates live voice RMS amplitude
/// into organic living-presence scale modulation, synced with the `organic` spring
/// in `design-system/tokens/physics.json` (stiffness = 200, damping = 22, mass = 1.2).
///
/// Strictly clamps to calm neutral (`0`) whenever Reduce Motion or Crisis /
/// Suppression Hold is active.
public struct AudioEnvelopeSpring: Equatable, Sendable {
    public static let stiffness: Double = 200
    public static let damping: Double = 22
    public static let mass: Double = 1.2
    public static let maxScaleDelta: Double = 0.032
    public static let inhaleImpulseVelocity: Double = 0.24

    public private(set) var displacement: Double = 0
    public private(set) var velocity: Double = 0
    private var previousRms: Double = 0

    public init() {}

    /// Reset to calm neutral rest state.
    public mutating func reset() {
        displacement = 0
        velocity = 0
        previousRms = 0
    }

    /// Advance the damped spring by `dt` seconds given gated RMS `voiceLevel` (`0...1`).
    /// Returns the clamped scale delta in `[-maxScaleDelta, +maxScaleDelta]`.
    @discardableResult
    public mutating func step(
        voiceLevel: Double,
        dt: Double,
        isSpeaking: Bool,
        reduceMotion: Bool,
        isSuppressed: Bool
    ) -> Double {
        if reduceMotion || isSuppressed {
            reset()
            return 0
        }
        let clampedDt = min(0.05, max(0, dt))
        let rms = isSpeaking && voiceLevel.isFinite ? min(1, max(0, voiceLevel)) : 0
        let target = rms * Self.maxScaleDelta

        // Micro-inhale onset impulse on crisp speech attack
        if isSpeaking && rms - previousRms > 0.14 && rms > 0.25 {
            velocity += Self.inhaleImpulseVelocity * Self.maxScaleDelta
        }
        previousRms = rms

        // Semi-implicit Euler integration of m*x'' + d*x' + k*(x - target) = 0
        let accel = (-Self.stiffness * (displacement - target) - Self.damping * velocity) / Self.mass
        velocity += accel * clampedDt
        displacement += velocity * clampedDt
        displacement = min(Self.maxScaleDelta, max(-Self.maxScaleDelta, displacement))
        return displacement
    }
}
