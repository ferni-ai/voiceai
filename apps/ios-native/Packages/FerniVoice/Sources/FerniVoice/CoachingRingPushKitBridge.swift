import FerniKit
import Foundation
import os
#if canImport(CallKit) && canImport(PushKit) && os(iOS)
import CallKit
import PushKit

private final class PushCompletionBox: @unchecked Sendable {
    private let run: () -> Void
    init(_ run: @escaping () -> Void) { self.run = run }
    func finish() { run() }
}

private final class DeclinedRingBox: @unchecked Sendable {
    private let provider: CXProvider
    private let uuid: UUID
    private let finish: () -> Void
    init(provider: CXProvider, uuid: UUID, finish: @escaping () -> Void) {
        self.provider = provider; self.uuid = uuid; self.finish = finish
    }
    func endAndFinish() {
        provider.reportCall(with: uuid, endedAt: Date(), reason: .declinedElsewhere)
        finish()
    }
}

/// Real PushKit + CallKit runtime bridge for opt-in incoming coaching rings (`IOS_VOIP_CALLKIT_RING`).
/// Inert until BOTH `VoipCallkitRingFlag.isOn()` and per-uid opt-in are true; unregisters before sign-out
/// while the auth token is valid, complies with iOS 13+ PushKit reporting rules, and keeps CallKit and
/// `CallSession` on one unified call lifecycle.
@MainActor
public final class CoachingRingPushKitBridge: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
    private let coordinator = IncomingCoachingRingCoordinator()
    private let registrar = VoipTokenRegistrar()
    private let logger = Logger(subsystem: "com.sethdford.ferni", category: "voip-ring")

    private var registry: PKPushRegistry?
    private var provider: CXProvider?
    private weak var callSession: CallSession?
    private var api: FerniAPI?
    private var isEnabled = false
    private var isOptedIn = false
    private var lastHexToken: String?
    private var callEndWatcher: Task<Void, Never>?

    public override init() { super.init() }

    public func sync(enabled: Bool, optedIn: Bool, api: FerniAPI?, call: CallSession) {
        let previousAPI = self.api
        self.isEnabled = enabled; self.isOptedIn = optedIn; self.api = api; self.callSession = call

        guard enabled, optedIn, let activeAPI = api else {
            registry?.desiredPushTypes = []
            coordinator.declinePendingRing()
            if let token = lastHexToken, let unregisterAPI = api ?? previousAPI {
                lastHexToken = nil
                let registrar = self.registrar
                Task { _ = await registrar.unregister(token: token, using: unregisterAPI) }
            }
            return
        }

        if provider == nil {
            let config = CXProviderConfiguration()
            config.supportsVideo = false
            config.maximumCallsPerCallGroup = 1
            config.maximumCallGroups = 1
            config.supportedHandleTypes = [.generic]
            let newProvider = CXProvider(configuration: config)
            newProvider.setDelegate(self, queue: .main)
            provider = newProvider
        }
        if registry == nil {
            let newRegistry = PKPushRegistry(queue: .main)
            newRegistry.delegate = self
            registry = newRegistry
        }
        registry?.desiredPushTypes = [.voIP]
        if let existingToken = lastHexToken { uploadToken(existingToken, using: activeAPI) }
    }

    /// Awaits `DELETE /api/push/voip-tokens` BEFORE Firebase sign-out invalidates the bearer token.
    public func unbindBeforeSignOut(using api: FerniAPI) async {
        registry?.desiredPushTypes = []
        coordinator.declinePendingRing()
        guard let token = lastHexToken else { return }
        lastHexToken = nil
        _ = await registrar.unregister(token: token, using: api)
    }

    private func uploadToken(_ hexToken: String, using api: FerniAPI) {
        let bundleID = Bundle.main.bundleIdentifier ?? "com.sethdford.ferni"
        let version = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "1.0.0"
        #if DEBUG
        let environment = "sandbox"
        #else
        let environment = "production"
        #endif
        let payload = VoipTokenRegistrationPayload(
            token: hexToken, bundleId: bundleID, environment: environment,
            appVersion: version, optedIn: isOptedIn, focusActive: CoachingRingDeviceState.isFocusActive()
        )
        let registrar = self.registrar
        Task { _ = await registrar.register(payload, using: api) }
    }

    private func watchSessionEnd(call: CallSession, uuid: UUID) {
        callEndWatcher?.cancel()
        callEndWatcher = Task { @MainActor [weak self, weak call] in
            while !Task.isCancelled, let self, let call, self.coordinator.activeCallUUID == uuid {
                if !call.isActive {
                    if let endedUUID = self.coordinator.consumeActiveCallUUIDForSessionEnd() {
                        self.provider?.reportCall(with: endedUUID, endedAt: Date(), reason: .remoteEnded)
                    }
                    return
                }
                try? await Task.sleep(for: .milliseconds(250))
            }
        }
    }

    nonisolated public func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        guard type == .voIP else { return }
        let hex = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
        MainActor.assumeIsolated {
            self.lastHexToken = hex
            guard self.isEnabled, self.isOptedIn, let api = self.api else { return }
            self.uploadToken(hex, using: api)
        }
    }

    nonisolated public func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        guard type == .voIP else { return }
        MainActor.assumeIsolated {
            guard let token = self.lastHexToken, let api = self.api else { self.lastHexToken = nil; return }
            self.lastHexToken = nil
            let registrar = self.registrar
            Task { _ = await registrar.unregister(token: token, using: api) }
        }
    }

    nonisolated public func pushRegistry(
        _ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
        for type: PKPushType, completion: @escaping () -> Void
    ) {
        guard type == .voIP else { completion(); return }
        let parsed = CoachingRingRequest.parse(payload: payload.dictionaryPayload)
        let box = PushCompletionBox(completion)
        MainActor.assumeIsolated {
            guard let provider = self.provider else { box.finish(); return }
            let callUUID = UUID()
            let logger = self.logger
            if let call = self.callSession, let parsed,
               let accepted = self.coordinator.handleIncomingRequest(
                   parsed, enabled: self.isEnabled, optedIn: self.isOptedIn,
                   focusActive: CoachingRingDeviceState.isFocusActive(),
                   inQuietHours: CoachingRingDeviceState.isInQuietHours(), call: call
               ) {
                let update = Self.makeCallUpdate(title: accepted.callerName)
                provider.reportNewIncomingCall(with: callUUID, update: update) { error in
                    if let error { logger.error("CallKit incoming ring failed: \(error.localizedDescription, privacy: .public)") }
                    box.finish()
                }
            } else {
                let declined = DeclinedRingBox(provider: provider, uuid: callUUID, finish: { box.finish() })
                let update = Self.makeCallUpdate(title: "Ferni")
                provider.reportNewIncomingCall(with: callUUID, update: update) { _ in declined.endAndFinish() }
            }
        }
    }

    private static func makeCallUpdate(title: String) -> CXCallUpdate {
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: title)
        update.localizedCallerName = title
        update.hasVideo = false
        return update
    }

    nonisolated public func providerDidReset(_ provider: CXProvider) {
        MainActor.assumeIsolated {
            self.callEndWatcher?.cancel(); self.callEndWatcher = nil
            let uuid = self.coordinator.activeCallUUID
            let call = self.callSession
            self.coordinator.declinePendingRing()
            if let uuid {
                Task { @MainActor in await self.coordinator.handleCallKitEnd(callUUID: uuid, call: call) }
            }
        }
    }

    nonisolated public func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        let uuid = action.callUUID
        let accepted = MainActor.assumeIsolated { () -> Bool in
            guard let call = self.callSession,
                  self.coordinator.acceptPendingRing(callUUID: uuid, call: call) else { return false }
            self.watchSessionEnd(call: call, uuid: uuid)
            return true
        }
        if accepted { action.fulfill() } else { action.fail() }
    }

    nonisolated public func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        let uuid = action.callUUID
        MainActor.assumeIsolated {
            self.callEndWatcher?.cancel(); self.callEndWatcher = nil
            let call = self.callSession
            Task { @MainActor in await self.coordinator.handleCallKitEnd(callUUID: uuid, call: call) }
        }
        action.fulfill()
    }
}
#endif
