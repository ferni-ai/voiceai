import FerniDesign
import SwiftUI

/// Matches `GET /api/keepsakes` when `KEEPSAKE_ARTIFACTS` is on.
struct WhatShiftedCardModel: Identifiable, Decodable, Equatable, Sendable {
    let sessionId: String
    let dateIso: String
    let title: String
    let whatWeNamed: String
    let whatShifted: String
    let oneTinyStep: String?

    var id: String { sessionId }
}

struct MonthlyBecomingLetterModel: Identifiable, Decodable, Equatable, Sendable {
    let userId: String
    let monthLabel: String
    let title: String
    let paragraphs: [String]
    let evidenceCount: Int

    var id: String { monthLabel }
}

struct KeepsakesPayloadModel: Decodable, Equatable, Sendable {
    let cards: [WhatShiftedCardModel]
    let letters: [MonthlyBecomingLetterModel]

    var isEmpty: Bool {
        cards.isEmpty && letters.isEmpty
    }
}

/// Renders monthly "Who you are becoming" narrative letters and post-call
/// "What shifted today" reflection cards with FerniDesign surfaces.
struct KeepsakeArtifactsView: View {
    let payload: KeepsakesPayloadModel

    var body: some View {
        if !payload.isEmpty {
            VStack(alignment: .leading, spacing: FerniSpace.rest) {
                ForEach(payload.letters) { letter in
                    letterCard(letter)
                }
                ForEach(payload.cards) { card in
                    shiftedCard(card)
                }
            }
        }
    }

    private func letterCard(_ letter: MonthlyBecomingLetterModel) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text(letter.title)
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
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
