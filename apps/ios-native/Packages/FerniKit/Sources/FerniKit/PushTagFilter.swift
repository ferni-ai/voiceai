import Foundation
import Security
#if canImport(UserNotifications)
import UserNotifications
#endif

/// Shared Keychain coordinates used by both the main Ferni app (`PushStore`)
/// and `FerniNotificationService` (`UNNotificationServiceExtension`).
///
/// Both targets declare `com.apple.security.application-groups` with
/// `group.com.sethdford.ferni`. On iOS, Keychain Services treats declared App
/// Group identifiers as valid `kSecAttrAccessGroup` values directly (without
/// a Team ID prefix) and leaves the main app's default Keychain access group
/// (used by Firebase Auth) unchanged.
public enum PushKeychainConfig {
    public static let accessGroup = "group.com.sethdford.ferni"
    public static let service = "com.sethdford.ferni"
    public static let bindingAccount = "ferni.push.binding"
    public static let recipientTagAccount = "ferni.push.recipientTag"
}

/// Thin wrapper over Security.framework Keychain CRUD so tests can verify
/// access groups, accessibility attributes, migration, and error handling
/// without requiring signed App Group entitlements in unsigned simulator runs.
protocol KeychainOperations: Sendable {
    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?)
    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus
    func add(_ query: [String: Any]) -> OSStatus
    func delete(_ query: [String: Any]) -> OSStatus
}

struct LiveKeychainOperations: KeychainOperations {
    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?) {
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        return (status, item as? Data)
    }

    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
        SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    }

    func add(_ query: [String: Any]) -> OSStatus {
        SecItemAdd(query as CFDictionary, nil)
    }

    func delete(_ query: [String: Any]) -> OSStatus {
        SecItemDelete(query as CFDictionary)
    }
}

/// Storage for the currently signed-in account's opaque push `recipientTag`.
public protocol PushRecipientTagStore: Sendable {
    func load() -> String?
    func save(_ tag: String?)
    func clear()
}

public extension PushRecipientTagStore {
    func clear() { save(nil) }
}

/// Persists/clears the active `recipientTag` in the shared App Group Keychain
/// with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` so the notification
/// service extension can verify pushes while the device is locked after first unlock.
public struct KeychainPushRecipientTagStore: PushRecipientTagStore {
    private let service: String
    private let account: String
    private let accessGroup: String?
    private let ops: any KeychainOperations

    public init(
        service: String = PushKeychainConfig.service,
        account: String = PushKeychainConfig.recipientTagAccount,
        accessGroup: String? = PushKeychainConfig.accessGroup
    ) {
        self.service = service
        self.account = account
        self.accessGroup = accessGroup
        self.ops = LiveKeychainOperations()
    }

    init(
        service: String = PushKeychainConfig.service,
        account: String = PushKeychainConfig.recipientTagAccount,
        accessGroup: String? = PushKeychainConfig.accessGroup,
        ops: any KeychainOperations
    ) {
        self.service = service
        self.account = account
        self.accessGroup = accessGroup
        self.ops = ops
    }

    /// Reads the active tag from the shared Keychain. Fails closed (`nil`) on
    /// missing items, malformed data, or any Keychain error.
    public func load() -> String? {
        var query = base()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        let result = ops.copyMatching(query)
        guard result.status == errSecSuccess,
              let data = result.data,
              let raw = String(data: data, encoding: .utf8)
        else { return nil }
        return PushTagFilter.normalizedTag(raw)
    }

    /// Saves a non-empty tag into the shared Keychain, or deletes the item when
    /// `tag` is `nil` or invalid (sign-out / unbind / account switch).
    public func save(_ tag: String?) {
        guard let normalized = PushTagFilter.normalizedTag(tag) else {
            clear()
            return
        }
        let data = Data(normalized.utf8)
        let update: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        if ops.update(base(), attributes: update) == errSecItemNotFound {
            var add = base()
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            _ = ops.add(add)
        }
    }

    public func clear() {
        _ = ops.delete(base())
    }

    private func base() -> [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        if let accessGroup {
            query[kSecAttrAccessGroup as String] = accessGroup
        }
        return query
    }
}

/// Why an incoming push was suppressed (safe to log; contains no account data or tags).
public enum PushSuppressionReason: Equatable, Sendable {
    case noActiveRecipientTag
    case missingPayloadTag
    case tagMismatch
}

/// Outcome of comparing an incoming APNs payload against the active account's tag.
public enum PushFilterDecision: Equatable, Sendable {
    case allow
    case suppress(PushSuppressionReason)
}

/// Fail-closed recipient tag filter shared by `FerniKit` and `FerniNotificationService`.
public enum PushTagFilter {
    /// Short APNs top-level key sent by the backend (`src/services/apns-sender.ts`).
    public static let shortPayloadKey = "r"
    /// Explicit key alias accepted alongside `"r"`.
    public static let fullPayloadKey = "recipientTag"

    /// Returns the tag if it is a non-empty string with no leading/trailing whitespace.
    public static func normalizedTag(_ raw: Any?) -> String? {
        guard let string = raw as? String,
              !string.isEmpty,
              string.trimmingCharacters(in: .whitespacesAndNewlines) == string
        else { return nil }
        return string
    }

    /// Extracts the incoming recipient tag from APNs `userInfo`.
    /// Checks `"r"` (production backend key) and `"recipientTag"`. Fails closed
    /// (`nil`) if absent, empty, non-string, whitespace-padded, or if both keys
    /// are present with conflicting values.
    public static func payloadTag(from userInfo: [AnyHashable: Any]) -> String? {
        let hasShort = userInfo[shortPayloadKey] != nil
        let hasFull = userInfo[fullPayloadKey] != nil
        let shortTag = normalizedTag(userInfo[shortPayloadKey])
        let fullTag = normalizedTag(userInfo[fullPayloadKey])

        if hasShort && shortTag == nil { return nil }
        if hasFull && fullTag == nil { return nil }

        switch (shortTag, fullTag) {
        case let (s?, f?):
            return constantTimeEquals(s, f) ? s : nil
        case let (s?, nil):
            return s
        case let (nil, f?):
            return f
        case (nil, nil):
            return nil
        }
    }

    /// Evaluates whether a push with `userInfo` may be displayed to the account
    /// identified by `activeTag`. Always fails closed unless both tags exist and match.
    public static func evaluate(
        userInfo: [AnyHashable: Any],
        activeTag: String?
    ) -> PushFilterDecision {
        guard let expected = normalizedTag(activeTag) else {
            return .suppress(.noActiveRecipientTag)
        }
        guard let incoming = payloadTag(from: userInfo) else {
            return .suppress(.missingPayloadTag)
        }
        return constantTimeEquals(incoming, expected) ? .allow : .suppress(.tagMismatch)
    }

    private static func constantTimeEquals(_ lhs: String, _ rhs: String) -> Bool {
        let a = Array(lhs.utf8)
        let b = Array(rhs.utf8)
        guard a.count == b.count else { return false }
        var diff: UInt8 = 0
        for i in 0..<a.count {
            diff |= a[i] ^ b[i]
        }
        return diff == 0
    }
}

#if canImport(UserNotifications)
public extension PushTagFilter {
    /// Filters an incoming `UNNotificationContent` against `activeTag`.
    ///
    /// - When `.allow`, returns the original content unchanged.
    /// - When `.suppress`, returns an empty `UNNotificationContent()` (blank alert,
    ///   no sound, no badge, no attachments, empty `userInfo`). With Apple's managed
    ///   `com.apple.developer.usernotifications.filtering` entitlement, iOS drops
    ///   empty content silently without presenting a banner; without it, returning
    ///   empty content still prevents leaking alert text or payload metadata across accounts.
    static func filterContent(
        _ content: UNNotificationContent,
        activeTag: String?
    ) -> (decision: PushFilterDecision, content: UNNotificationContent) {
        let decision = evaluate(userInfo: content.userInfo, activeTag: activeTag)
        switch decision {
        case .allow:
            return (.allow, content)
        case .suppress:
            return (decision, UNNotificationContent())
        }
    }
}
#endif
