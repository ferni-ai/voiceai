import Foundation
import Observation

/// Mirror of `IOS_CONNECT_CHIP` (#3331, off by default). Reads `FerniConnectChip`
/// from Info.plist. When off, in-call `connect_invite` signals are ignored.
public enum ConnectChipFlag: Sendable {
    public static let infoKey = "FerniConnectChip"

    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// An in-call one-tap integration connect offer pushed over the room data channel (#3331).
public struct ConnectInviteOffer: Equatable, Sendable {
    public let integration: String
    public let invite: String
    public let label: String
    public let consentLine: String
    public let expiresAt: Date

    public init(integration: String, invite: String, label: String, consentLine: String, expiresAt: Date) {
        self.integration = integration
        self.invite = invite
        self.label = label
        self.consentLine = consentLine
        self.expiresAt = expiresAt
    }

    /// Builds `<baseURL>/connect#i=<invite>` keeping the single-use invite strictly in the URL fragment.
    public func url(baseURL: URL) -> URL? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else { return nil }
        components.path = "/connect"
        components.query = nil
        components.fragment = "i=\(invite)"
        return components.url
    }
}

/// Pure controller for the in-call Connect chip (#3331):
/// - Validates the 43-character base64url invite token (matching `connect-invites.ts`).
/// - Enforces at most one chip per call, 30-minute TTL, and fail-closed crisis suppression.
/// - Clears immediately on tap, expiry, crisis, or call end.
@MainActor
@Observable
public final class ConnectInviteController {
    nonisolated public static let ttlSeconds: TimeInterval = 30 * 60
    nonisolated public static let supportedIntegrations: Set<String> = ["calendar"]

    public private(set) var activeOffer: ConnectInviteOffer?
    private var offeredThisCall = false

    public init() {}

    nonisolated public static func isValidToken(_ token: String) -> Bool {
        guard token.count == 43 else { return false }
        return token.unicodeScalars.allSatisfy { scalar in
            (scalar >= "A" && scalar <= "Z")
                || (scalar >= "a" && scalar <= "z")
                || (scalar >= "0" && scalar <= "9")
                || scalar == "-" || scalar == "_"
        }
    }

    nonisolated public static func parse(json: [String: Any], now: Date = Date()) -> ConnectInviteOffer? {
        guard (json["type"] as? String) == "connect_invite",
              let integration = (json["integration"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              supportedIntegrations.contains(integration),
              let invite = json["invite"] as? String,
              isValidToken(invite) else {
            return nil
        }
        let rawLabel = (json["label"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let label = (rawLabel?.isEmpty == false && (rawLabel?.count ?? 0) <= 60)
            ? rawLabel!
            : "Connect Google Calendar"
        let consentLine = "Opens Google Calendar sign-in so Ferni can check your schedule."
        return ConnectInviteOffer(
            integration: integration,
            invite: invite,
            label: label,
            consentLine: consentLine,
            expiresAt: now.addingTimeInterval(ttlSeconds)
        )
    }

    @discardableResult
    public func receive(json: [String: Any], now: Date = Date(), hadCrisis: Bool) -> Bool {
        if hadCrisis {
            activeOffer = nil
            return false
        }
        guard !offeredThisCall, let offer = Self.parse(json: json, now: now) else { return false }
        offeredThisCall = true
        activeOffer = offer
        return true
    }

    /// Spends the chip on tap and returns the `/connect#i=<invite>` URL, or nil if expired/absent.
    public func consume(baseURL: URL, now: Date = Date()) -> URL? {
        guard let offer = activeOffer else { return nil }
        activeOffer = nil
        guard now < offer.expiresAt else { return nil }
        return offer.url(baseURL: baseURL)
    }

    public func expireIfNeeded(now: Date = Date()) {
        if let offer = activeOffer, now >= offer.expiresAt {
            activeOffer = nil
        }
    }

    public func dismiss() { activeOffer = nil }

    public func resetForCall() {
        activeOffer = nil
        offeredThisCall = false
    }
}
