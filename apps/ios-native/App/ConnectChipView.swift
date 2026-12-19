import FerniDesign
import FerniKit
import FerniVoice
import SafariServices
import SwiftUI

/// In-call one-tap Connect chip (#3331, behind `IOS_CONNECT_CHIP`, default off).
/// Opens `/connect#i=<invite>` in an in-app Safari sheet so the voice call stays live.
struct ConnectChipView: View {
    let offer: ConnectInviteOffer
    let onConnect: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: FerniSpace.breath) {
            Button(action: onConnect) {
                VStack(alignment: .leading, spacing: 2) {
                    Label(offer.label, systemImage: "calendar.badge.plus")
                        .font(FerniType.button)
                        .foregroundStyle(FerniColor.onAccent)
                    Text(offer.consentLine)
                        .font(FerniType.caption)
                        .foregroundStyle(FerniColor.onAccent.opacity(0.9))
                        .lineLimit(2)
                }
                .padding(.horizontal, FerniSpace.pause)
                .padding(.vertical, FerniSpace.breath)
                .frame(minHeight: 44, alignment: .leading)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.tint(FerniColor.accent).interactive(), in: RoundedRectangle(cornerRadius: FerniRadius.large))

            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(FerniColor.textSecondary)
                    .frame(width: 44, height: 44)
                    .contentShape(.circle)
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.interactive(), in: .circle)
            .accessibilityLabel("Dismiss \(offer.label)")
        }
        .accessibilityElement(children: .contain)
    }
}

/// Presents `/connect#i=<invite>` in-app without interrupting the active LiveKit audio session.
struct SafariConnectSheet: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController {
        let controller = SFSafariViewController(url: url)
        controller.dismissButtonStyle = .done
        return controller
    }

    func updateUIViewController(_ uiViewController: SFSafariViewController, context: Context) {}
}

struct IdentifiableURL: Identifiable, Equatable {
    let url: URL
    var id: String { url.absoluteString }
}
