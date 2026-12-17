import CoreHaptics
import FerniDesign
import FerniKit
import SwiftUI

/// Continuous CoreHaptics breathing engine that translates inhale / hold / exhale
/// phases into gentle organic tactile swells (suppressed on crisis, Reduce Motion, or opt-out).
@MainActor
final class BreathingHapticsPlayer {
    private var engine: CHHapticEngine?
    private var activePlayer: CHHapticPatternPlayer?

    func play(phase: BreathingPattern.Phase, hadCrisis: Bool, reduceMotion: Bool, userOptedIn: Bool) {
        guard BreathingPattern.allowsTactileHaptics(hadCrisis: hadCrisis, reduceMotion: reduceMotion, userOptedIn: userOptedIn),
              CHHapticEngine.capabilitiesForHardware().supportsHaptics else {
            stop()
            return
        }
        stopActivePlayer()
        do {
            let engine = try ensureEngine()
            let duration = TimeInterval(max(1, phase.seconds))
            let (startIntensity, endIntensity): (Float, Float) = switch phase.kind {
            case .inhale: (0.18, 0.58)
            case .hold: (0.28, 0.28)
            case .exhale: (0.52, 0.12)
            case .rest: (0.10, 0.10)
            }
            let event = CHHapticEvent(
                eventType: .hapticContinuous,
                parameters: [
                    CHHapticEventParameter(parameterID: .hapticIntensity, value: startIntensity),
                    CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.22),
                ],
                relativeTime: 0,
                duration: duration
            )
            let curve = CHHapticParameterCurve(
                parameterID: .hapticIntensityControl,
                controlPoints: [
                    .init(relativeTime: 0, value: startIntensity),
                    .init(relativeTime: duration, value: endIntensity),
                ],
                relativeTime: 0
            )
            let pattern = try CHHapticPattern(events: [event], parameterCurves: [curve])
            let player = try engine.makePlayer(with: pattern)
            activePlayer = player
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            // Haptics are optional delight; reset cached engine so future phases can recover cleanly.
            stop()
        }
    }

    func stop() {
        stopActivePlayer()
        engine?.stop(completionHandler: nil)
        engine = nil
    }

    private func stopActivePlayer() {
        try? activePlayer?.stop(atTime: CHHapticTimeImmediate)
        activePlayer = nil
    }

    private func ensureEngine() throws -> CHHapticEngine {
        if let engine { return engine }
        let created = try CHHapticEngine()
        created.isAutoShutdownEnabled = true
        created.stoppedHandler = { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.activePlayer = nil
                self?.engine = nil
            }
        }
        created.resetHandler = { [weak self] in
            Task { @MainActor [weak self] in
                self?.activePlayer = nil
                self?.engine = nil
            }
        }
        try created.start()
        engine = created
        return created
    }
}

/// Tactile breathing sanctuary sheet (#5380) syncing visual rhythm with optional CoreHaptics swells.
struct BreathingSanctuaryView: View {
    @State var pattern: BreathingPattern
    let isCrisisActive: @MainActor () -> Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var phaseIndex = 0
    @State private var isRunning = true
    @State private var hapticsOptIn = false
    @State private var haptics = BreathingHapticsPlayer()

    private var currentPhase: BreathingPattern.Phase {
        let phases = pattern.phases
        return phases[phaseIndex % phases.count]
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: FerniSpace.meditation) {
                Picker("Rhythm", selection: $pattern) {
                    ForEach(BreathingPattern.allCases) { item in
                        Text(item.title).tag(item)
                    }
                }
                .pickerStyle(.segmented)
                .onChange(of: pattern) { _, _ in
                    haptics.stop()
                    phaseIndex = 0
                }

                Spacer(minLength: 0)

                ZStack {
                    Circle()
                        .fill(FerniColor.accent.opacity(0.16))
                        .frame(width: 220, height: 220)
                        .scaleEffect(orbScale)
                        .animation(reduceMotion ? nil : .easeInOut(duration: Double(currentPhase.seconds)), value: phaseIndex)
                    VStack(spacing: FerniSpace.breath) {
                        Text(currentPhase.cue)
                            .font(FerniType.greeting)
                            .foregroundStyle(FerniColor.textPrimary)
                        Text(pattern.subtitle)
                            .font(FerniType.caption)
                            .foregroundStyle(FerniColor.textSecondary)
                    }
                }
                .accessibilityElement(children: .combine)

                Spacer(minLength: 0)

                Toggle("Gentle tactile pulse", isOn: $hapticsOptIn)
                    .tint(FerniColor.accent)
                    .disabled(isCrisisActive() || reduceMotion)
                    .onChange(of: hapticsOptIn) { _, on in
                        if !on { haptics.stop() }
                    }
                    .onChange(of: reduceMotion) { _, reduced in
                        if reduced {
                            hapticsOptIn = false
                            haptics.stop()
                        }
                    }

                Button(isRunning ? "Pause" : "Resume") {
                    isRunning.toggle()
                    if !isRunning { haptics.stop() }
                }
                .font(FerniType.button)
                .tint(FerniColor.accent)
                .frame(minHeight: 44)
            }
            .padding(FerniSpace.rest)
            .background(FerniColor.background)
            .navigationTitle("Breathe with Ferni")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { haptics.stop(); dismiss() }
                }
            }
            .task(id: "\(pattern.rawValue)-\(isRunning)-\(hapticsOptIn)-\(reduceMotion)") {
                while isRunning && !Task.isCancelled {
                    let phase = currentPhase
                    let crisis = isCrisisActive()
                    if crisis && hapticsOptIn { hapticsOptIn = false }
                    haptics.play(phase: phase, hadCrisis: crisis, reduceMotion: reduceMotion, userOptedIn: hapticsOptIn)
                    try? await Task.sleep(for: .seconds(phase.seconds))
                    guard isRunning && !Task.isCancelled else { break }
                    phaseIndex = (phaseIndex + 1) % pattern.phases.count
                }
            }
            .onDisappear { haptics.stop() }
        }
    }

    private var orbScale: CGFloat {
        if reduceMotion { return 1.0 }
        switch currentPhase.kind {
        case .inhale, .hold: return 1.12
        case .exhale, .rest: return 0.86
        }
    }
}
