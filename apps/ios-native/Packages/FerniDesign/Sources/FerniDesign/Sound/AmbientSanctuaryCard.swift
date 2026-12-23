import AVFoundation
import SwiftUI
import UIKit

/// Calm Ambient Soundscape & Tactile Magnetic Breathing Pebble card (#5383).
/// Rendered inside `PlayArcadeView` only when `IOS_PLAY_DELIGHT` is on; fails closed and stops
/// audio automatically on crisis, live call start, backgrounding, or view dismissal.
public struct AmbientSanctuaryCard: View {
    public let enabled: Bool
    public let isCrisis: Bool
    public let inCall: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var player = AmbientSoundscapePlayer()
    @State private var pebbleOffset = CGSize.zero
    @State private var isHoldingPebble = false

    public init(enabled: Bool, isCrisis: Bool, inCall: Bool) {
        self.enabled = enabled
        self.isCrisis = isCrisis
        self.inCall = inCall
    }

    private var canRunAudio: Bool {
        SoundscapePolicy.canPlay(
            enabled: enabled,
            isCrisis: isCrisis,
            inCall: inCall,
            isActiveScene: scenePhase == .active
        )
    }

    public var body: some View {
        if enabled, !isCrisis {
            VStack(alignment: .leading, spacing: FerniSpace.pause) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Quiet soundscapes")
                            .font(FerniType.section)
                            .foregroundStyle(FerniColor.textPrimary)
                        Text(inCall ? "Paused while you're talking with Ferni." : "Soft procedural sound and a tactile grounding pebble.")
                            .font(FerniType.caption)
                            .foregroundStyle(FerniColor.textMuted)
                    }
                    Spacer()
                    if player.activeSoundscape != nil {
                        Button("Quiet") { player.stop() }
                            .font(FerniType.button)
                            .foregroundStyle(FerniColor.accent)
                            .accessibilityLabel("Stop soundscape")
                    }
                }

                HStack(spacing: FerniSpace.breath) {
                    ForEach(AmbientSoundscape.allCases) { kind in
                        let selected = player.activeSoundscape == kind
                        Button {
                            player.toggle(
                                kind,
                                enabled: enabled,
                                isCrisis: isCrisis,
                                inCall: inCall,
                                isActiveScene: scenePhase == .active
                            )
                        } label: {
                            VStack(spacing: 6) {
                                Image(systemName: kind.systemImage)
                                    .font(.title3)
                                Text(kind.title)
                                    .font(FerniType.caption)
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.85)
                            }
                            .foregroundStyle(selected ? FerniColor.onAccent : FerniColor.textPrimary)
                            .frame(maxWidth: .infinity, minHeight: 68)
                            .background(
                                RoundedRectangle(cornerRadius: FerniRadius.medium)
                                    .fill(selected ? FerniColor.accent : FerniColor.surface)
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: FerniRadius.medium)
                                    .stroke(selected ? FerniColor.accent : FerniColor.border)
                            )
                        }
                        .buttonStyle(.plain)
                        .disabled(inCall)
                        .accessibilityLabel(selected ? "Stop \(kind.title)" : "Play \(kind.title)")
                        .accessibilityHint(kind.subtitle)
                    }
                }

                if player.activeSoundscape != nil {
                    HStack(spacing: FerniSpace.breath) {
                        Image(systemName: "speaker.wave.1")
                            .font(.caption)
                            .foregroundStyle(FerniColor.textMuted)
                            .accessibilityHidden(true)
                        Slider(
                            value: Binding(
                                get: { Double(player.volume) },
                                set: { player.volume = Float($0) }
                            ),
                            in: 0.04...Double(SoundscapePolicy.maxVolume)
                        )
                        .tint(FerniColor.accent)
                        .accessibilityLabel("Soundscape volume")
                    }
                }

                magneticPebble
            }
            .padding(FerniSpace.rest)
            .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
            .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
            .onChange(of: canRunAudio) { _, allowed in
                if !allowed { player.stop() }
            }
            .onReceive(NotificationCenter.default.publisher(for: .AVAudioEngineConfigurationChange).receive(on: DispatchQueue.main)) { note in
                player.handleInterruptionNotification(note)
            }
            .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification).receive(on: DispatchQueue.main)) { note in
                player.handleInterruptionNotification(note)
            }
            .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.mediaServicesWereResetNotification).receive(on: DispatchQueue.main)) { note in
                player.handleInterruptionNotification(note)
            }
            .onDisappear { player.stop() }
        }
    }

    private var magneticPebble: some View {
        HStack(spacing: FerniSpace.pause) {
            Circle()
                .fill(
                    RadialGradient(
                        colors: [FerniColor.accent.opacity(isHoldingPebble ? 0.95 : 0.72), FerniColor.accent],
                        center: .topLeading,
                        startRadius: 4,
                        endRadius: 34
                    )
                )
                .frame(width: 52, height: 52)
                .overlay(
                    Circle()
                        .strokeBorder(FerniColor.onAccent.opacity(0.28), lineWidth: 1)
                )
                .scaleEffect(isHoldingPebble && !reduceMotion ? 1.12 : 1.0)
                .offset(reduceMotion ? .zero : pebbleOffset)
                .animation(reduceMotion ? nil : .spring(response: 0.36, dampingFraction: 0.62), value: isHoldingPebble)
                .animation(reduceMotion ? nil : .spring(response: 0.36, dampingFraction: 0.62), value: pebbleOffset)
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { value in
                            if !isHoldingPebble {
                                isHoldingPebble = true
                                if !reduceMotion, !isCrisis, !inCall {
                                    UIImpactFeedbackGenerator(style: .soft).impactOccurred()
                                }
                            }
                            if !reduceMotion {
                                let dx = max(-14, min(14, value.translation.width * 0.25))
                                let dy = max(-10, min(10, value.translation.height * 0.25))
                                pebbleOffset = CGSize(width: dx, height: dy)
                            }
                        }
                        .onEnded { _ in
                            isHoldingPebble = false
                            pebbleOffset = .zero
                            if !reduceMotion, !isCrisis, !inCall {
                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            }
                        }
                )
                .accessibilityElement()
                .accessibilityLabel("Grounding pebble")
                .accessibilityHint("Press and hold to take a slow breath, then release.")

            VStack(alignment: .leading, spacing: 2) {
                Text(isHoldingPebble ? "Breathe in slowly…" : "Magnetic pebble")
                    .font(FerniType.headline)
                    .foregroundStyle(FerniColor.textPrimary)
                Text(isHoldingPebble ? "Release whenever you're ready to exhale." : "Hold and gently roll the pebble to slow your breath.")
                    .font(FerniType.caption)
                    .foregroundStyle(FerniColor.textSecondary)
            }
            Spacer(minLength: 0)
        }
        .padding(.top, 4)
    }
}
