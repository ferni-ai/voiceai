import FerniDesign
import FerniKit
import FerniVoice
import PhotosUI
import SwiftUI
import UIKit

/// Ferni's face. While Ferni talks, a tap (or VoiceOver's "Interrupt") asks
/// Ferni to stop; that is the avatar's only gesture.
struct CallAvatar: View {
    let call: CallSession
    /// A sheet or cover hides Ferni, so the avatar stops drawing.
    var covered = false
    /// Bumped when the person comes back after a long time away: Ferni wakes.
    var wake = 0
    /// What the body asks for (a touch's haptic).
    var onCue: ((KeyedCue) -> Void)?

    var body: some View {
        let avatar = call.avatar
        let speaking = avatar.pose == .speaking
        let crisis = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        AvatarView(
            persona: WindowPersona(personaId: avatar.personaID),
            expression: avatar.expression,
            activity: Self.activity(avatar.pose),
            name: PersonaRegistry.get(avatar.personaID).name,
            covered: covered,
            wake: wake,
            personSpeaking: call.isUserSpeaking,
            crisisSuppressed: crisis,
            level: { [level = call.agentLevel] in level.level },
            onCue: onCue,
            isSuppressed: { CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis },
            livingCraftEnabled: LivingCraftFlag.isOn(),
            playDelightEnabled: FocusFilterPostureStore().playfulCuesAllowed(
                playDelightEnabled: PlayArcadeFlag.isOn(),
                hadCrisis: crisis
            ),
            musicBpm: avatar.musicBpm,
            guestReaction: avatar.guestReaction,
            guestReactionSequence: avatar.guestReactionSequence,
            isRaining: avatar.isRaining
        )
        // AvatarView's own shape (Ferni, not his whole square) is the hit area
        // for this tap too; an outer shape here would replace it.
        .onTapGesture { if speaking { Task { await call.interrupt() } } }
        .accessibilityHint(speaking ? "Tap to interrupt" : "")
        .accessibilityActions {
            if speaking {
                Button("Interrupt") { Task { await call.interrupt() } }
            }
        }
        .onChange(of: call.phase) { _, phase in
            if phase == .live {
                call.startAirPodsSpatialPose(enabled: SpatialPoseFlag.isOn())
            } else {
                call.stopAirPodsSpatialPose()
            }
        }
        .onChange(of: crisis) { _, isCrisis in
            if isCrisis {
                Task { await call.recenterSpatialPose(enabled: SpatialPoseFlag.isOn()) }
            }
        }
    }

    static func activity(_ pose: AvatarPose) -> AvatarActivity {
        switch pose {
        case .idle, .departing: .idle
        case .arriving, .handoffArriving: .arriving
        case .listening: .listening
        case .thinking: .thinking
        case .speaking: .speaking
        case .reconnecting: .reconnecting
        case .error: .error
        }
    }
}

/// Who you're talking with, small, at the top of a call.
struct NameChip: View {
    let personaID: String

    var body: some View {
        let persona = PersonaRegistry.get(personaID)
        Text("\(persona.name) · \(persona.role)")
            .font(FerniType.caption)
            .foregroundStyle(FerniColor.textSecondary)
            .accessibilityAddTraits(.isHeader)
    }
}

/// The caption area is the state line (north star §3.4): what's being said
/// while it's said, and otherwise who is doing what. Ferni's lines and state
/// lines never trail off in an ellipsis; only progress does ("Calling Ferni…").
struct CallCaptions: View {
    let call: CallSession
    let showWords: Bool
    let report: (Caption) -> Void

    var body: some View {
        let lines = showWords ? Array(call.captions.lines.suffix(3)) : []
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            ForEach(lines) { line in
                let text = line.text.trimmingCharacters(in: .whitespacesAndNewlines)
                let isFerni = line.speaker == .ferni
                Text(text)
                    .font(FerniType.bodyLarge)
                    .foregroundStyle(isFerni ? FerniColor.textPrimary : FerniColor.textSecondary)
                    .frame(maxWidth: .infinity, alignment: isFerni ? .leading : .trailing)
                    .multilineTextAlignment(isFerni ? .leading : .trailing)
                    .accessibilityLabel(isFerni ? "\(name): \(text)" : "You: \(text)")
                    .contextMenu {
                        if isFerni {
                            Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = text }
                            Button("Report this reply", systemImage: "flag") { report(line) }
                        }
                    }
                    .accessibilityActions {
                        // Only Ferni's lines can be reported (critic M4).
                        if isFerni { Button("Report this reply") { report(line) } }
                    }
            }
            if let state = Self.state(call, name: name) {
                HStack(spacing: FerniSpace.breath) {
                    Text(state)
                    if call.avatar.pose == .thinking { ThinkingDots() }
                }
                .font(FerniType.body)
                .foregroundStyle(FerniColor.textMuted)
                .frame(maxWidth: .infinity)
                .contentTransition(.opacity)
                .accessibilityElement(children: .combine)
            }
        }
        .animation(.easeOut(duration: 0.2), value: lines)
    }

    private var name: String { PersonaRegistry.get(call.avatar.personaID).name }

    /// Nil while Ferni is talking: the words say it.
    static func state(_ call: CallSession, name: String) -> String? {
        switch call.phase {
        case .connecting: return String(localized: "Calling \(name)…")
        case .waitingForFerni: return String(localized: "\(name)'s on the way…")
        case .reconnecting, .rejoining: return String(localized: "Reconnecting…")
        case .live:
            if call.isOnHold { return String(localized: "On hold") }
            if call.isMuted { return String(localized: "You're muted") }
            switch call.avatar.pose {
            case .speaking: return nil
            case .thinking: return String(localized: "\(name)'s thinking")
            default: return String(localized: "\(name)'s listening")
            }
        default: return nil
        }
    }
}

/// What VoiceOver is told about the call on its own: only what needs
/// attention (trouble, being put on hold), never each turn over Ferni's voice
/// (ios-motion-spec §6.3, critic M4). Handoffs are announced by the avatar.
enum CallAnnouncement {
    static func text(phase: CallSession.Phase, onHold: Bool) -> String? {
        switch phase {
        case .reconnecting, .rejoining: String(localized: "Reconnecting…")
        case .live where onHold: String(localized: "On hold")
        case .failed(let problem): problem.message
        default: nil
        }
    }
}

/// Three dots that float while Ferni thinks; opacity only, so Reduce Motion is fine.
private struct ThinkingDots: View {
    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            HStack(spacing: 3) {
                ForEach(0..<3, id: \.self) { i in
                    let phase = (t - Double(i) * 0.2).truncatingRemainder(dividingBy: 1.6) / 1.6
                    Circle()
                        .frame(width: 5, height: 5)
                        .opacity(0.4 + 0.6 * sin(phase * .pi))
                }
            }
        }
        .accessibilityHidden(true)
    }
}

/// Talk when there's no call; in one, the Talk button becomes Mute · End · More
/// on Liquid Glass (one container, so they morph together).
struct CallControls: View {
    let call: CallSession
    let team: TeamStore
    let talk: () -> Void
    let more: () -> Void
    @Namespace private var glass

    var body: some View {
        GlassEffectContainer(spacing: FerniSpace.rest) {
            HStack(spacing: FerniSpace.rest) {
                if call.isActive {
                    Group {
                        if call.isOnHold {
                            // The audio didn't come back on its own: one tap tries again.
                            circle("play.fill", muted: false, label: "Resume call") {
                                Task { await call.resume() }
                            }
                        } else {
                            circle("mic.fill", muted: call.isMuted, label: call.isMuted ? "Unmute" : "Mute") {
                                Task { await call.toggleMute() }
                            }
                            .keyboardShortcut("m", modifiers: .command)
                        }
                    }
                    .disabled(call.phase != .live)
                    .glassEffectID("left", in: glass)

                    Button {
                        Task { await call.end() }
                    } label: {
                        Image(systemName: "phone.down.fill")
                            .font(.title)
                            .foregroundStyle(FerniColor.onError)
                            .frame(width: 72, height: 72)
                            .contentShape(.circle)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(.regular.tint(FerniColor.error).interactive(), in: .circle)
                    .glassEffectID("talk", in: glass)
                    .accessibilityLabel([.live, .reconnecting, .rejoining].contains(call.phase) ? "End call" : "Cancel")
                    .keyboardShortcut(".", modifiers: .command)

                    if SensorPackGate.isLiveKitVisionEnabled(),
                       call.phase == .live,
                       !CrisisMarker.thisCall,
                       !CrisisMarker.latestCallHadCrisis {
                        ShowFerniVisionButton(call: call)
                            .glassEffectID("vision", in: glass)
                    }

                    circle("ellipsis", muted: false, label: "More", action: more)
                        .glassEffectID("right", in: glass)
                } else {
                    Button(action: talk) {
                        Label(talkLabel, systemImage: "waveform")
                            .font(FerniType.button)
                            .foregroundStyle(FerniColor.onAccent)
                            .frame(maxWidth: 420, minHeight: 56)
                            // A plain button hit-tests only what it draws: without this,
                            // only the words started a call, not the glass around them.
                            .contentShape(.capsule)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(.regular.tint(FerniColor.accent).interactive(), in: .capsule)
                    .glassEffectID("talk", in: glass)
                    .keyboardShortcut(.return, modifiers: .command)
                }
            }
        }
        .animation(.spring(response: 0.45, dampingFraction: 0.55), value: call.isActive)
        .onChange(of: call.phase) { _, phase in
            if phase != .live { call.stopLiveVision() }
        }
        .padding(.horizontal, FerniSpace.rest)
        .padding(.bottom, FerniSpace.pause)
    }

    private func circle(_ symbol: String, muted: Bool, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: muted ? "mic.slash.fill" : symbol)
                .font(.title2)
                .foregroundStyle(FerniColor.textPrimary)
                .frame(width: 60, height: 60)
                .contentShape(.circle)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel(label)
    }

    private var talkLabel: String {
        switch call.phase {
        case .failed(.connectionLost): String(localized: "Call back")
        case .failed: String(localized: "Try again")
        default: String(localized: "Talk to \(PersonaRegistry.get(team.chosen).name)")
        }
    }
}

/// Opt-in "Show Ferni" ephemeral visual picker (`LIVEKIT_VISION_TRACK`, off by default).
/// Uses the out-of-process system `PhotosPicker` (zero extra Info.plist permission strings),
/// scales the chosen frame strictly in memory to `<= 1024 px` JPEG (`<= 330 KB`), and sends
/// it over the live room without ever saving to disk.
private struct ShowFerniVisionButton: View {
    let call: CallSession
    @State private var selectedItem: PhotosPickerItem?

    var body: some View {
        PhotosPicker(selection: $selectedItem, matching: .images) {
            Image(systemName: "eye.fill")
                .font(.title2)
                .foregroundStyle(FerniColor.textPrimary)
                .frame(width: 60, height: 60)
                .contentShape(.circle)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel("Show Ferni")
        .accessibilityHint("Shares one photo in memory for this moment only")
        .onChange(of: selectedItem) { _, item in
            guard let item else { return }
            selectedItem = nil
            Task {
                guard let raw = try? await item.loadTransferable(type: Data.self),
                      let jpeg = Self.encodeEphemeralJPEG(from: raw) else { return }
                await call.sendLiveVisionFrame(
                    data: jpeg,
                    mimeType: "image/jpeg",
                    source: .photo,
                    enabled: SensorPackGate.isLiveKitVisionEnabled()
                )
            }
        }
    }

    private static func encodeEphemeralJPEG(from raw: Data) -> Data? {
        guard let image = UIImage(data: raw) else { return nil }
        let maxSide: CGFloat = 1024
        let size = image.size
        guard size.width > 0, size.height > 0 else { return nil }
        let scale = min(1.0, maxSide / max(size.width, size.height))
        let target = CGSize(width: (size.width * scale).rounded(), height: (size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.0
        let rendered = UIGraphicsImageRenderer(size: target, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: target))
        }
        if let high = rendered.jpegData(compressionQuality: 0.65), high.count <= 325_000 {
            return high
        }
        if let compact = rendered.jpegData(compressionQuality: 0.42), compact.count <= 325_000 {
            return compact
        }
        return nil
    }
}

/// During a call: captions, where the sound goes, and help right now.
struct CallMoreSheet: View {
    @Binding var showCaptions: Bool
    /// Ferni's latest line, if there's one to report.
    let lastReply: Caption?
    let report: (Caption) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Toggle("Captions", isOn: $showCaptions)
                if let lastReply {
                    Button("Report something Ferni said", systemImage: "flag") {
                        dismiss()
                        report(lastReply)
                    }
                }
                HStack {
                    Text("Audio output")
                    Spacer()
                    AudioRoutePicker().frame(width: 44, height: 44)
                }
                Section {
                    Link(destination: URL(string: "tel:988")!) {
                        Label("Get help now (988)", systemImage: "phone.arrow.up.right")
                    }
                    Link(destination: URL(string: "sms:988")!) {
                        Label("Text 988", systemImage: "message")
                    }
                    Link(destination: URL(string: "https://988lifeline.org/chat/")!) {
                        Label("Chat with 988 online", systemImage: "bubble.left.and.bubble.right")
                    }
                } footer: {
                    Text("988 is the Suicide & Crisis Lifeline in the US, free and open all day and night.")
                }
            }
            .environment(\.openURL, OpenURLAction { url in
                if CrisisMarker.isCrisisLine(url) { CrisisMarker.mark() }
                return .systemAction
            })
            .navigationTitle("More")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .tint(FerniColor.accent)
        }
        .presentationDetents([.medium, .large])
    }
}
