import FerniKit
import FerniVoice
import Foundation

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
        call.onConnectInvite = { [connectInvite] json in
            guard ConnectChipFlag.isOn() else { return }
            connectInvite.receive(json: json, hadCrisis: CrisisMarker.latestCallHadCrisis)
        }
        #if FERNI_SENSOR_PACK
        if let existing = Self.actionButtonObserver {
            NotificationCenter.default.removeObserver(existing)
        }
        Self.actionButtonObserver = NotificationCenter.default.addObserver(
            forName: .ferniActionButtonMemoRequested, object: nil, queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, SensorPackGate.isSensorPackEnabled() else { return }
                self.talk(to: self.team.chosen)
            }
        }
        #endif
    }

    #if FERNI_SENSOR_PACK
    private static var actionButtonObserver: (any NSObjectProtocol)?
    #endif
}
