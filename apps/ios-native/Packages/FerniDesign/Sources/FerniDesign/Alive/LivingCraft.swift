import Foundation
import Observation
import simd
import SwiftUI
#if canImport(CoreMotion) && !os(watchOS)
import CoreMotion
#endif

/// Feature flag for Pixar-grade living presence craft (`IOS_LIVING_CRAFT`, default off).
/// Reads `FerniLivingCraft` from Info.plist so 1.0 builds remain byte-identical when off.
public enum LivingCraftFlag: Sendable {
    public static let infoKey = "FerniLivingCraft"

    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// Pure, deterministic mapping from device gravity tilt into subtle eye-gaze lock
/// and gentle 3D head counter-parallax so Ferni stays naturally present in your hand.
public struct TiltParallaxGaze: Equatable, Sendable {
    public let gazeOffset: SIMD2<Float>
    public let headLean: SIMD3<Float> // roll, pitch, yaw

    public static let zero = TiltParallaxGaze(gazeOffset: .zero, headLean: .zero)
    public static let maxGazeX: Float = 0.26
    public static let maxGazeY: Float = 0.20
    public static let deadzone: Float = 0.035

    public init(gazeOffset: SIMD2<Float>, headLean: SIMD3<Float>) {
        self.gazeOffset = gazeOffset
        self.headLean = headLean
    }

    /// Maps normalized gravity `(gx, gy)` (in `[-1, 1]`) into a gentle gaze + 3D lean offset.
    /// Non-finite inputs or inputs inside the micro-jitter deadzone resolve to `.zero`.
    public static func fromGravity(x: Double, y: Double, neutralY: Double = -0.55) -> TiltParallaxGaze {
        guard x.isFinite, y.isFinite, neutralY.isFinite else { return .zero }
        let rawX = Float(max(-1.0, min(1.0, x)))
        let rawY = Float(max(-1.0, min(1.0, y - neutralY)))
        let dx = applyDeadzone(rawX, threshold: deadzone)
        let dy = applyDeadzone(rawY, threshold: deadzone)
        // Eyes counter-track slight tilt so Ferni stays warmly locked on you.
        let gx = clamp(-dx * 0.48, -maxGazeX, maxGazeX)
        let gy = clamp(dy * 0.38, -maxGazeY, maxGazeY)
        let roll = clamp(dx * 0.055, -0.045, 0.045)
        let pitch = clamp(-dy * 0.045, -0.038, 0.038)
        let yaw = clamp(-dx * 0.065, -0.055, 0.055)
        return TiltParallaxGaze(gazeOffset: SIMD2(gx, gy), headLean: SIMD3(roll, pitch, yaw))
    }

    /// Exponentially smooths `current` toward `target` for organic Pixar motion without jitter.
    public static func smooth(from current: TiltParallaxGaze, to target: TiltParallaxGaze, alpha: Float = 0.14) -> TiltParallaxGaze {
        let a = clamp(alpha.isFinite ? alpha : 0.14, 0.01, 1.0)
        return TiltParallaxGaze(
            gazeOffset: current.gazeOffset + (target.gazeOffset - current.gazeOffset) * a,
            headLean: current.headLean + (target.headLean - current.headLean) * a
        )
    }

    private static func applyDeadzone(_ value: Float, threshold: Float) -> Float {
        if abs(value) <= threshold { return 0 }
        return value > 0 ? value - threshold : value + threshold
    }

    private static func clamp(_ v: Float, _ lo: Float, _ hi: Float) -> Float {
        min(max(v, lo), hi)
    }
}

/// Foreground-only gravity tracker for `TiltParallaxGaze`. Uses `CMMotionManager`
/// gravity vectors (zero privacy prompts, zero background work) and stops immediately
/// whenever paused, covered, throttled, in Reduce Motion, or suppressed.
@MainActor
@Observable
public final class DeviceTiltTracker {
    public private(set) var current: TiltParallaxGaze = .zero
    public var isActive: Bool { running }
    @ObservationIgnored private var running = false
    #if canImport(CoreMotion) && !os(watchOS)
    @ObservationIgnored private var manager: CMMotionManager?
    #endif

    public init() {}

    public func setActive(_ active: Bool) {
        if active {
            startIfNeeded()
        } else {
            stop()
        }
    }

    public func stop() {
        #if canImport(CoreMotion) && !os(watchOS)
        if running {
            manager?.stopDeviceMotionUpdates()
        }
        #endif
        running = false
        if current != .zero {
            current = .zero
        }
    }

    private func startIfNeeded() {
        guard !running else { return }
        #if canImport(CoreMotion) && !os(watchOS)
        let motionManager = manager ?? {
            let created = CMMotionManager()
            manager = created
            return created
        }()
        guard motionManager.isDeviceMotionAvailable else { return }
        running = true
        motionManager.deviceMotionUpdateInterval = 1.0 / 30.0
        motionManager.startDeviceMotionUpdates(to: .main) { [weak self] motion, _ in
            guard let motion else { return }
            let gx = motion.gravity.x
            let gy = motion.gravity.y
            Task { @MainActor [weak self] in
                guard let self, self.running else { return }
                let target = TiltParallaxGaze.fromGravity(x: gx, y: gy)
                self.current = TiltParallaxGaze.smooth(from: self.current, to: target)
            }
        }
        #endif
    }
}

public extension AliveUniforms {
    /// Layers Living Craft tilt-parallax eye gaze, gentle 3D head depth, and circadian
    /// `AliveAtmosphere` onto shader uniforms. Fails closed to untouched uniforms when
    /// disabled, suppressed (crisis/heavy), or under Reduce Motion.
    mutating func applyLivingPresence(
        tilt: TiltParallaxGaze,
        atmosphere: AliveAtmosphere,
        enabled: Bool,
        gate: AliveAtmosphere.GateSnapshot?,
        reduceMotion: Bool,
        isSuppressed: Bool
    ) {
        guard enabled, !reduceMotion, !isSuppressed, let gate, gate.isAllowed else {
            self.applyAtmosphere(.none, enabled: false, gate: nil, reduceMotion: reduceMotion)
            return
        }
        func clamp(_ v: Float, _ lo: Float, _ hi: Float) -> Float { min(max(v, lo), hi) }
        let dx = tilt.gazeOffset.x.isFinite ? tilt.gazeOffset.x : 0
        let dy = tilt.gazeOffset.y.isFinite ? tilt.gazeOffset.y : 0
        self.gaze = SIMD4<Float>(
            clamp(self.gaze.x + dx, -0.88, 0.88),
            clamp(self.gaze.y + dy, -0.72, 0.72),
            clamp(self.gaze.z + dx, -0.88, 0.88),
            clamp(self.gaze.w + dy, -0.72, 0.72)
        )
        let roll = tilt.headLean.x.isFinite ? tilt.headLean.x : 0
        let pitch = tilt.headLean.y.isFinite ? tilt.headLean.y : 0
        let yaw = tilt.headLean.z.isFinite ? tilt.headLean.z : 0
        self.lean = SIMD4<Float>(
            clamp(self.lean.x + roll, -0.22, 0.22),
            clamp(self.lean.y + pitch, -0.18, 0.18),
            clamp(self.lean.z + yaw, -0.22, 0.22),
            self.lean.w
        )
        self.applyAtmosphere(atmosphere, enabled: true, gate: gate, reduceMotion: false)
    }
}

/// Feather-soft dual-voice resonance aura behind Ferni's body during active calls
/// (`IOS_LIVING_CRAFT`, suppressed during crisis and Reduce Motion).
public struct VoiceResonanceAura: View {
    public struct Metrics: Equatable, Sendable {
        public let scale: CGFloat
        public let opacity: Double
        public let isListening: Bool
    }

    let persona: WindowPersona
    let voiceLevel: Float
    let personSpeaking: Bool
    let activity: AvatarActivity
    let enabled: Bool
    let reduceMotion: Bool
    let isSuppressed: Bool

    public init(
        persona: WindowPersona,
        voiceLevel: Float,
        personSpeaking: Bool,
        activity: AvatarActivity,
        enabled: Bool,
        reduceMotion: Bool,
        isSuppressed: Bool
    ) {
        self.persona = persona
        self.voiceLevel = voiceLevel
        self.personSpeaking = personSpeaking
        self.activity = activity
        self.enabled = enabled
        self.reduceMotion = reduceMotion
        self.isSuppressed = isSuppressed
    }

    nonisolated public static func metrics(
        voiceLevel: Float,
        personSpeaking: Bool,
        activity: AvatarActivity,
        enabled: Bool,
        reduceMotion: Bool,
        isSuppressed: Bool
    ) -> Metrics {
        guard enabled, !reduceMotion, !isSuppressed else {
            return Metrics(scale: 1.0, opacity: 0, isListening: false)
        }
        let level = CGFloat(voiceLevel.isFinite ? min(max(voiceLevel, 0), 1) : 0)
        if activity == .speaking {
            return Metrics(scale: 1.04 + level * 0.22, opacity: 0.12 + Double(level) * 0.20, isListening: false)
        }
        if personSpeaking && (activity == .listening || activity == .thinking) {
            return Metrics(scale: 0.96, opacity: 0.14, isListening: true)
        }
        return Metrics(scale: 1.0, opacity: 0, isListening: false)
    }

    public var body: some View {
        let m = Self.metrics(
            voiceLevel: voiceLevel,
            personSpeaking: personSpeaking,
            activity: activity,
            enabled: enabled,
            reduceMotion: reduceMotion,
            isSuppressed: isSuppressed
        )
        if m.opacity > 0.001 {
            Circle()
                .fill(
                    RadialGradient(
                        colors: [
                            persona.primaryColor.opacity(m.opacity),
                            persona.primaryColor.opacity(m.opacity * 0.35),
                            .clear,
                        ],
                        center: .center,
                        startRadius: 12,
                        endRadius: 140
                    )
                )
                .scaleEffect(m.scale)
                .animation(.easeOut(duration: 0.14), value: m)
                .accessibilityHidden(true)
                .allowsHitTesting(false)
        }
    }
}
