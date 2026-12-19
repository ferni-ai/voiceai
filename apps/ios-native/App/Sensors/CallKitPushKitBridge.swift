#if FERNI_SENSOR_PACK
import CallKit
import Foundation
import PushKit

public struct IncomingRingPayload: Sendable, Equatable {
    public let callUUID: UUID
    public let handleTitle: String
    public let hasVideo: Bool

    public init(callUUID: UUID, handleTitle: String, hasVideo: Bool = false) {
        self.callUUID = callUUID
        self.handleTitle = handleTitle
        self.hasVideo = hasVideo
    }
}

/// Opt-in PushKit VoIP + CallKit ringing bridge.
/// Remains completely inert when `IOS_SENSOR_PACK` is off (preserving App Store Guideline 2.5.4).
@MainActor
public final class CallKitPushKitBridge: NSObject {
    private let bundle: Bundle
    private var provider: CXProvider?
    private var pushRegistry: PKPushRegistry?
    private var onVoIPToken: (@Sendable (String) -> Void)?
    private var onCallAnswered: (@Sendable (UUID) -> Void)?

    public init(bundle: Bundle = .main) {
        self.bundle = bundle
        super.init()
    }

    public func activateIfEnabled(
        onVoIPToken: @escaping @Sendable (String) -> Void,
        onCallAnswered: @escaping @Sendable (UUID) -> Void
    ) {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else { return }
        self.onVoIPToken = onVoIPToken
        self.onCallAnswered = onCallAnswered

        let config = CXProviderConfiguration()
        config.supportsVideo = false
        config.maximumCallGroups = 1
        config.maximumCallsPerCallGroup = 1
        config.supportedHandleTypes = [.generic]

        let cxProvider = CXProvider(configuration: config)
        cxProvider.setDelegate(self, queue: nil)
        self.provider = cxProvider

        let registry = PKPushRegistry(queue: .main)
        registry.delegate = self
        registry.desiredPushTypes = [.voIP]
        self.pushRegistry = registry
    }

    public func reportIncomingRing(_ payload: IncomingRingPayload, completion: @escaping @Sendable (Error?) -> Void) {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle), let provider else {
            completion(nil)
            return
        }
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: payload.handleTitle)
        update.localizedCallerName = payload.handleTitle
        update.hasVideo = payload.hasVideo
        provider.reportNewIncomingCall(with: payload.callUUID, update: update) { error in
            completion(error)
        }
    }
}

extension CallKitPushKitBridge: CXProviderDelegate {
    nonisolated public func providerDidReset(_ provider: CXProvider) {}

    nonisolated public func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        let uuid = action.callUUID
        Task { @MainActor in
            self.onCallAnswered?(uuid)
        }
        action.fulfill()
    }

    nonisolated public func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        action.fulfill()
    }
}

private struct VoIPCompletionBox: @unchecked Sendable {
    let run: () -> Void
}

extension CallKitPushKitBridge: PKPushRegistryDelegate {
    nonisolated public func pushRegistry(
        _ registry: PKPushRegistry,
        didUpdate pushCredentials: PKPushCredentials,
        for type: PKPushType
    ) {
        guard type == .voIP else { return }
        let token = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
        Task { @MainActor in
            self.onVoIPToken?(token)
        }
    }

    nonisolated public func pushRegistry(
        _ registry: PKPushRegistry,
        didReceiveIncomingPushWith payload: PKPushPayload,
        for type: PKPushType,
        completion: @escaping () -> Void
    ) {
        guard type == .voIP else {
            completion()
            return
        }
        let title = (payload.dictionaryPayload["callerName"] as? String) ?? "Ferni"
        let callUUID = UUID()
        let finish = VoIPCompletionBox(run: completion)
        Task { @MainActor in
            self.reportIncomingRing(IncomingRingPayload(callUUID: callUUID, handleTitle: title)) { _ in
                finish.run()
            }
        }
    }
}
#endif
