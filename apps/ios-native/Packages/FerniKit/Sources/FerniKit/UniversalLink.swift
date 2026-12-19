import Foundation
import Observation

/// Verified Universal Links on `https://app.ferni.ai` matching
/// `apps/web/scripts/apple-app-site-association.ts` (`APP_LINK_COMPONENTS`).
///
/// Strict allowlist:
/// - `/grow/<code>`, `/?ref=<code>`, `/?referral=<code>` -> `.referral(code:canonicalURL:)`
/// - `/p/<id>` -> `.approval(id:canonicalURL:)`
/// Everything else (`/auth/*`, `/__/auth/*`, `/privacy`, traversal) returns `nil`.
public enum UniversalLink: Equatable, Sendable {
    case referral(code: String, canonicalURL: URL)
    case approval(id: String, canonicalURL: URL)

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

        if path.hasPrefix("/p/") {
            let id = String(path.dropFirst("/p/".count))
            guard isSafeApprovalID(id), let canonical = URL(string: "https://\(allowedHost)/p/\(id)") else {
                return nil
            }
            return .approval(id: id, canonicalURL: canonical)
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

    private static func isSafeApprovalID(_ value: String) -> Bool {
        guard !value.isEmpty, value.count <= 128, !value.contains("..") else { return false }
        return value.unicodeScalars.allSatisfy { s in
            (s.value >= 48 && s.value <= 57)
                || (s.value >= 65 && s.value <= 90)
                || (s.value >= 97 && s.value <= 122)
                || s.value == 45 || s.value == 46 || s.value == 95 // - . _
        }
    }
}

/// Retains verified referral codes and approval IDs arriving via Universal Links
/// (`onContinueUserActivity`) so no code or ID is ever dropped on the floor.
@MainActor
@Observable
public final class UniversalLinkStore {
    public static let shared = UniversalLinkStore()

    public private(set) var pendingReferralCode: String?
    public private(set) var pendingApprovalID: String?
    public private(set) var lastCanonicalURL: URL?

    public init() {}

    @discardableResult
    public func handle(_ url: URL) -> UniversalLink? {
        guard let link = UniversalLink.parse(url) else { return nil }
        switch link {
        case .referral(let code, let canonical):
            pendingReferralCode = code
            lastCanonicalURL = canonical
        case .approval(let id, let canonical):
            pendingApprovalID = id
            lastCanonicalURL = canonical
        }
        return link
    }

    public func clear() {
        pendingReferralCode = nil
        pendingApprovalID = nil
        lastCanonicalURL = nil
    }
}
