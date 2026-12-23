import Foundation

/// Mirror of `IOS_AUDIO_ENVELOPE_SPRING` (off by default). Reads the
/// `FerniAudioEnvelopeSpring` Info.plist key, the same way `LivingCraftFlag` does.
public enum AudioEnvelopeSpringFlag: Sendable {
    public static let infoKey = "FerniAudioEnvelopeSpring"

    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// Avatar voice presence driven by the live speech level: three damped springs
/// (scale, glow, inhale) with unit mass, stepped by semi-implicit Euler at a fixed
/// substep. `AliveRig` adds `scaleDelta` on top of the face's scale; it does not
/// draw `glow` or `inhale`.
///
/// The constants are `physics.audioEnvelope` in `design-system/tokens/physics.json`;
/// `AudioEnvelopeSpringTests` fails if they drift.
///
/// Reduce Motion and the crisis/suppression hold return it to rest at once and
/// report exactly zero.
public struct AudioEnvelopeSpring: Equatable, Sendable {
    public static let scaleStiffness: Double = 220
    public static let scaleDamping: Double = 26
    public static let glowStiffness: Double = 140
    public static let glowDamping: Double = 22
    public static let inhaleStiffness: Double = 180
    public static let inhaleDamping: Double = 24
    public static let maxScaleDelta: Double = 0.032
    public static let inhaleImpulseVelocity: Double = 0.24
    public static let substepSeconds: Double = 1.0 / 120.0
    public static let maxDtSeconds: Double = 0.05
    public static let settleEpsilon: Double = 0.0005

    /// One frame's output. `scaleDelta` is added to the avatar's scale.
    public struct Snapshot: Equatable, Sendable {
        public let scaleDelta: Double
        public let glow: Double
        public let inhale: Double
        public let settled: Bool
    }

    struct Channel: Equatable, Sendable {
        let stiffness: Double
        let damping: Double
        var position = 0.0
        var velocity = 0.0
        var target = 0.0

        mutating func step(_ h: Double) {
            let accel = -stiffness * (position - target) - damping * velocity
            velocity += accel * h
            position += velocity * h
        }

        var settled: Bool {
            abs(position - target) < AudioEnvelopeSpring.settleEpsilon
                && abs(velocity) < AudioEnvelopeSpring.settleEpsilon
        }

        mutating func rest() {
            position = 0
            velocity = 0
            target = 0
        }
    }

    private var scale = Channel(stiffness: scaleStiffness, damping: scaleDamping)
    private var glow = Channel(stiffness: glowStiffness, damping: glowDamping)
    private var inhale = Channel(stiffness: inhaleStiffness, damping: inhaleDamping)
    private var speaking = false

    public init() {}

    /// Back to calm neutral: every spring at rest, not speaking.
    public mutating func reset() {
        scale.rest()
        glow.rest()
        inhale.rest()
        speaking = false
    }

    /// Advance by `dt` seconds with the live `voiceLevel` (`0...1`; anything else counts as 0).
    /// The inhale kicks once when speaking starts; when speaking stops every spring settles to 0.
    @discardableResult
    public mutating func step(
        voiceLevel: Double,
        dt: Double,
        isSpeaking: Bool,
        reduceMotion: Bool,
        isSuppressed: Bool
    ) -> Snapshot {
        if reduceMotion || isSuppressed {
            reset()
            return snapshot
        }
        if isSpeaking != speaking {
            speaking = isSpeaking
            if isSpeaking { inhale.velocity += Self.inhaleImpulseVelocity }
        }
        let level = speaking && voiceLevel.isFinite ? min(1, max(0, voiceLevel)) : 0
        scale.target = level * Self.maxScaleDelta
        glow.target = level

        var remaining = dt.isFinite ? min(Self.maxDtSeconds, max(0, dt)) : 0
        while remaining > 0 {
            let h = min(Self.substepSeconds, remaining)
            scale.step(h)
            glow.step(h)
            inhale.step(h)
            remaining -= h
        }
        return snapshot
    }

    public var snapshot: Snapshot {
        Snapshot(
            scaleDelta: min(Self.maxScaleDelta, max(-Self.maxScaleDelta, scale.position)),
            glow: min(1, max(0, glow.position)),
            inhale: min(1, max(0, inhale.position)),
            settled: scale.settled && glow.settled && inhale.settled
        )
    }
}
