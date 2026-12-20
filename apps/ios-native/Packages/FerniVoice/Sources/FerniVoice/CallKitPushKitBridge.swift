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

/// Real PushKit + CallKit runtime bridge for opt-in incoming coaching rings (`IOS_VOIP_CALLKIT_RING`).
/// Inert until BOTH `VoipCallkitRingFlag.isOn()` and user opt-in are true; uploads PushKit VoIP tokens
/// to `POST /api/push/voip-tokens`, removes on invalidation/sign-out, and reports eligible rings to CallKit.
@MainActor
public final class CallKitPushKitBridge: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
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
    private var activeRingUUID: UUID?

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
        let box = PushCompletionBox(completion)
        MainActor.assumeIsolated {
            guard let call = self.callSession, let provider = self.provider,
                  let request = self.coordinator.handleIncomingPayload(
                      payload.dictionaryPayload, enabled: self.isEnabled, optedIn: self.isOptedIn,
                      focusActive: CoachingRingDeviceState.isFocusActive(),
                      inQuietHours: CoachingRingDeviceState.isInQuietHours(), call: call
                  ) else { box.finish(); return }
            let callUUID = UUID()
            self.activeRingUUID = callUUID
            let update = CXCallUpdate()
            update.remoteHandle = CXHandle(type: .generic, value: request.callerName)
            update.localizedCallerName = request.callerName
            update.hasVideo = false
            let logger = self.logger
            provider.reportNewIncomingCall(with: callUUID, update: update) { error in
                if let error { logger.error("CallKit incoming ring report failed: \(error.localizedDescription, privacy: .public)") }
                box.finish()
            }
        }
    }

    nonisolated public func providerDidReset(_ provider: CXProvider) {
        MainActor.assumeIsolated { self.activeRingUUID = nil; self.coordinator.declinePendingRing() }
    }

    nonisolated public func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        MainActor.assumeIsolated {
            defer { action.fulfill() }
            if let call = self.callSession { _ = self.coordinator.acceptPendingRing(call: call) }
        }
    }

    nonisolated public func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        MainActor.assumeIsolated { self.activeRingUUID = nil; self.coordinator.declinePendingRing(); action.fulfill() }
    }
}
#endif
