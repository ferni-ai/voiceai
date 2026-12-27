import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// High-resolution (`@3x`) botanical linen postcard renderer for `ShareLink` (#5383).
/// Renders lazily only when the user taps Share, avoiding any layout or scroll cost.
public enum LivingPostcardExportError: Error, Sendable {
    case emptyContent
    case renderFailed
}

public enum LivingPostcardExport {
    @MainActor
    public static func renderPNG(
        title: String,
        excerpt: String,
        dateLabel: String,
        persona: WindowPersona = .ferni,
        scale: CGFloat = 3.0
    ) -> Data? {
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanExcerpt = excerpt.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanDate = dateLabel.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !LivingPostcardView.shareText(title: cleanTitle, excerpt: cleanExcerpt, dateLabel: cleanDate).isEmpty else {
            return nil
        }
        let card = LivingPostcardExportCard(
            title: cleanTitle.isEmpty ? "Keepsake" : cleanTitle,
            excerpt: cleanExcerpt,
            dateLabel: cleanDate,
            persona: persona
        )
        let renderer = ImageRenderer(content: card)
        renderer.scale = min(max(scale, 1.0), 3.0)
        return renderer.uiImage?.pngData()
    }
}

public struct LivingPostcardShareItem: Transferable, Sendable {
    public let title: String
    public let excerpt: String
    public let dateLabel: String
    public let persona: WindowPersona

    public init(title: String, excerpt: String, dateLabel: String, persona: WindowPersona = .ferni) {
        self.title = title
        self.excerpt = excerpt
        self.dateLabel = dateLabel
        self.persona = persona
    }

    public var fallbackText: String {
        LivingPostcardView.shareText(title: title, excerpt: excerpt, dateLabel: dateLabel)
    }

    public static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .png) { item in
            guard !item.fallbackText.isEmpty else { throw LivingPostcardExportError.emptyContent }
            guard let data = await LivingPostcardExport.renderPNG(
                title: item.title, excerpt: item.excerpt, dateLabel: item.dateLabel, persona: item.persona
            ) else {
                throw LivingPostcardExportError.renderFailed
            }
            return data
        }
        ProxyRepresentation(exporting: \.fallbackText)
    }
}

/// Static botanical linen card rendered into the shared PNG image (D2: zero "AI" copy).
private struct LivingPostcardExportCard: View {
    let title: String
    let excerpt: String
    let dateLabel: String
    let persona: WindowPersona

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                AvatarPortrait(persona: persona)
                    .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 18, weight: .semibold, design: .rounded))
                        .foregroundStyle(Color(red: 0.14, green: 0.12, blue: 0.10))
                    if !dateLabel.isEmpty {
                        Text(dateLabel)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Color(red: 0.44, green: 0.40, blue: 0.36))
                    }
                }
                Spacer(minLength: 0)
            }
            if !excerpt.isEmpty {
                Text(excerpt)
                    .font(.system(size: 16, weight: .regular))
                    .foregroundStyle(Color(red: 0.16, green: 0.14, blue: 0.12))
                    .lineSpacing(4)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 6) {
                Circle()
                    .fill(persona.primaryColor)
                    .frame(width: 7, height: 7)
                Text("Kept with Ferni")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Color(red: 0.44, green: 0.40, blue: 0.36))
            }
            .padding(.top, 4)
        }
        .padding(24)
        .frame(width: 360, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 24)
                .fill(Color(red: 0.98, green: 0.97, blue: 0.95))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 24)
                .strokeBorder(persona.primaryColor.opacity(0.28), lineWidth: 1.5)
        )
        .padding(12)
        .background(Color(red: 0.94, green: 0.92, blue: 0.89))
        .environment(\.colorScheme, .light)
    }
}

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

    private var shareTitle: String {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "Keepsake" : trimmed
    }

    private var shareItem: LivingPostcardShareItem {
        LivingPostcardShareItem(title: title, excerpt: excerpt, dateLabel: dateLabel, persona: persona)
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
                    ShareLink(
                        item: shareItem,
                        subject: Text(shareTitle),
                        message: Text(exportText),
                        preview: SharePreview(shareTitle)
                    ) {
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
