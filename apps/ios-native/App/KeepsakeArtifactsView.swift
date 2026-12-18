import FerniDesign
import FerniKit
import SwiftUI

/// Matches `GET /api/keepsakes` when `KEEPSAKE_ARTIFACTS` is on.
typealias WhatShiftedCardModel = KeepsakesStore.WhatShiftedCard
typealias MonthlyBecomingLetterModel = KeepsakesStore.MonthlyBecomingLetter
typealias KeepsakesPayloadModel = KeepsakesStore.Payload

/// Renders monthly "Who you are becoming" narrative letters and post-call
/// "What shifted today" reflection cards with FerniDesign surfaces.
struct KeepsakeArtifactsView: View {
    let payload: KeepsakesPayloadModel

    var body: some View {
        if !payload.isEmpty {
            VStack(alignment: .leading, spacing: FerniSpace.rest) {
                ForEach(payload.letters) { letter in
                    if LivingCraftFlag.isOn() {
                        LivingPostcardView(
                            title: letter.title,
                            excerpt: letter.paragraphs.joined(separator: "\n\n"),
                            dateLabel: letter.monthLabel
                        )
                    } else {
                        letterCard(letter)
                    }
                }
                ForEach(payload.cards) { card in
                    if LivingCraftFlag.isOn() {
                        LivingPostcardView(
                            title: card.title,
                            excerpt: "\(card.whatWeNamed)\n\(card.whatShifted)",
                            dateLabel: card.dateIso
                        )
                    } else {
                        shiftedCard(card)
                    }
                }
            }
        }
    }

    private func letterCard(_ letter: MonthlyBecomingLetterModel) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text(letter.title)
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)
            ForEach(Array(letter.paragraphs.enumerated()), id: \.offset) { _, paragraph in
                Text(paragraph)
                    .font(FerniType.body)
                    .foregroundStyle(FerniColor.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(FerniSpace.pause)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
    }

    private func shiftedCard(_ card: WhatShiftedCardModel) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text(card.dateIso)
                .font(FerniType.caption)
                .foregroundStyle(FerniColor.textSecondary)
            Text(card.title)
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)
            Text("What we named: \(card.whatWeNamed)")
                .font(FerniType.body)
                .foregroundStyle(FerniColor.textSecondary)
            Text("What shifted: \(card.whatShifted)")
                .font(FerniType.body)
                .foregroundStyle(FerniColor.textPrimary)
            if let step = card.oneTinyStep, !step.isEmpty {
                Text("One tiny step: \(step)")
                    .font(FerniType.body)
                    .foregroundStyle(FerniColor.accent)
            }
        }
        .padding(FerniSpace.pause)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
    }
}
