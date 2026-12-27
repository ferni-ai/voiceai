@preconcurrency import AVFoundation
import Foundation
import os

/// Calm, zero-asset procedural ambient soundscapes for quiet moments (#5383).
/// Strictly fail-closed when the feature flag is off, during crisis, during a live voice call,
/// or when the app is not in the foreground.
public enum AmbientSoundscape: String, CaseIterable, Identifiable, Sendable {
    case warmRain
    case hearth
    case forestBreeze

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .warmRain: "Warm Rain"
        case .hearth: "Hearth"
        case .forestBreeze: "Forest Breeze"
        }
    }

    public var subtitle: String {
        switch self {
        case .warmRain: "Soft steady rainfall"
        case .hearth: "Quiet fireplace warmth"
        case .forestBreeze: "Gentle evening wind"
        }
    }

    public var systemImage: String {
        switch self {
        case .warmRain: "cloud.drizzle"
        case .hearth: "flame"
        case .forestBreeze: "wind"
        }
    }
}

/// Pure policy governing when ambient soundscapes may run and safe volume bounds.
public enum SoundscapePolicy {
    public static let maxVolume: Float = 0.35
    public static let defaultVolume: Float = 0.22

    public static func canPlay(
        enabled: Bool,
        isCrisis: Bool,
        inCall: Bool,
        isActiveScene: Bool = true
    ) -> Bool {
        enabled && !isCrisis && !inCall && isActiveScene
    }

    public static func clampedVolume(_ requested: Float) -> Float {
        guard requested.isFinite else { return 0 }
        return min(max(requested, 0), maxVolume)
    }
}

/// Pure, deterministic, allocation-free procedural audio synthesizer for ambient soundscapes.
/// Safe to execute on CoreAudio's real-time render thread and unit-testable without audio hardware.
public struct SoundscapeSynthesizer: Sendable {
    private var rng: UInt64
    private var pinkB0: Float = 0
    private var pinkB1: Float = 0
    private var pinkB2: Float = 0
    private var brownState: Float = 0
    private var lpState: Float = 0
    private var lfoPhase: Double = 0
    private var crackleEnv: Float = 0
    private var fadeGain: Float = 0

    public init(seed: UInt64 = 0x5EED_FE71_0001) {
        self.rng = seed == 0 ? 1 : seed
    }

    public mutating func reset() {
        pinkB0 = 0
        pinkB1 = 0
        pinkB2 = 0
        brownState = 0
        lpState = 0
        lfoPhase = 0
        crackleEnv = 0
        fadeGain = 0
    }

    /// Generates one mono PCM sample in `[-1.0, 1.0]` scaled by `targetVolume` (clamped `<= 0.35`).
    public mutating func nextSample(
        kind: AmbientSoundscape,
        sampleRate: Double,
        targetVolume: Float
    ) -> Float {
        let rate = (sampleRate.isFinite && sampleRate >= 8_000) ? sampleRate : 44_100
        let safeVolume = SoundscapePolicy.clampedVolume(targetVolume)
        // Smooth ~250 ms fade envelope prevents clicks on start or volume changes.
        let rampStep = Float(1.0 / (rate * 0.25))
        if fadeGain < safeVolume {
            fadeGain = min(safeVolume, fadeGain + rampStep)
        } else if fadeGain > safeVolume {
            fadeGain = max(safeVolume, fadeGain - rampStep)
        }

        let white = nextWhite()
        // Lightweight 3-pole pink noise approximation (Paul Kellet coefficients).
        pinkB0 = 0.99765 * pinkB0 + white * 0.0990460
        pinkB1 = 0.96300 * pinkB1 + white * 0.2965164
        pinkB2 = 0.57000 * pinkB2 + white * 1.0526913
        let pink = (pinkB0 + pinkB1 + pinkB2 + white * 0.1848) * 0.14

        brownState = (brownState + 0.02 * white) / 1.02
        let brown = max(-1, min(1, brownState * 3.2))

        let raw: Float
        switch kind {
        case .warmRain:
            lpState += 0.18 * (pink - lpState)
            raw = lpState * 0.78 + white * 0.045
        case .hearth:
            lpState += 0.09 * (brown - lpState)
            // Occasional soft ember crackle (~6 triggers/sec on average, decaying over ~18 ms).
            if nextUnit() < (6.0 / rate) {
                crackleEnv = 0.32 + 0.25 * Float(nextUnit())
            }
            crackleEnv *= Float(exp(-1.0 / (rate * 0.018)))
            raw = lpState * 0.72 + white * crackleEnv * 0.35
        case .forestBreeze:
            lfoPhase += (2.0 * Double.pi * 0.14) / rate
            if lfoPhase >= 2.0 * Double.pi { lfoPhase -= 2.0 * Double.pi }
            let swell = Float(0.55 + 0.45 * sin(lfoPhase))
            lpState += (0.06 + 0.08 * swell) * (pink - lpState)
            raw = lpState * (0.65 + 0.35 * swell)
        }

        let scaled = raw * fadeGain
        guard scaled.isFinite else { return 0 }
        return max(-1.0, min(1.0, scaled))
    }

    private mutating func nextUInt64() -> UInt64 {
        var x = rng
        x ^= x >> 12
        x ^= x << 25
        x ^= x >> 27
        rng = x
        return x &* 2_685_821_657_736_338_717
    }

    private mutating func nextUnit() -> Double {
        Double(nextUInt64() >> 11) * (1.0 / Double(1 << 53))
    }

    private mutating func nextWhite() -> Float {
        Float(nextUnit() * 2.0 - 1.0)
    }
}

private struct RenderParams: Sendable {
    var kind: AmbientSoundscape = .warmRain
    var volume: Float = 0
}

/// Render-thread-owned wrapper so `AVAudioSourceNode`'s `@Sendable` render block
/// never captures a mutable local `var` under Swift 6 strict concurrency.
private final class RenderSynthBox: @unchecked Sendable {
    var synth = SoundscapeSynthesizer()
}

/// Synchronized audio box so `AVAudioEngine` teardown is safe from `deinit` under Swift 6.
private final class SoundscapeAudioBox: @unchecked Sendable {
    private let stateLock = OSAllocatedUnfairLock<RenderParams>(initialState: RenderParams())
    private let engineLock = NSLock()
    private var engine: AVAudioEngine?
    private var sourceNode: AVAudioSourceNode?
    private var didActivateSession = false

    deinit {
        stop()
    }

    func start(kind: AmbientSoundscape, volume: Float) -> Bool {
        let clamped = SoundscapePolicy.clampedVolume(volume)
        stateLock.withLock {
            $0.kind = kind
            $0.volume = clamped
        }

        engineLock.lock()
        defer { engineLock.unlock() }

        if let existing = engine, existing.isRunning {
            return true
        }

        do {
            // Reset mode to `.default` (clearing any `.voiceChat` left by a prior voice call)
            // and use `.ambient` so the Silent switch is respected and live calls are never fought.
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
            try session.setActive(true)
            didActivateSession = true

            let audioEngine = AVAudioEngine()
            let outputFormat = audioEngine.outputNode.outputFormat(forBus: 0)
            let sampleRate = outputFormat.sampleRate > 0 ? outputFormat.sampleRate : 44_100
            let channelCount = max(1, min(Int(outputFormat.channelCount), 2))
            guard let format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: AVAudioChannelCount(channelCount)) else {
                stopLocked()
                return false
            }

            let lock = stateLock
            let synthBox = RenderSynthBox()
            let node = AVAudioSourceNode(format: format) { _, _, frameCount, audioBufferList -> OSStatus in
                let params = lock.withLock { $0 }
                let buffers = UnsafeMutableAudioBufferListPointer(audioBufferList)
                for frame in 0..<Int(frameCount) {
                    let sample = synthBox.synth.nextSample(
                        kind: params.kind,
                        sampleRate: sampleRate,
                        targetVolume: params.volume
                    )
                    for buffer in buffers {
                        guard let ptr = buffer.mData?.assumingMemoryBound(to: Float.self) else { continue }
                        ptr[frame] = sample
                    }
                }
                return noErr
            }

            audioEngine.attach(node)
            audioEngine.connect(node, to: audioEngine.mainMixerNode, format: format)
            try audioEngine.start()
            engine = audioEngine
            sourceNode = node
            return true
        } catch {
            stopLocked()
            return false
        }
    }

    func setVolume(_ volume: Float) {
        let clamped = SoundscapePolicy.clampedVolume(volume)
        stateLock.withLock { $0.volume = clamped }
    }

    func stop() {
        engineLock.lock()
        defer { engineLock.unlock() }
        stopLocked()
    }

    private func stopLocked() {
        stateLock.withLock { $0.volume = 0 }
        if let engine {
            engine.stop()
            if let sourceNode {
                engine.detach(sourceNode)
            }
        }
        sourceNode = nil
        engine = nil
        if didActivateSession {
            didActivateSession = false
            let session = AVAudioSession.sharedInstance()
            // Only deactivate if our ambient category is still active; never deactivate a live voice call.
            if session.category == .ambient {
                try? session.setActive(false, options: [.notifyOthersOnDeactivation])
            }
        }
    }
}

/// Main-actor controller for ambient soundscapes inside `PlayArcadeView`.
@MainActor
@Observable
public final class AmbientSoundscapePlayer {
    public private(set) var activeSoundscape: AmbientSoundscape?
    public var volume: Float = SoundscapePolicy.defaultVolume {
        didSet {
            let clamped = SoundscapePolicy.clampedVolume(volume)
            if clamped != volume { volume = clamped }
            if activeSoundscape != nil {
                audioBox.setVolume(clamped)
            }
        }
    }

    @ObservationIgnored private let audioBox = SoundscapeAudioBox()

    public init() {}

    public func toggle(
        _ kind: AmbientSoundscape,
        enabled: Bool,
        isCrisis: Bool,
        inCall: Bool,
        isActiveScene: Bool = true
    ) {
        guard SoundscapePolicy.canPlay(enabled: enabled, isCrisis: isCrisis, inCall: inCall, isActiveScene: isActiveScene) else {
            stop()
            return
        }
        if activeSoundscape == kind {
            stop()
            return
        }
        if audioBox.start(kind: kind, volume: volume) {
            activeSoundscape = kind
        } else {
            activeSoundscape = nil
        }
    }

    /// Tears down the audio engine on audio interruptions (`.began`), route/configuration changes,
    /// or media services resets so UI state never drifts from CoreAudio hardware state.
    public func handleInterruptionNotification(_ notification: Notification) {
        guard activeSoundscape != nil else { return }
        if notification.name == AVAudioSession.interruptionNotification {
            let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard raw == AVAudioSession.InterruptionType.began.rawValue else { return }
        }
        stop()
    }

    public func stop() {
        audioBox.stop()
        activeSoundscape = nil
    }
}
