import Foundation
#if canImport(CoreMotion) && os(iOS)
import CoreMotion
#endif

/// Discrete, privacy-safe head gesture cue sent over `ferni.audio_telemetry`.
/// Raw IMU / quaternion streams never leave the device.
public enum HeadGestureCue: String, Sendable, Equatable, Codable {
    case neutral
    /// Silent agreement / active listening ("keep going, I'm tracking you").
    case nod
    /// Silent disagreement / gentle interrupt cue while Ferni speaks.
    case shake
    /// Caller turned head >= 35 deg away (strong side-talk / room-aside indicator).
    case turnedAway = "turned_away"
    /// Sustained head tilt during a pause (thinking hold, do not cut in).
    case tiltThinking = "tilt_thinking"
}

/// One attitude sample from AirPods / Beats 6-DOF IMU (radians).
public struct HeadMotionSample: Sendable, Equatable {
    public let pitchRad: Double
    public let yawRad: Double
    public let rollRad: Double
    public let timestampSec: Double

    public init(pitchRad: Double, yawRad: Double, rollRad: Double, timestampSec: Double) {
        self.pitchRad = pitchRad
        self.yawRad = yawRad
        self.rollRad = rollRad
        self.timestampSec = timestampSec
    }
}

public struct HeadMotionReading: Sendable, Equatable {
    public let gesture: HeadGestureCue
    /// Quantized head yaw relative to the caller's rolling forward baseline (degrees).
    public let relativeYawDeg: Int
    /// Confidence in the detected gesture (0...1).
    public let confidence: Double
}

/// Real-time 6-DOF head-gesture classifier for AirPods Pro / Max / Beats Fit Pro.
/// Zero external dependencies; runs purely on attitude samples so unit tests work on macOS & iOS.
public struct HeadMotionDetector: Sendable {
    private static let windowSec: Double = 0.90
    private static let nodMinSwingRad: Double = 0.14   // ~8 deg peak-to-peak pitch
    private static let shakeMinSwingRad: Double = 0.18 // ~10 deg peak-to-peak yaw
    private static let turnAwayRad: Double = 0.61      // ~35 deg sustained yaw deflection
    private static let tiltRad: Double = 0.22          // ~12.5 deg sustained roll

    private var samples: [HeadMotionSample] = []
    private var baselineYawRad: Double?
    private var turnAwayStartSec: Double?
    private var tiltStartSec: Double?

    public init() {}

    public mutating func reset() {
        samples.removeAll()
        baselineYawRad = nil
        turnAwayStartSec = nil
        tiltStartSec = nil
    }

    public mutating func ingest(_ sample: HeadMotionSample) -> HeadMotionReading {
        if baselineYawRad == nil {
            baselineYawRad = sample.yawRad
        }
        samples.append(sample)
        let cutoff = sample.timestampSec - Self.windowSec
        samples.removeAll { $0.timestampSec < cutoff }

        let baseYaw = baselineYawRad ?? sample.yawRad
        let relYaw = Self.wrapAngle(sample.yawRad - baseYaw)
        let absRelYaw = abs(relYaw)

        // Gently adapt forward baseline only when looking roughly forward (< 22 deg)
        if absRelYaw < 0.38 {
            baselineYawRad = Self.wrapAngle(baseYaw + 0.02 * relYaw)
        }

        let yawDeg = Int((relYaw * 180.0 / .pi).rounded())

        // 1. Check sustained turned-away (>= 35 deg for >= 180 ms)
        if absRelYaw >= Self.turnAwayRad {
            if turnAwayStartSec == nil { turnAwayStartSec = sample.timestampSec }
            if let start = turnAwayStartSec, sample.timestampSec - start >= 0.18 {
                return HeadMotionReading(
                    gesture: .turnedAway,
                    relativeYawDeg: yawDeg,
                    confidence: min(0.98, 0.70 + (absRelYaw - Self.turnAwayRad) * 0.6)
                )
            }
        } else {
            turnAwayStartSec = nil
        }

        // 2. Check rhythmic oscillation (nod on pitch vs shake on yaw)
        let pitchOsc = Self.oscillationScore(samples.map(\.pitchRad), minSwing: Self.nodMinSwingRad)
        let yawOsc = Self.oscillationScore(samples.map(\.yawRad), minSwing: Self.shakeMinSwingRad)

        if yawOsc.reversals >= 2 && yawOsc.swing >= Self.shakeMinSwingRad && yawOsc.swing > pitchOsc.swing * 1.15 {
            return HeadMotionReading(
                gesture: .shake,
                relativeYawDeg: yawDeg,
                confidence: min(0.96, 0.60 + yawOsc.swing * 0.9)
            )
        }

        if pitchOsc.reversals >= 2 && pitchOsc.swing >= Self.nodMinSwingRad && pitchOsc.swing > yawOsc.swing * 1.15 {
            return HeadMotionReading(
                gesture: .nod,
                relativeYawDeg: yawDeg,
                confidence: min(0.96, 0.60 + pitchOsc.swing * 1.0)
            )
        }

        // 3. Check sustained thinking head tilt (roll >= 12.5 deg for >= 300 ms)
        if abs(sample.rollRad) >= Self.tiltRad {
            if tiltStartSec == nil { tiltStartSec = sample.timestampSec }
            if let start = tiltStartSec, sample.timestampSec - start >= 0.30 {
                return HeadMotionReading(
                    gesture: .tiltThinking,
                    relativeYawDeg: yawDeg,
                    confidence: 0.78
                )
            }
        } else {
            tiltStartSec = nil
        }

        return HeadMotionReading(gesture: .neutral, relativeYawDeg: yawDeg, confidence: 0.0)
    }

    private static func wrapAngle(_ rad: Double) -> Double {
        var a = rad
        while a > .pi { a -= 2.0 * .pi }
        while a < -.pi { a += 2.0 * .pi }
        return a
    }

    private static func oscillationScore(_ values: [Double], minSwing: Double) -> (reversals: Int, swing: Double) {
        guard values.count >= 4 else { return (0, 0) }
        var minV = values[0]
        var maxV = values[0]
        for v in values {
            if v < minV { minV = v }
            if v > maxV { maxV = v }
        }
        let swing = maxV - minV
        if swing < minSwing { return (0, swing) }

        // Count sign flips across meaningful velocity steps (filtered against micro-jitter)
        let stepThreshold = minSwing * 0.22
        var lastDir = 0
        var anchor = values[0]
        var reversals = 0

        for v in values.dropFirst() {
            let delta = v - anchor
            if abs(delta) >= stepThreshold {
                let dir = delta > 0 ? 1 : -1
                if lastDir != 0 && dir != lastDir {
                    reversals += 1
                }
                lastDir = dir
                anchor = v
            }
        }
        return (reversals, swing)
    }
}

#if canImport(CoreMotion) && os(iOS)
/// Live iOS bridge around Apple's `CMHeadphoneMotionManager` (AirPods Pro / Max / Beats).
public final class HeadphoneMotionMonitor: @unchecked Sendable {
    private let manager = CMHeadphoneMotionManager()
    private let queue: OperationQueue = {
        let q = OperationQueue()
        q.name = "com.ferni.headphone-motion"
        q.maxConcurrentOperationCount = 1
        return q
    }()
    private var detector = HeadMotionDetector()

    public init() {}

    public var isAvailable: Bool { manager.isDeviceMotionAvailable }

    public func start(onReading: @escaping @Sendable (HeadMotionReading) -> Void) {
        guard manager.isDeviceMotionAvailable, !manager.isDeviceMotionActive else { return }
        detector.reset()
        manager.startDeviceMotionUpdates(to: queue) { [weak self] motion, _ in
            guard let self, let motion else { return }
            let att = motion.attitude
            let reading = self.detector.ingest(
                HeadMotionSample(
                    pitchRad: att.pitch,
                    yawRad: att.yaw,
                    rollRad: att.roll,
                    timestampSec: motion.timestamp
                )
            )
            onReading(reading)
        }
    }

    public func stop() {
        manager.stopDeviceMotionUpdates()
        detector.reset()
    }
}
#endif
