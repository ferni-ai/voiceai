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
