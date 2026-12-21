import FerniKit
import Foundation
#if canImport(Intents) && os(iOS)
import Intents
#endif

/// Dedicated off-by-default flag for iOS PushKit VoIP + CallKit coaching rings (`IOS_VOIP_CALLKIT_RING`).
public enum VoipCallkitRingFlag {
    public static let infoKey = "FerniVoipCallkitRing"

    public static func isOn(info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        guard let raw = info?[infoKey] else { return false }
        if let flag = raw as? Bool { return flag }
        if let str = raw as? String {
            return ["yes", "true", "1", "on"].contains(str.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
        }
        return false
    }
}

/// Real OS Focus state, stored quiet-hours preferences, and per-person opt-in state (fails closed).
/// Opt-in is strictly keyed per `uid` so another person signing in on the same phone never inherits it.
public enum CoachingRingDeviceState {
    public static let optedInKeyPrefix = "ferni.coachingRing.optedIn."
    public static let quietStartHourKey = "ferni.coachingRing.quietStartHour"
    public static let quietEndHourKey = "ferni.coachingRing.quietEndHour"

    public static func optedInKey(for uid: String) -> String { "\(optedInKeyPrefix)\(uid)" }

    public static func isOptedIn(uid: String?, defaults: UserDefaults = .standard) -> Bool {
        guard let uid, !uid.isEmpty else { return false }
        return defaults.bool(forKey: optedInKey(for: uid))
    }

    public static func setOptedIn(_ optedIn: Bool, uid: String?, defaults: UserDefaults = .standard) {
        guard let uid, !uid.isEmpty else { return }
        if optedIn { defaults.set(true, forKey: optedInKey(for: uid)) }
        else { defaults.removeObject(forKey: optedInKey(for: uid)) }
    }

    public static func forget(uid: String, defaults: UserDefaults = .standard) {
        guard !uid.isEmpty else { return }
        defaults.removeObject(forKey: optedInKey(for: uid))
    }

    /// Requests Focus authorization when opting in so `isFocusActive()` can read real OS Focus state.
    public static func requestFocusAuthorizationIfNeeded() {
        #if canImport(Intents) && os(iOS)
        guard INFocusStatusCenter.default.authorizationStatus == .notDetermined else { return }
        INFocusStatusCenter.default.requestAuthorization { _ in }
        #endif
    }

    /// Reads iOS Focus status via `INFocusStatusCenter`. Fails closed (`true`) if unavailable/unauthorized.
    public static func isFocusActive() -> Bool {
        #if canImport(Intents) && os(iOS)
        guard INFocusStatusCenter.default.authorizationStatus == .authorized else { return true }
        return INFocusStatusCenter.default.focusStatus.isFocused ?? true
        #else
        return true
        #endif
    }

    public static func isInQuietHours(now: Date = .now, defaults: UserDefaults = .standard, calendar: Calendar = .current) -> Bool {
        let start = (defaults.object(forKey: quietStartHourKey) as? Int) ?? 22
        let end = (defaults.object(forKey: quietEndHourKey) as? Int) ?? 8
        let hour = calendar.component(.hour, from: now)
        if start == end { return false }
        return start < end ? (hour >= start && hour < end) : (hour >= start || hour < end)
    }
}

/// Wire payload matching `POST /api/push/voip-tokens` (`src/services/voip-ring-push.ts`).
public struct VoipTokenRegistrationPayload: Codable, Equatable, Sendable {
    public let platform: String
    public let token: String
    public let bundleId: String
    public let environment: String
    public let appVersion: String
    public let optedIn: Bool
    public let focusActive: Bool?

    public init(token: String, bundleId: String, environment: String, appVersion: String, optedIn: Bool, focusActive: Bool? = nil) {
        self.platform = "ios"
        self.token = token.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        self.bundleId = bundleId
        self.environment = environment
        self.appVersion = appVersion
        self.optedIn = optedIn
        self.focusActive = focusActive
    }
}

/// Uploads and removes PushKit VoIP device tokens via `POST` / `DELETE /api/push/voip-tokens`.
public struct VoipTokenRegistrar: Sendable {
    private struct UnregisterBody: Encodable, Sendable { let token: String }
    public init() {}

    @discardableResult
    public func register(_ payload: VoipTokenRegistrationPayload, using api: FerniAPI) async -> Bool {
        (try? await api.data("/api/push/voip-tokens", method: "POST", json: payload)) != nil
    }

    @discardableResult
    public func unregister(token: String, using api: FerniAPI) async -> Bool {
        let normalized = token.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty else { return false }
        return (try? await api.data("/api/push/voip-tokens", method: "DELETE", json: UnregisterBody(token: normalized))) != nil
    }
}

/// Sanitized incoming coaching ring parsed from a PushKit VoIP payload (zero PII on Lock Screen).
public struct CoachingRingRequest: Equatable, Sendable {
    public let ringID: String
    public let callerName: String
    public let personaID: String

    public init(ringID: String, callerName: String?, personaID: String?) {
        self.ringID = ringID
        self.callerName = Self.sanitizeCallerTitle(callerName)
        let trimmedPersona = personaID?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.personaID = trimmedPersona.isEmpty ? "ferni" : trimmedPersona
    }

    public static func parse(payload: [AnyHashable: Any]) -> CoachingRingRequest? {
        guard (payload["kind"] as? String) == "coaching_ring",
              let ringID = (payload["ringId"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !ringID.isEmpty else { return nil }
        return CoachingRingRequest(ringID: ringID, callerName: payload["callerName"] as? String, personaID: payload["personaId"] as? String)
    }

    public static func sanitizeCallerTitle(_ raw: String?) -> String {
        let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !trimmed.isEmpty, trimmed.count <= 28 else { return "Ferni" }
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: " .'-"))
        return trimmed.unicodeScalars.allSatisfy({ allowed.contains($0) }) ? trimmed : "Ferni"
    }
}

public enum CoachingRingDecision: Equatable, Sendable {
    case allow, flagOff, notOptedIn, crisisCooldown, focusActive, quietHours, callActive
}

/// Pure fail-closed policy mirroring `src/services/voip-ring-push.ts`.
public enum CoachingRingPolicy: Sendable {
    public static func evaluate(
        enabled: Bool, optedIn: Bool, hadCrisis: Bool,
        focusActive: Bool = false, inQuietHours: Bool = false, callActive: Bool = false
    ) -> CoachingRingDecision {
        guard enabled else { return .flagOff }
        guard optedIn else { return .notOptedIn }
        guard !hadCrisis else { return .crisisCooldown }
        guard !focusActive else { return .focusActive }
        guard !inQuietHours else { return .quietHours }
        guard !callActive else { return .callActive }
        return .allow
    }
}

/// Coordinates opt-in CallKit incoming coaching rings and their unified lifecycle with `CallSession`.
@MainActor
public final class IncomingCoachingRingCoordinator {
    public private(set) var pendingRing: CoachingRingRequest?
    public private(set) var activeCallUUID: UUID?
    public init() {}

    @discardableResult
    public func handleIncomingRequest(
        _ request: CoachingRingRequest, enabled: Bool, optedIn: Bool,
        focusActive: Bool = false, inQuietHours: Bool = false, call: CallSession
    ) -> CoachingRingRequest? {
        let decision = CoachingRingPolicy.evaluate(
            enabled: enabled, optedIn: optedIn,
            hadCrisis: CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis,
            focusActive: focusActive, inQuietHours: inQuietHours, callActive: call.isActive
        )
        guard decision == .allow else { return nil }
        pendingRing = request
        return request
    }

    @discardableResult
    public func handleIncomingPayload(
        _ payload: [AnyHashable: Any], enabled: Bool, optedIn: Bool,
        focusActive: Bool = false, inQuietHours: Bool = false, call: CallSession
    ) -> CoachingRingRequest? {
        guard let request = CoachingRingRequest.parse(payload: payload) else { return nil }
        return handleIncomingRequest(
            request, enabled: enabled, optedIn: optedIn,
            focusActive: focusActive, inQuietHours: inQuietHours, call: call
        )
    }

    /// Answer callback invoked by `CoachingRingPushKitBridge`: launches a live voice call and binds `callUUID`.
    /// Returns `false` if a crisis or active call intervened since the push arrived (caller must fail the CallKit action).
    @discardableResult
    public func acceptPendingRing(
        callUUID: UUID = UUID(), call: CallSession, prepare: (@MainActor () async -> Bool)? = nil
    ) -> Bool {
        guard let ring = pendingRing else { return false }
        pendingRing = nil
        guard !CrisisMarker.thisCall, !CrisisMarker.latestCallHadCrisis, !call.isActive else {
            activeCallUUID = nil
            return false
        }
        activeCallUUID = callUUID
        call.start(personaID: ring.personaID, prepare: prepare)
        return true
    }

    /// Invoked when CallKit ends a ring or answered call: clears state and ends the linked `CallSession` if active.
    public func handleCallKitEnd(callUUID: UUID, call: CallSession?) async {
        let wasLinked = (activeCallUUID == callUUID)
        if wasLinked { activeCallUUID = nil }
        pendingRing = nil
        if wasLinked, let call, call.isActive {
            await call.end()
        }
    }

    /// Invoked when `CallSession` ends first: returns the CallKit UUID to report ended (if any) and clears it.
    public func consumeActiveCallUUIDForSessionEnd() -> UUID? {
        defer { activeCallUUID = nil }
        return activeCallUUID
    }

    public func declinePendingRing() { pendingRing = nil }
}
