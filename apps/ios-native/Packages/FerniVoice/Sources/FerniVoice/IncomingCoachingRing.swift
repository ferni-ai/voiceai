import FerniKit
import Foundation

/// Wire payload matching `POST /api/push/voip-tokens` (`src/services/voip-ring-push.ts`).
public struct VoipTokenRegistrationPayload: Codable, Equatable, Sendable {
    public let platform: String
    public let token: String
    public let bundleId: String
    public let environment: String
    public let appVersion: String
    public let optedIn: Bool

    public init(
        token: String,
        bundleId: String,
        environment: String,
        appVersion: String,
        optedIn: Bool
    ) {
        self.platform = "ios"
        self.token = token.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        self.bundleId = bundleId
        self.environment = environment
        self.appVersion = appVersion
        self.optedIn = optedIn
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
