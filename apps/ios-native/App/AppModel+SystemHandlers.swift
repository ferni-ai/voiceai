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
        syncVoipCoachingRing(uid: account.user?.uid)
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

    /// Synchronize opt-in PushKit VoIP token registration & CallKit incoming rings (`IOS_VOIP_CALLKIT_RING`).
    /// Completely inert while `FerniVoipCallkitRing` is off or this `uid` has not opted in.
    func syncVoipCoachingRing(uid: String?) {
        #if canImport(CallKit) && canImport(PushKit) && os(iOS)
        let key = ObjectIdentifier(self)
        let bridge = Self.voipRingBridges[key] ?? CoachingRingPushKitBridge()
        Self.voipRingBridges[key] = bridge
        bridge.sync(
            enabled: VoipCallkitRingFlag.isOn(),
            optedIn: CoachingRingDeviceState.isOptedIn(uid: uid),
            api: uid != nil ? api : nil,
            call: call
        )
        #endif
    }

    /// Persist per-person opt-in for coaching rings, request Focus auth on opt-in, and sync/unregister token.
    func setVoipCoachingRingOptIn(_ optedIn: Bool, uid: String) {
        CoachingRingDeviceState.setOptedIn(optedIn, uid: uid)
        if optedIn && VoipCallkitRingFlag.isOn() {
            CoachingRingDeviceState.requestFocusAuthorizationIfNeeded()
        }
        syncVoipCoachingRing(uid: account.user?.uid)
    }

    func unbindVoipCoachingRingBeforeSignOut(uid: String) async {
        #if canImport(CallKit) && canImport(PushKit) && os(iOS)
        guard CoachingRingDeviceState.isOptedIn(uid: uid),
              let bridge = Self.voipRingBridges[ObjectIdentifier(self)] else { return }
        await bridge.unbindBeforeSignOut(using: api)
        #endif
    }

    func forgetVoipCoachingRing(uid: String) {
        CoachingRingDeviceState.forget(uid: uid)
        syncVoipCoachingRing(uid: nil)
    }

    #if canImport(CallKit) && canImport(PushKit) && os(iOS)
    private static var voipRingBridges: [ObjectIdentifier: CoachingRingPushKitBridge] = [:]
    #endif

    #if FERNI_SENSOR_PACK
    private static var actionButtonObserver: (any NSObjectProtocol)?
    #endif
}
