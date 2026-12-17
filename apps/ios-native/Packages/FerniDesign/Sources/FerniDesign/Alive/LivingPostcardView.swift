import SwiftUI

/// Tactile physical keepsake postcard (#5383) with ScrollView-safe drag-tilt perspective,
/// moving warm specular sheen (disabled under Reduce Motion), and native iOS `ShareLink`.
public struct LivingPostcardView: View {
    public let title: String
    public let excerpt: String
    public let dateLabel: String
    public let persona: WindowPersona
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var tilt = CGSize.zero

    public init(title: String, excerpt: String, dateLabel: String, persona: WindowPersona = .ferni) {
        self.title = title
        self.excerpt = excerpt
        self.dateLabel = dateLabel
        self.persona = persona
    }

    nonisolated public static func shareText(title: String, excerpt: String, dateLabel: String) -> String {
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanExcerpt = excerpt.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanDate = dateLabel.trimmingCharacters(in: .whitespacesAndNewlines)
        return [cleanTitle, cleanExcerpt, cleanDate.isEmpty ? nil : "— \(cleanDate)"]
            .compactMap { $0 }
            .filter { !$0.isEmpty }
            .joined(separator: "\n\n")
    }

    private var exportText: String {
        Self.shareText(title: title, excerpt: excerpt, dateLabel: dateLabel)
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: FerniSpace.rest) {
            HStack(spacing: FerniSpace.pause) {
                AvatarPortrait(persona: persona)
                    .frame(width: 40, height: 40)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(FerniType.headline)
                        .foregroundStyle(FerniColor.textPrimary)
                    if !dateLabel.isEmpty {
                        Text(dateLabel)
                            .font(FerniType.caption)
                            .foregroundStyle(FerniColor.textMuted)
                    }
                }
                Spacer(minLength: 0)
                if !exportText.isEmpty {
                    ShareLink(item: exportText) {
                        Image(systemName: "square.and.arrow.up")
                            .font(.body.weight(.semibold))
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .tint(FerniColor.accent)
                    .accessibilityLabel("Share keepsake")
                }
            }

            Text(excerpt)
                .font(FerniType.bodyLarge)
                .foregroundStyle(FerniColor.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(FerniSpace.rest)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ZStack {
                RoundedRectangle(cornerRadius: FerniRadius.large)
                    .fill(FerniColor.surfaceRaised)
                if !reduceMotion {
                    let glossX = 0.5 + Double(tilt.width) * 0.03
                    let glossY = 0.25 + Double(tilt.height) * 0.03
                    RoundedRectangle(cornerRadius: FerniRadius.large)
                        .fill(
                            RadialGradient(
                                colors: [persona.primaryColor.opacity(0.14), .clear],
                                center: UnitPoint(x: min(max(glossX, 0.1), 0.9), y: min(max(glossY, 0.1), 0.9)),
                                startRadius: 8,
                                endRadius: 220
                            )
                        )
                        .allowsHitTesting(false)
                }
            }
        }
        .overlay(
            RoundedRectangle(cornerRadius: FerniRadius.large)
                .strokeBorder(FerniColor.border, lineWidth: 1)
        )
        .rotation3DEffect(
            .degrees(reduceMotion ? 0 : Double(tilt.width)),
            axis: (x: 0, y: 1, z: 0),
            perspective: 0.45
        )
        .rotation3DEffect(
            .degrees(reduceMotion ? 0 : Double(-tilt.height)),
            axis: (x: 1, y: 0, z: 0),
            perspective: 0.45
        )
        .simultaneousGesture(
            DragGesture(minimumDistance: 12)
                .onChanged { value in
                    guard !reduceMotion else { return }
                    let rx = max(-8, min(8, value.translation.width / 18))
                    let ry = max(-6, min(6, value.translation.height / 22))
                    tilt = CGSize(width: rx, height: ry)
                }
                .onEnded { _ in
                    guard !reduceMotion else { tilt = .zero; return }
                    withAnimation(.spring(response: 0.42, dampingFraction: 0.72)) {
                        tilt = .zero
                    }
                }
        )
        .accessibilityElement(children: .contain)
    }
}
