import FerniDesign
import FerniKit
import FerniVoice
import SwiftUI

/// Native `/p/:id` Action Approval sheet (#5380, behind `IOS_NATIVE_APPROVALS`, default off).
/// Displays exact stored fields verbatim, arms Approve after 1.5 s, and confirms via `DeviceOwnerCheck`.
struct PendingActionSheet: View {
    let store: PendingActionStore
    let actionID: String
    @Environment(\.dismiss) private var dismiss
    @State private var armed = false

    var body: some View {
        NavigationStack {
            Group {
                switch store.state {
                case .idle, .loading:
                    ProgressView("Loading request…")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                case .ready(let item), .confirming(let item), .submitting(let item):
                    let busy: Bool = {
                        switch store.state {
                        case .confirming, .submitting: return true
                        default: return false
                        }
                    }()
                    ScrollView {
                        VStack(alignment: .leading, spacing: FerniSpace.rest) {
                            Text(item.kind.title)
                                .font(FerniType.greeting)
                                .foregroundStyle(FerniColor.textPrimary)
                                .accessibilityAddTraits(.isHeader)

                            VStack(alignment: .leading, spacing: FerniSpace.pause) {
                                ForEach(item.fields) { field in
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(field.key)
                                            .font(FerniType.caption)
                                            .foregroundStyle(FerniColor.textSecondary)
                                        Text(field.value)
                                            .font(FerniType.body)
                                            .foregroundStyle(FerniColor.textPrimary)
                                    }
                                }
                            }
                            .padding(FerniSpace.rest)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
                            .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).strokeBorder(FerniColor.border, lineWidth: 1))

                            HStack(spacing: FerniSpace.pause) {
                                Button("Decline") {
                                    Task { await store.decide(.decline) }
                                }
                                .buttonStyle(.bordered)
                                .frame(maxWidth: .infinity, minHeight: 44)
                                .disabled(busy)

                                Button("Approve") {
                                    Task { await store.decide(.approve) }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(FerniColor.accent)
                                .frame(maxWidth: .infinity, minHeight: 44)
                                .disabled(busy || !armed)
                            }
                        }
                        .padding(FerniSpace.rest)
                    }
                    .task(id: item.id) {
                        armed = false
                        try? await Task.sleep(for: .seconds(PendingActionStore.approveArmSeconds))
                        if !Task.isCancelled { armed = true }
                    }
                case .completed(let message):
                    VStack(spacing: FerniSpace.rest) {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.largeTitle)
                            .foregroundStyle(FerniColor.accent)
                            .accessibilityHidden(true)
                        Text(message)
                            .font(FerniType.bodyLarge)
                            .foregroundStyle(FerniColor.textPrimary)
                            .multilineTextAlignment(.center)
                    }
                    .padding(FerniSpace.meditation)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                case .failed(let message):
                    VStack(spacing: FerniSpace.rest) {
                        Text(message)
                            .font(FerniType.bodyLarge)
                            .foregroundStyle(FerniColor.textSecondary)
                            .multilineTextAlignment(.center)
                    }
                    .padding(FerniSpace.meditation)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .background(FerniColor.background)
            .navigationTitle("Confirm action")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task(id: actionID) { await store.load(actionID: actionID) }
            .onDisappear { store.reset() }
        }
    }
}

extension AppModel {
    /// Siri, Control Center, the Action button and notifications can launch
    /// the app cold and arrive before any view appears (critic H6), so they're
    /// wired as soon as the model exists, before the app finishes launching.
    func installSystemHandlers() {
        EndCallIntent.end = { [weak self] in await self?.call.end() }
        MuteCallIntent.mute = { [weak self] in await self?.call.muteFromLockScreen() }
        TalkIntent.handler = { [weak self] personaID in self?.talk(to: personaID) }
        TeamMemberQuery.met = { [weak self] in self?.team.unlocked ?? [PersonaRegistry.ferni.id] }
        FerniAppDelegate.onToken = { [weak self] token in
            guard let self else { return }
            Task { await self.push.received(deviceToken: token, uid: self.account.user?.uid) }
        }
        FerniAppDelegate.onShortcut = { [weak self] type in self?.performShortcut(type) }
        FerniAppDelegate.onTalk = { [weak self] in
            guard let self else { return }
            self.talk(to: self.team.chosen)
        }
    }
}
