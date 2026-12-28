import FerniDesign
import FerniKit
import SwiftUI

/// Pure visibility gate for the closed-loops Home card (`ClosedLoopsCardView`).
/// Never shows while Memory Lock is enabled (personal reminders stay behind
/// Face ID / passcode), during an active call, after a crisis call, or when
/// neither capability has active items.
enum ClosedLoopsVisibility {
    static func shouldShow(
        memoryLockEnabled: Bool,
        inCall: Bool,
        hadCrisis: Bool,
        hasActiveCapabilities: Bool,
        hasContent: Bool
    ) -> Bool {
        !memoryLockEnabled && !inCall && !hadCrisis && hasActiveCapabilities && hasContent
    }
}

/// Calm Home card surfacing pending in-app reminders (with tap-to-complete)
/// and unlocked moments together. Collapses cleanly to nothing when empty or
/// when the server has not advertised the capabilities.
struct ClosedLoopsCardView: View {
    let store: ClosedLoopsStore
    @State private var showAllMilestones = false

    private static let collapsedMilestoneLimit = 4

    var body: some View {
        if store.hasActiveCapabilities && store.hasContent {
            VStack(alignment: .leading, spacing: FerniSpace.rest) {
                if store.capabilities.reminders && !store.reminders.isEmpty {
                    remindersSection
                }

                if store.capabilities.milestones && !store.milestones.isEmpty {
                    milestonesSection
                }

                if let error = store.lastError {
                    HStack(spacing: FerniSpace.breath) {
                        Text(error)
                            .font(FerniType.footnote)
                            .foregroundStyle(FerniColor.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: FerniSpace.breath)
                        Button("Try again") {
                            Task { await store.refresh() }
                        }
                        .font(FerniType.footnote)
                        .tint(FerniColor.accent)
                        .frame(minHeight: 44)
                    }
                }
            }
            .padding(FerniSpace.pause)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
            .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
        }
    }

    private var remindersSection: some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text("Reminders")
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)

            ForEach(store.reminders) { reminder in
                reminderRow(reminder)
            }
        }
    }

    private func reminderRow(_ reminder: InAppReminder) -> some View {
        HStack(alignment: .top, spacing: FerniSpace.breath) {
            Button {
                Task { await store.completeReminder(id: reminder.id) }
            } label: {
                Image(systemName: "circle")
                    .font(.title3)
                    .foregroundStyle(FerniColor.accent)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Mark reminder done: \(reminder.message)")
            .accessibilityHint("Completes this reminder")

            VStack(alignment: .leading, spacing: 2) {
                Text(reminder.message)
                    .font(FerniType.body)
                    .foregroundStyle(FerniColor.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)

                if let formattedTime = MilestonePresentation.formattedReminderTime(reminder.scheduledFor) {
                    Text(formattedTime)
                        .font(FerniType.caption)
                        .foregroundStyle(FerniColor.textSecondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 10)

            Button {
                Task { await store.dismissReminder(id: reminder.id) }
            } label: {
                Image(systemName: "xmark")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(FerniColor.textMuted)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Dismiss reminder: \(reminder.message)")
        }
    }

    private var milestonesSection: some View {
        let visibleMilestones = showAllMilestones
            ? store.milestones
            : Array(store.milestones.prefix(Self.collapsedMilestoneLimit))

        return VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text("Moments together")
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)

            ForEach(visibleMilestones) { milestone in
                milestoneRow(milestone)
            }

            if store.milestones.count > Self.collapsedMilestoneLimit {
                Button(showAllMilestones ? "Show fewer" : "Show all (\(store.milestones.count))") {
                    showAllMilestones.toggle()
                }
                .font(FerniType.footnote)
                .tint(FerniColor.accent)
                .frame(minHeight: 44)
            }
        }
    }

    private func milestoneRow(_ milestone: DurableMilestone) -> some View {
        HStack(alignment: .center, spacing: FerniSpace.breath) {
            Image(systemName: "leaf")
                .font(.footnote)
                .foregroundStyle(FerniColor.accent)
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                Text(MilestonePresentation.title(for: milestone))
                    .font(FerniType.body)
                    .foregroundStyle(FerniColor.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)

                if let dateText = MilestonePresentation.formattedMilestoneDate(milestone.unlockedAt) {
                    Text(dateText)
                        .font(FerniType.caption)
                        .foregroundStyle(FerniColor.textSecondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}
