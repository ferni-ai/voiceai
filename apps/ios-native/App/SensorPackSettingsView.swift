import FerniDesign
import FerniKit
import FerniVoice
import SwiftUI

/// Sensor Pack Privacy Hub (#5381), shown in Settings only when `IOS_SENSOR_PACK`
/// or `LIVEKIT_VISION_TRACK` is enabled (both default off in 1.0).
struct SensorPackSettingsView: View {
    let store: SensorPackConsentStore
    @State private var confirmingHealthPurge = false

    var body: some View {
        List {
            Section {
                Text("Everything here is off until you turn it on. You can turn any sharing off at any time.")
                    .font(FerniType.body)
                    .foregroundStyle(FerniColor.textSecondary)
            }

            Section {
                ForEach(SensorFeed.allCases) { feed in
                    if store.isFlagEnabled(for: feed) {
                        VStack(alignment: .leading, spacing: FerniSpace.breath) {
                            Toggle(feed.title, isOn: Binding(
                                get: { store.isActive(feed) },
                                set: { store.setOptIn($0, for: feed) }
                            ))
                            .tint(FerniColor.accent)
                            .disabled(store.isPurging)

                            Text(feed.privacyBoundary)
                                .font(FerniType.footnote)
                                .foregroundStyle(FerniColor.textSecondary)
                        }
                        .padding(.vertical, 4)
                    }
                }
            } header: {
                Text("Optional device sharing")
                    .foregroundStyle(FerniColor.textSecondary)
            }

            if store.isFlagEnabled(for: .health) {
                Section {
                    Button("Disconnect & remove health summaries", role: .destructive) {
                        confirmingHealthPurge = true
                    }
                    .disabled(store.isPurging)
                } footer: {
                    if let status = store.statusMessage {
                        Text(status)
                            .foregroundStyle(FerniColor.textSecondary)
                    }
                }
            }
        }
        .navigationTitle("Device sharing")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(
            "Remove synced health summaries?",
            isPresented: $confirmingHealthPurge,
            titleVisibility: .visible
        ) {
            Button("Disconnect & remove", role: .destructive) {
                Task { _ = await store.disconnectAndPurge(.health) }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Ferni will turn off health sharing and delete any synced 35-day daily totals from your account.")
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
        #if FERNI_SENSOR_PACK
        if let existing = Self.actionButtonObserver {
            NotificationCenter.default.removeObserver(existing)
        }
        Self.actionButtonObserver = NotificationCenter.default.addObserver(
            forName: .ferniActionButtonMemoRequested, object: nil, queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, SensorPackGate.isSensorPackEnabled() else { return }
                self.talk(to: self.team.chosen)
            }
        }
        #endif
    }

    #if FERNI_SENSOR_PACK
    private static var actionButtonObserver: (any NSObjectProtocol)?
    #endif
}
