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
/// - Enforces at most one chip per call, automatic 30-minute TTL expiry, and sticky fail-closed crisis suppression.
/// - Screens server-supplied labels against standing decision D2 (zero "AI").
/// - Clears immediately on tap, expiry, crisis, or call end.
@MainActor
@Observable
public final class ConnectInviteController {
    nonisolated public static let ttlSeconds: TimeInterval = 30 * 60
    nonisolated public static let supportedIntegrations: Set<String> = ["calendar"]

    public private(set) var activeOffer: ConnectInviteOffer?
    @ObservationIgnored private var offeredThisCall = false
    @ObservationIgnored private var crisisThisCall = false
    @ObservationIgnored private var expiryTask: Task<Void, Never>?
    @ObservationIgnored private let ttl: TimeInterval

    public init(ttlSeconds: TimeInterval = ConnectInviteController.ttlSeconds) {
        self.ttl = max(0, ttlSeconds)
    }

    nonisolated public static func isValidToken(_ token: String) -> Bool {
        guard token.count == 43 else { return false }
        return token.unicodeScalars.allSatisfy { scalar in
            (scalar >= "A" && scalar <= "Z")
                || (scalar >= "a" && scalar <= "z")
                || (scalar >= "0" && scalar <= "9")
                || scalar == "-" || scalar == "_"
        }
    }

    nonisolated static func containsAIWord(_ text: String) -> Bool {
        text.range(of: #"(?i)(?<![A-Za-z])(AI|A\.I\.|artificial intelligence)(?![A-Za-z])"#, options: .regularExpression) != nil
    }

    nonisolated public static func parse(
        json: [String: Any],
        now: Date = Date(),
        ttlSeconds: TimeInterval = ConnectInviteController.ttlSeconds
    ) -> ConnectInviteOffer? {
        guard (json["type"] as? String) == "connect_invite",
              let integration = (json["integration"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              supportedIntegrations.contains(integration),
              let invite = json["invite"] as? String,
              isValidToken(invite) else {
            return nil
        }
        let rawLabel = (json["label"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let label = (!rawLabel.isEmpty && rawLabel.count <= 60 && !containsAIWord(rawLabel))
            ? rawLabel
            : "Connect Google Calendar"
        let consentLine = "Opens Google Calendar sign-in so Ferni can check your schedule."
        return ConnectInviteOffer(
            integration: integration,
            invite: invite,
            label: label,
            consentLine: consentLine,
            expiresAt: now.addingTimeInterval(max(0, ttlSeconds))
        )
    }

    @discardableResult
    public func receive(json: [String: Any], now: Date = Date(), hadCrisis: Bool) -> Bool {
        if hadCrisis {
            markCrisis()
            return false
        }
        guard !crisisThisCall, !offeredThisCall,
              let offer = Self.parse(json: json, now: now, ttlSeconds: ttl) else {
            return false
        }
        offeredThisCall = true
        activeOffer = offer
        scheduleExpiry(after: ttl)
        return true
    }

    /// Sticky for the rest of the call: clears any active offer and blocks subsequent offers.
    public func markCrisis() {
        crisisThisCall = true
        expiryTask?.cancel()
        expiryTask = nil
        activeOffer = nil
    }

    /// Spends the chip on tap and returns the `/connect#i=<invite>` URL, or nil if expired/absent/crisis.
    public func consume(baseURL: URL, now: Date = Date()) -> URL? {
        expiryTask?.cancel()
        expiryTask = nil
        guard let offer = activeOffer else { return nil }
        activeOffer = nil
        guard !crisisThisCall, now < offer.expiresAt else { return nil }
        return offer.url(baseURL: baseURL)
    }

    public func expireIfNeeded(now: Date = Date()) {
        if let offer = activeOffer, now >= offer.expiresAt {
            expiryTask?.cancel()
            expiryTask = nil
            activeOffer = nil
        }
    }

    public func dismiss() {
        expiryTask?.cancel()
        expiryTask = nil
        activeOffer = nil
    }

    public func resetForCall() {
        expiryTask?.cancel()
        expiryTask = nil
        activeOffer = nil
        offeredThisCall = false
        crisisThisCall = false
    }

    private func scheduleExpiry(after seconds: TimeInterval) {
        expiryTask?.cancel()
        expiryTask = Task { [weak self] in
            let nanos = UInt64(max(0, seconds) * 1_000_000_000)
            try? await Task.sleep(nanoseconds: nanos)
            guard !Task.isCancelled else { return }
            self?.activeOffer = nil
            self?.expiryTask = nil
        }
    }
}
