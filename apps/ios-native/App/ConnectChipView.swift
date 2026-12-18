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

extension AppModel {
    /// Siri, Control Center, the Action button and notifications can launch
    /// the app cold and arrive before any view appears (critic H6), so they're
    /// wired as soon as the model exists, before the app finishes launching.
    func installSystemHandlers() {
        EndCallIntent.end = { [weak self] in await self?.call.end() }
        MuteCallIntent.mute = { [weak self] in await self?.call.muteFromLockScreen() }
        TalkIntent.handler = { [weak self] personaID in self?.talk(to: personaID) }
        TeamMemberQuery.met = { [weak self] in self?.team.unlocked ?? [PersonaRegistry.ferni.id] }
        FerniAppDelegate.onToken = { [weak self] token in
            guard let self else { return }
            Task { await self.push.received(deviceToken: token, uid: self.account.user?.uid) }
        }
        FerniAppDelegate.onShortcut = { [weak self] type in self?.performShortcut(type) }
        FerniAppDelegate.onTalk = { [weak self] in
            guard let self else { return }
            self.talk(to: self.team.chosen)
        }
    }
}
