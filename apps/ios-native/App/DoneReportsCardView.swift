import FerniDesign
import SwiftUI

/// Matches `ownerReports` returned by `GET /api/on-it` when `DONE_REPORTS` is on.
struct OwnerReportRowModel: Identifiable, Decodable, Equatable, Sendable {
    let key: String
    let source: String
    let headline: String
    let at: String
    let told: String?

    var id: String { key }
}

struct OwnerReportsSummaryModel: Decodable, Equatable, Sendable {
    let doneToday: [OwnerReportRowModel]
    let needsYou: [OwnerReportRowModel]

    var isEmpty: Bool {
        doneToday.isEmpty && needsYou.isEmpty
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
