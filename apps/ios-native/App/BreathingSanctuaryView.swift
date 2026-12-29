import FerniDesign
import FerniKit
import SwiftUI

/// Tactile breathing sanctuary sheet (#5380) syncing visual rhythm with optional
/// CoreHaptics grounding waves routed through `CallFeedback` (`EmotionalHapticsGate` + `CoreHapticsPlayer`).
struct BreathingSanctuaryView: View {
    @State var pattern: BreathingPattern
    let isCrisisActive: @MainActor () -> Bool
    let playGroundingBreath: @MainActor (Bool) -> EmotionalHapticsDecision
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var phaseIndex = 0
    @State private var isRunning = true
    @State private var hapticsOptIn = false

    private var currentPhase: BreathingPattern.Phase {
        let phases = pattern.phases
        return phases[phaseIndex % phases.count]
    }

    private var hapticsToggleDisabled: Bool {
        isCrisisActive() || reduceMotion || !EmotionalHapticsFlag.isOn()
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
                    .disabled(hapticsToggleDisabled)
                    .onChange(of: reduceMotion) { _, reduced in
                        if reduced { hapticsOptIn = false }
                    }

                Button(isRunning ? "Pause" : "Resume") {
                    isRunning.toggle()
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
                    Button("Done") { dismiss() }
                }
            }
            .task(id: "\(pattern.rawValue)-\(isRunning)-\(hapticsOptIn)-\(reduceMotion)") {
                while isRunning && !Task.isCancelled {
                    let phase = currentPhase
                    let crisis = isCrisisActive()
                    if crisis && hapticsOptIn { hapticsOptIn = false }
                    if phase.kind == .inhale && hapticsOptIn && !reduceMotion && !crisis {
                        _ = playGroundingBreath(true)
                    }
                    try? await Task.sleep(for: .seconds(phase.seconds))
                    guard isRunning && !Task.isCancelled else { break }
                    phaseIndex = (phaseIndex + 1) % pattern.phases.count
                }
            }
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
