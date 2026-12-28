import FerniDesign
import FerniKit
import SwiftUI

/// Matches `ownerReports` returned by `GET /api/on-it` when `DONE_REPORTS` is on.
typealias OwnerReportRowModel = OnItStore.OwnerReportRow
typealias OwnerReportsSummaryModel = OnItStore.OwnerReportsSummary

/// Pure visibility gate for Wave 1 Home cards (`DoneReportsCardView` and
/// `KeepsakeArtifactsView`). Never shows when `IOS_HOME_CARDS` is off, while
/// Memory Lock is enabled (in-app personal words stay behind Face ID / passcode),
/// during an active call, or after a crisis call.
enum HomeCardsVisibility {
    static func shouldShow(
        flagEnabled: Bool,
        memoryLockEnabled: Bool,
        inCall: Bool,
        hadCrisis: Bool
    ) -> Bool {
        flagEnabled && !memoryLockEnabled && !inCall && !hadCrisis
    }
}

/// "Ferni's on it" card showing items that need a quick decision and work
/// Ferni finished today. Empty sections are omitted automatically.
struct DoneReportsCardView: View {
    let summary: OwnerReportsSummaryModel

    var body: some View {
        if !summary.isEmpty {
            VStack(alignment: .leading, spacing: FerniSpace.rest) {
                Text("Ferni's on it")
                    .font(FerniType.headline)
                    .foregroundStyle(FerniColor.textPrimary)
                    .accessibilityAddTraits(.isHeader)

                if !summary.needsYou.isEmpty {
                    section(title: "Needs you", items: summary.needsYou, tint: FerniColor.accent)
                }

                if !summary.doneToday.isEmpty {
                    section(title: "Done today", items: summary.doneToday, tint: FerniColor.textSecondary)
                }
            }
            .padding(FerniSpace.pause)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
            .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
        }
    }

    @ViewBuilder
    private func section(title: String, items: [OwnerReportRowModel], tint: Color) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text(title)
                .font(FerniType.caption)
                .foregroundStyle(tint)

            ForEach(items) { item in
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.headline)
                        .font(FerniType.body)
                        .foregroundStyle(FerniColor.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(item.source.capitalized)
                        .font(FerniType.caption)
                        .foregroundStyle(FerniColor.textSecondary)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}
