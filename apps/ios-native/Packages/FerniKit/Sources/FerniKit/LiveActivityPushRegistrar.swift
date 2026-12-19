import Foundation
import OSLog

/// Registers and unregisters iOS ActivityKit Live Activity push-to-start tokens
/// (`Activity<CallActivityAttributes>.pushToStartTokenUpdates`) against the
/// canonical `/api/push/devices` endpoint with `tokenKind: "live_activity_start"`.
///
/// Safety & privacy guarantees:
/// - Gated off by default unless `enabled` (`LivingCraftFlag.isOn()`) is true.
/// - Fail-closed on crisis (`hadCrisis == true`) or sign-out (`uid == nil`): refuses
///   new registration and unregisters any currently bound token.
/// - Deduplicates identical `(uid, hexToken)` pairs and never logs the raw token.
@MainActor
public final class LiveActivityPushRegistrar {
    private let api: FerniAPI
    private let enabled: Bool
    private let bundleID: String
    private let environment: String
    private let appVersion: String
    private let log = Logger(subsystem: "com.sethdford.ferni", category: "live-activity-push")

    public private(set) var registeredToken: String?
    public private(set) var registeredUID: String?

    public init(
        api: FerniAPI,
        enabled: Bool,
        bundleID: String = "com.sethdford.ferni",
        environment: String = "production",
        appVersion: String = "1.0"
    ) {
        self.api = api
        self.enabled = enabled
        self.bundleID = bundleID
        self.environment = environment
        self.appVersion = appVersion
    }

    /// Lowercase hex encoding of an APNs/ActivityKit push-to-start token (32...100 bytes).
    public nonisolated static func hexToken(from data: Data) -> String? {
        guard data.count >= 32, data.count <= 100 else { return nil }
        return data.map { String(format: "%02x", $0) }.joined()
    }

    @discardableResult
    public func sync(tokenData: Data?, uid: String?, hadCrisis: Bool) async -> Bool {
        guard enabled, !hadCrisis, let uid, !uid.isEmpty else {
            await unregisterIfBound()
            return false
        }
        guard let tokenData, let hex = Self.hexToken(from: tokenData) else { return false }
        if registeredUID == uid, registeredToken == hex { return true }

        if let previous = registeredToken, previous != hex {
            await sendDelete(token: previous)
        }

        struct RegisterBody: Encodable, Sendable {
            let platform = "ios"
            let tokenKind = "live_activity_start"
            let token: String
            let bundleId: String
            let environment: String
            let appVersion: String
        }

        do {
            _ = try await api.data(
                "/api/push/devices",
                method: "POST",
                json: RegisterBody(
                    token: hex,
                    bundleId: bundleID,
                    environment: environment,
                    appVersion: appVersion
                )
            )
            registeredUID = uid
            registeredToken = hex
            return true
        } catch {
            log.error("Live Activity push-to-start registration failed: \(String(describing: error), privacy: .public)")
            return false
        }
    }

    public func unregisterIfBound() async {
        guard let token = registeredToken else { return }
        registeredToken = nil
        registeredUID = nil
        await sendDelete(token: token)
    }

    private func sendDelete(token: String) async {
        struct DeleteBody: Encodable, Sendable { let token: String }
        do {
            _ = try await api.data("/api/push/devices", method: "DELETE", json: DeleteBody(token: token))
        } catch {
            log.error("Live Activity push-to-start unregister failed: \(String(describing: error), privacy: .public)")
        }
    }
}
