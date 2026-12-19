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

extension SensorPackConsentStore {
    static func live(api: FerniAPI) -> SensorPackConsentStore {
        SensorPackConsentStore(
            sensorPackFlag: { SensorPackGate.isSensorPackEnabled() },
            visionFlag: { SensorPackGate.isLiveKitVisionEnabled() },
            purgeHandler: { feed in
                if feed == .health {
                    _ = try await api.data("/api/ambient-mode/sensors/w7-health", method: "DELETE")
                }
            }
        )
    }
}
