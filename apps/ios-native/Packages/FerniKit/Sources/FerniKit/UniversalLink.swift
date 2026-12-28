import Foundation
import Observation
import OSLog

/// Verified referral Universal Links on `https://app.ferni.ai`, matching the
/// exact allowlist in `apps/web/scripts/apple-app-site-association.ts`:
/// - `/grow/<code>`
/// - `/?ref=<code>`
/// - `/?referral=<code>`
///
/// Everything else (`/p/*`, `/auth/*`, `/__/auth/*`, `/privacy`, traversal) returns `nil`
/// and remains on the web.
public enum UniversalLink: Equatable, Sendable {
    case referral(code: String, canonicalURL: URL)

    public static let allowedHost = "app.ferni.ai"

    public static func parse(_ url: URL) -> UniversalLink? {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.scheme?.lowercased() == "https",
              components.host?.lowercased() == allowedHost
        else { return nil }

        let path = components.path
        if path.hasPrefix("/grow/") {
            let code = String(path.dropFirst("/grow/".count))
            guard isSafeCode(code), let canonical = URL(string: "https://\(allowedHost)/grow/\(code)") else {
                return nil
            }
            return .referral(code: code, canonicalURL: canonical)
        }

        if path == "/" || path.isEmpty {
            let items = components.queryItems ?? []
            if let raw = items.first(where: { $0.name == "ref" || $0.name == "referral" })?.value,
               isSafeCode(raw),
               let canonical = URL(string: "https://\(allowedHost)/grow/\(raw)")
            {
                return .referral(code: raw, canonicalURL: canonical)
            }
            return nil
        }

        return nil
    }

    private static func isSafeCode(_ value: String) -> Bool {
        guard !value.isEmpty, value.count <= 64 else { return false }
        return value.unicodeScalars.allSatisfy { s in
            (s.value >= 48 && s.value <= 57)     // 0-9
                || (s.value >= 65 && s.value <= 90) // A-Z
                || (s.value >= 97 && s.value <= 122) // a-z
                || s.value == 45 || s.value == 95 // - _
        }
    }
}

/// Persists an incoming referral invite code across cold launch until Firebase sign-in
/// finishes, then redeems it end-to-end against `POST /api/seeds/referral`.
@MainActor
@Observable
public final class UniversalLinkStore {
    public static let shared = UniversalLinkStore()
    public nonisolated static let storageKey = "ferni.pendingReferralCode"

    public enum ReferralOutcome: Equatable, Sendable {
        /// Server accepted `POST /api/seeds/referral` (2xx) and cleared the pending code.
        case redeemed
        /// No pending code, or server rejected it permanently (400/404/409: invalid, self, or already referred).
        case alreadyHandled
        /// Not signed in yet; code remains persisted to redeem once sign-in finishes.
        case deferred
        /// Transient network/server error; code remains persisted for retry.
        case failed
    }

    private let defaults: UserDefaults
    private let log = Logger(subsystem: "com.sethdford.ferni", category: "universal-links")

    public private(set) var pendingReferralCode: String?
    public private(set) var lastCanonicalURL: URL?

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        self.pendingReferralCode = defaults.string(forKey: Self.storageKey)
    }

    @discardableResult
    public func handle(_ url: URL) -> UniversalLink? {
        guard let link = UniversalLink.parse(url) else { return nil }
        switch link {
        case .referral(let code, let canonical):
            pendingReferralCode = code
            lastCanonicalURL = canonical
            defaults.set(code, forKey: Self.storageKey)
        }
        return link
    }

    /// Redeems any pending referral code via `POST /api/seeds/referral` (`seeds-routes.ts`).
    @discardableResult
    public func redeemPendingReferral(api: FerniAPI, uid: String?) async -> ReferralOutcome {
        guard let code = pendingReferralCode, !code.isEmpty else { return .alreadyHandled }
        guard let uid, !uid.isEmpty else { return .deferred }

        struct Body: Encodable, Sendable { let referralCode: String }
        struct Answer: Decodable { let success: Bool? }
        do {
            let data = try await api.data("/api/seeds/referral", method: "POST", json: Body(referralCode: code))
            let answer = try? JSONDecoder().decode(Answer.self, from: data)
            clear()
            return answer?.success == true ? .redeemed : .alreadyHandled
        } catch FerniAPIError.status(let status) where [400, 404].contains(status) {
            clear()
            return .alreadyHandled
        } catch FerniAPIError.notSignedIn {
            return .deferred
        } catch {
            log.error("Referral redemption deferred after error: \(String(describing: error), privacy: .public)")
            return .failed
        }
    }

    public func clear() {
        pendingReferralCode = nil
        lastCanonicalURL = nil
        defaults.removeObject(forKey: Self.storageKey)
    }
}
