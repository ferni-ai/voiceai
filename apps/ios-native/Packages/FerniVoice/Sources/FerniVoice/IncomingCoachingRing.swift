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
            switch str.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "yes", "true", "1", "on": return true
            default: return false
            }
        }
        return false
    }
}

/// Reads real OS Focus state, stored quiet-hours preferences, and explicit opt-in state.
/// Fails closed when Focus authorization is not granted or opt-in is unset.
public enum CoachingRingDeviceState {
    public static let optedInKey = "ferni.coachingRing.optedIn"
    public static let quietStartHourKey = "ferni.coachingRing.quietStartHour"
    public static let quietEndHourKey = "ferni.coachingRing.quietEndHour"

    public static func isOptedIn(defaults: UserDefaults = .standard) -> Bool {
        defaults.bool(forKey: optedInKey)
    }

    /// Reads iOS Focus status via `INFocusStatusCenter`. Fails closed (`true`) if Focus status is unavailable.
    public static func isFocusActive() -> Bool {
        #if canImport(Intents) && os(iOS)
        guard INFocusStatusCenter.default.authorizationStatus == .authorized else { return true }
        return INFocusStatusCenter.default.focusStatus.isFocused ?? true
        #else
        return true
        #endif
    }

    public static func isInQuietHours(
        now: Date = .now,
        defaults: UserDefaults = .standard,
        calendar: Calendar = .current
    ) -> Bool {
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

    public init(
        token: String,
        bundleId: String,
        environment: String,
        appVersion: String,
        optedIn: Bool,
        focusActive: Bool? = nil
    ) {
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
    private struct UnregisterBody: Encodable, Sendable {
        let token: String
    }

    public init() {}

    @discardableResult
    public func register(_ payload: VoipTokenRegistrationPayload, using api: FerniAPI) async -> Bool {
        do {
            _ = try await api.data("/api/push/voip-tokens", method: "POST", json: payload)
            return true
        } catch {
            return false
        }
    }

    @discardableResult
    public func unregister(token: String, using api: FerniAPI) async -> Bool {
        let normalized = token.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty else { return false }
        do {
            _ = try await api.data("/api/push/voip-tokens", method: "DELETE", json: UnregisterBody(token: normalized))
            return true
        } catch {
            return false
        }
    }
}

/// Sanitized incoming coaching ring parsed from a PushKit VoIP payload.
/// Keeps Lock Screen / CallKit caller titles strictly minimal and free of private coaching text.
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

    /// Parses an APNs PushKit payload dictionary sent by `voip-ring-push.ts`.
    public static func parse(payload: [AnyHashable: Any]) -> CoachingRingRequest? {
        guard (payload["kind"] as? String) == "coaching_ring" else { return nil }
        let ringID = (payload["ringId"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let ringID, !ringID.isEmpty else { return nil }
        return CoachingRingRequest(
            ringID: ringID,
            callerName: payload["callerName"] as? String,
            personaID: payload["personaId"] as? String
        )
    }

    public static func sanitizeCallerTitle(_ raw: String?) -> String {
        let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !trimmed.isEmpty, trimmed.count <= 28 else { return "Ferni" }
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: " .'-"))
        guard trimmed.unicodeScalars.allSatisfy({ allowed.contains($0) }) else { return "Ferni" }
        return trimmed
    }
}

public enum CoachingRingDecision: Equatable, Sendable {
    case allow
    case flagOff
    case notOptedIn
    case crisisCooldown
    case focusActive
    case quietHours
    case callActive
}

/// Pure fail-closed policy mirroring `src/services/voip-ring-push.ts` and Android `CoachingRingPolicy`.
public enum CoachingRingPolicy: Sendable {
    public static func evaluate(
        enabled: Bool,
        optedIn: Bool,
        hadCrisis: Bool,
        focusActive: Bool = false,
        inQuietHours: Bool = false,
        callActive: Bool = false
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

/// Coordinates opt-in CallKit incoming coaching rings into `CallSession`.
/// Never rings when flag is off, user has not opted in, a call is active, Focus/quiet hours are on,
/// or a crisis occurred on this or the previous call.
@MainActor
public final class IncomingCoachingRingCoordinator {
    public private(set) var pendingRing: CoachingRingRequest?

    public init() {}

    @discardableResult
    public func handleIncomingPayload(
        _ payload: [AnyHashable: Any],
        enabled: Bool,
        optedIn: Bool,
        focusActive: Bool = false,
        inQuietHours: Bool = false,
        call: CallSession
    ) -> CoachingRingRequest? {
        let crisis = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        let decision = CoachingRingPolicy.evaluate(
            enabled: enabled,
            optedIn: optedIn,
            hadCrisis: crisis,
            focusActive: focusActive,
            inQuietHours: inQuietHours,
            callActive: call.isActive
        )
        guard decision == .allow, let request = CoachingRingRequest.parse(payload: payload) else {
            return nil
        }
        pendingRing = request
        return request
    }

    /// Answer callback invoked by `CallKitPushKitBridge`: launches a live voice call for the ring's persona.
    @discardableResult
    public func acceptPendingRing(
        call: CallSession,
        prepare: (@MainActor () async -> Bool)? = nil
    ) -> Bool {
        guard let ring = pendingRing else { return false }
        pendingRing = nil
        guard !CrisisMarker.thisCall, !CrisisMarker.latestCallHadCrisis, !call.isActive else {
            return false
        }
        call.start(personaID: ring.personaID, prepare: prepare)
        return true
    }

    public func declinePendingRing() {
        pendingRing = nil
    }
}
