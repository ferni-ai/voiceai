import simd

/// Subtle weather and circadian backdrop atmospheres for `AliveShader`.
/// Defaults to `.none` (flag-off parity), and fails closed to `.none` on any
/// non-baseline/suppressed/heavy/quiet gate snapshot or when Reduce Motion is enabled.
public enum AliveAtmosphere: String, Equatable, Sendable, CaseIterable {
    case none = "none"
    case goldenHour = "golden_hour"
    case rainShimmer = "rain_shimmer"
    case lateAmber = "late_amber"
    case morningMist = "morning_mist"

    /// Pure structural gate snapshot matching `PlayfulGateSnapshot`.
    /// Missing or non-`"none"` state fails closed.
    public struct GateSnapshot: Equatable, Sendable {
        public var state: String
        public var suppressPlayfulSounds: Bool
        public var suppressCelebrations: Bool
        public var heavyCallSticky: Bool
        public var sessionPlayfulness: String

        public init(
            state: String = "unknown",
            suppressPlayfulSounds: Bool = false,
            suppressCelebrations: Bool = false,
            heavyCallSticky: Bool = false,
            sessionPlayfulness: String = "subtle"
        ) {
            self.state = state
            self.suppressPlayfulSounds = suppressPlayfulSounds
            self.suppressCelebrations = suppressCelebrations
            self.heavyCallSticky = heavyCallSticky
            self.sessionPlayfulness = sessionPlayfulness
        }

        private static let allowedPlayfulness: Set<String> = ["subtle", "lively", "unfiltered"]

        public var isAllowed: Bool {
            state == "none"
                && !suppressPlayfulSounds
                && !suppressCelebrations
                && !heavyCallSticky
                && Self.allowedPlayfulness.contains(sessionPlayfulness)
        }
    }

    /// Resolve a weather or circadian atmosphere from caller local time and rain status.
    /// Always returns `.none` when disabled, when `gate` fails closed, or under Reduce Motion.
    public static func resolve(
        localHour: Double?,
        isRaining: Bool = false,
        enabled: Bool,
        gate: GateSnapshot?,
        reduceMotion: Bool = false
    ) -> AliveAtmosphere {
        guard enabled, !reduceMotion, let gate, gate.isAllowed else { return .none }
        if isRaining { return .rainShimmer }
        guard let hour = localHour, hour.isFinite, hour >= 0, hour < 24 else { return .none }
        if hour >= 16.5 && hour < 18.5 { return .goldenHour }
        if hour >= 22.0 || hour < 4.0 { return .lateAmber }
        if hour >= 5.0 && hour < 8.0 { return .morningMist }
        return .none
    }

    /// Linear RGB tint, strength (`0...1`), and rain-refraction shimmer amplitude (`0...1`).
    public var shaderParameters: (tint: SIMD3<Float>, strength: Float, shimmer: Float) {
        switch self {
        case .none:
            return (.zero, 0, 0)
        case .goldenHour:
            return (linear(hex: "#d8a25e"), 0.52, 0)
        case .rainShimmer:
            return (linear(hex: "#7f9aa3"), 0.48, 0.35)
        case .lateAmber:
            return (linear(hex: "#c98c4a"), 0.46, 0)
        case .morningMist:
            return (linear(hex: "#a8bfa0"), 0.44, 0)
        }
    }
}

public extension AliveUniforms {
    /// Applies a weather/circadian atmosphere uniform to `self`, failing closed to neutral
    /// whenever the flag is off, `gate` blocks playfulness, or `reduceMotion` is enabled.
    mutating func applyAtmosphere(
        _ atmosphere: AliveAtmosphere,
        enabled: Bool,
        gate: AliveAtmosphere.GateSnapshot?,
        reduceMotion: Bool = false
    ) {
        guard enabled, !reduceMotion, let gate, gate.isAllowed, atmosphere != .none else {
            self.atmosphere = SIMD4<Float>(0, 0, 0, 0)
            self.ring.w = 0
            return
        }
        let params = atmosphere.shaderParameters
        self.atmosphere = SIMD4<Float>(params.tint.x, params.tint.y, params.tint.z, params.strength)
        self.ring.w = params.shimmer
    }
}
