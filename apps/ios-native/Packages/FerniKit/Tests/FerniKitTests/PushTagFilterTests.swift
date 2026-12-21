import Foundation
import Security
import UserNotifications
import XCTest
@testable import FerniKit

/// Cross-account push isolation (`CE-08`): recipient tag Keychain sharing,
/// migration, clearing on sign-out / account switch, and fail-closed filtering.
@MainActor
final class PushTagFilterTests: XCTestCase {
    /// In-memory Keychain backing store keyed by `(service, account, accessGroup)`.
    final class FakeKeychain: KeychainOperations, @unchecked Sendable {
        struct Key: Hashable {
            let service: String
            let account: String
            let accessGroup: String?
        }

        struct Record {
            var data: Data
            var accessible: String?
        }

        var items: [Key: Record] = [:]
        var forcedReadStatus: OSStatus?
        var deleteCount = 0

        private func key(from query: [String: Any]) -> Key {
            Key(
                service: (query[kSecAttrService as String] as? String) ?? "",
                account: (query[kSecAttrAccount as String] as? String) ?? "",
                accessGroup: query[kSecAttrAccessGroup as String] as? String
            )
        }

        func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?) {
            if let forcedReadStatus { return (forcedReadStatus, nil) }
            guard let record = items[key(from: query)] else {
                return (errSecItemNotFound, nil)
            }
            return (errSecSuccess, record.data)
        }

        func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
            let k = key(from: query)
            guard var existing = items[k] else { return errSecItemNotFound }
            if let data = attributes[kSecValueData as String] as? Data { existing.data = data }
            if let accessible = attributes[kSecAttrAccessible as String] as? String { existing.accessible = accessible }
            items[k] = existing
            return errSecSuccess
        }

        func add(_ query: [String: Any]) -> OSStatus {
            let k = key(from: query)
            guard items[k] == nil else { return errSecDuplicateItem }
            guard let data = query[kSecValueData as String] as? Data else { return errSecParam }
            items[k] = Record(
                data: data,
                accessible: query[kSecAttrAccessible as String] as? String
            )
            return errSecSuccess
        }

        func delete(_ query: [String: Any]) -> OSStatus {
            deleteCount += 1
            let k = key(from: query)
            return items.removeValue(forKey: k) != nil ? errSecSuccess : errSecItemNotFound
        }
    }

    private func makeNotificationContent(userInfo: [AnyHashable: Any]) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = "Ferni"
        content.subtitle = "Check-in"
        content.body = "I left you a note."
        content.sound = .default
        content.badge = 1
        content.userInfo = userInfo
        return content
    }

    // MARK: - PushTagFilter decisions & UNNotificationContent filtering

    func testMatchingShortPayloadKeyAllowsAndPreservesContent() {
        let content = makeNotificationContent(userInfo: ["r": "tag-account-a", "data": ["type": "ferni_checkin"]])
        let (decision, output) = PushTagFilter.filterContent(content, activeTag: "tag-account-a")
        XCTAssertEqual(decision, .allow)
        XCTAssertEqual(output.title, "Ferni")
        XCTAssertEqual(output.body, "I left you a note.")
        XCTAssertEqual(output.userInfo["r"] as? String, "tag-account-a")
        XCTAssertNotNil(output.sound)
        XCTAssertEqual(output.badge, 1)
    }

    func testMatchingRecipientTagPayloadKeyAllowsAndPreservesContent() {
        let content = makeNotificationContent(userInfo: ["recipientTag": "tag-account-a"])
        let (decision, output) = PushTagFilter.filterContent(content, activeTag: "tag-account-a")
        XCTAssertEqual(decision, .allow)
        XCTAssertEqual(output.title, "Ferni")
        XCTAssertEqual(output.body, "I left you a note.")
    }

    func testMatchingBothPayloadKeysAllows() {
        let decision = PushTagFilter.evaluate(
            userInfo: ["r": "tag-account-a", "recipientTag": "tag-account-a"],
            activeTag: "tag-account-a"
        )
        XCTAssertEqual(decision, .allow)
    }

    func testConflictingShortAndFullPayloadKeysSuppressFailClosed() {
        let content = makeNotificationContent(userInfo: ["r": "tag-account-a", "recipientTag": "tag-account-b"])
        let (decision, output) = PushTagFilter.filterContent(content, activeTag: "tag-account-a")
        XCTAssertEqual(decision, .suppress(.missingPayloadTag))
        assertSuppressed(output)
    }

    func testMismatchedTagSuppressesAndRedactsAllContent() {
        let content = makeNotificationContent(userInfo: ["r": "tag-account-a", "data": ["messageId": "secret-123"]])
        let (decision, output) = PushTagFilter.filterContent(content, activeTag: "tag-account-b")
        XCTAssertEqual(decision, .suppress(.tagMismatch))
        assertSuppressed(output)
    }

    func testMissingOrMalformedPayloadTagSuppressesFailClosed() {
        let badPayloads: [[AnyHashable: Any]] = [
            [:],
            ["r": ""],
            ["r": "   "],
            ["r": " tag-account-a "],
            ["r": 12345],
            ["recipientTag": ""],
            ["recipientTag": true],
        ]
        for payload in badPayloads {
            let content = makeNotificationContent(userInfo: payload)
            let (decision, output) = PushTagFilter.filterContent(content, activeTag: "tag-account-a")
            XCTAssertEqual(decision, .suppress(.missingPayloadTag), "payload: \(payload)")
            assertSuppressed(output)
        }
    }

    func testSignedOutOrNilActiveTagSuppressesEvenWithValidPayloadTag() {
        for activeTag in [nil, "", "   ", " tag-account-a "] {
            let content = makeNotificationContent(userInfo: ["r": "tag-account-a", "recipientTag": "tag-account-a"])
            let (decision, output) = PushTagFilter.filterContent(content, activeTag: activeTag)
            XCTAssertEqual(decision, .suppress(.noActiveRecipientTag), "activeTag: \(String(describing: activeTag))")
            assertSuppressed(output)
        }
    }

    private func assertSuppressed(_ content: UNNotificationContent, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(content.title, "", file: file, line: line)
        XCTAssertEqual(content.subtitle, "", file: file, line: line)
        XCTAssertEqual(content.body, "", file: file, line: line)
        XCTAssertNil(content.sound, file: file, line: line)
        XCTAssertNil(content.badge, file: file, line: line)
        XCTAssertTrue(content.userInfo.isEmpty, file: file, line: line)
        XCTAssertTrue(content.attachments.isEmpty, file: file, line: line)
    }

    // MARK: - Shared App Group Keychain storage & migration

    func testRecipientTagStoreUsesSharedAppGroupAndAfterFirstUnlockAccessibility() {
        let keychain = FakeKeychain()
        let store = KeychainPushRecipientTagStore(ops: keychain)

        store.save("tag-account-a")
        XCTAssertEqual(store.load(), "tag-account-a")

        let expectedKey = FakeKeychain.Key(
            service: PushKeychainConfig.service,
            account: PushKeychainConfig.recipientTagAccount,
            accessGroup: PushKeychainConfig.accessGroup
        )
        let record = keychain.items[expectedKey]
        XCTAssertEqual(record?.data, Data("tag-account-a".utf8))
        XCTAssertEqual(record?.accessible, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)

        // Updating overwrites in place.
        store.save("tag-account-b")
        XCTAssertEqual(store.load(), "tag-account-b")

        // Clearing deletes the item completely.
        store.clear()
        XCTAssertNil(store.load())
        XCTAssertNil(keychain.items[expectedKey])
    }

    func testRecipientTagStoreFailsClosedOnKeychainError() {
        let keychain = FakeKeychain()
        let store = KeychainPushRecipientTagStore(ops: keychain)
        store.save("tag-account-a")
        keychain.forcedReadStatus = errSecInteractionNotAllowed
        XCTAssertNil(store.load())
    }

    func testKeychainPushVaultMigratesLegacyBindingToAppGroupAndSyncsRecipientTag() throws {
        let keychain = FakeKeychain()
        let legacyBinding = PushBinding(
            token: "0aff",
            owner: "user-a",
            maybeOwners: [],
            optedIn: ["user-a"],
            recipientTag: "tag-user-a"
        )
        let legacyKey = FakeKeychain.Key(
            service: PushKeychainConfig.service,
            account: PushKeychainConfig.bindingAccount,
            accessGroup: nil
        )
        keychain.items[legacyKey] = FakeKeychain.Record(
            data: try JSONEncoder().encode(legacyBinding),
            accessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String
        )

        let vault = KeychainPushVault(ops: keychain)
        let loaded = vault.load()
        XCTAssertEqual(loaded, legacyBinding)

        // Migrated to shared App Group Keychain and removed from legacy non-shared Keychain.
        let sharedBindingKey = FakeKeychain.Key(
            service: PushKeychainConfig.service,
            account: PushKeychainConfig.bindingAccount,
            accessGroup: PushKeychainConfig.accessGroup
        )
        XCTAssertNotNil(keychain.items[sharedBindingKey])
        XCTAssertNil(keychain.items[legacyKey])

        // NSE tag store immediately sees the migrated tag.
        let nseTagStore = KeychainPushRecipientTagStore(ops: keychain)
        XCTAssertEqual(nseTagStore.load(), "tag-user-a")
    }

    // MARK: - Account switch & offline sign-out end-to-end with PushStore

    func testAccountSwitchAndOfflineSignOutUpdateAndClearSharedTagForNSE() async {
        final class Server: @unchecked Sendable {
            var signedIn: String? = "user-a"
            var failDeletes = false
            var failPosts = false
            var tagsByUser: [String: String] = [
                "user-a": "tag-user-a",
                "user-b": "tag-user-b",
            ]
        }

        let keychain = FakeKeychain()
        let vault = KeychainPushVault(ops: keychain)
        let nseTagStore = KeychainPushRecipientTagStore(ops: keychain)
        let server = Server()

        let push = PushStore(
            api: FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in server.signedIn }) { request in
                let method = request.httpMethod ?? ""
                if method == "DELETE" && server.failDeletes {
                    return (Data(), HTTPURLResponse(url: request.url!, statusCode: 503, httpVersion: nil, headerFields: nil)!)
                }
                if method == "POST" {
                    if server.failPosts {
                        return (Data(), HTTPURLResponse(url: request.url!, statusCode: 503, httpVersion: nil, headerFields: nil)!)
                    }
                    let tag = server.signedIn.flatMap { server.tagsByUser[$0] } ?? ""
                    let body = #"{"success":true,"recipientTag":"\#(tag)"}"#
                    return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
                }
                return (Data(#"{"success":true}"#.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
            },
            vault: vault,
            bundleID: "com.sethdford.ferni",
            environment: "sandbox",
            appVersion: "1.0.0 (7)",
            currentUID: { server.signedIn }
        )

        // 1. User A registers and opts in: NSE allows A, suppresses B.
        await push.received(deviceToken: Data([0x0a, 0xff]), uid: "user-a")
        await push.optIn(uid: "user-a")
        XCTAssertEqual(nseTagStore.load(), "tag-user-a")
        XCTAssertEqual(PushTagFilter.evaluate(userInfo: ["r": "tag-user-a"], activeTag: nseTagStore.load()), .allow)
        XCTAssertEqual(PushTagFilter.evaluate(userInfo: ["r": "tag-user-b"], activeTag: nseTagStore.load()), .suppress(.tagMismatch))

        // 2. User A signs out while OFFLINE (DELETE fails): owner remains "user-a" for later
        // server unbind, but shared recipientTag is cleared immediately so in-flight pushes drop.
        server.failDeletes = true
        let unbound = await push.unbindBeforeSignOut(uid: "user-a")
        XCTAssertFalse(unbound)
        XCTAssertEqual(push.binding.owner, "user-a")
        XCTAssertNil(push.binding.recipientTag)
        XCTAssertNil(nseTagStore.load())
        XCTAssertEqual(
            PushTagFilter.evaluate(userInfo: ["r": "tag-user-a"], activeTag: nseTagStore.load()),
            .suppress(.noActiveRecipientTag)
        )

        // 3. User B signs in (did NOT opt in) and reconciles: takes over and unbinds token; tag stays nil.
        server.failDeletes = false
        server.signedIn = "user-b"
        await push.reconcile(uid: "user-b")
        XCTAssertNil(push.binding.owner)
        XCTAssertNil(nseTagStore.load())
        XCTAssertEqual(
            PushTagFilter.evaluate(userInfo: ["r": "tag-user-b"], activeTag: nseTagStore.load()),
            .suppress(.noActiveRecipientTag)
        )

        // 4. User B opts in: tag switches to user-b; B passes, A suppressed.
        await push.optIn(uid: "user-b")
        XCTAssertEqual(nseTagStore.load(), "tag-user-b")
        XCTAssertEqual(PushTagFilter.evaluate(userInfo: ["r": "tag-user-b"], activeTag: nseTagStore.load()), .allow)
        XCTAssertEqual(PushTagFilter.evaluate(userInfo: ["r": "tag-user-a"], activeTag: nseTagStore.load()), .suppress(.tagMismatch))

        // 5. Direct account switch to user-a while OFFLINE immediately wipes B's tag.
        server.failPosts = true
        server.signedIn = "user-a"
        await push.reconcile(uid: "user-a")
        XCTAssertNil(nseTagStore.load())
        XCTAssertEqual(
            PushTagFilter.evaluate(userInfo: ["r": "tag-user-b"], activeTag: nseTagStore.load()),
            .suppress(.noActiveRecipientTag)
        )
    }

    func testReconcileWithNilUIDClearsStaleTagImmediately() async {
        let keychain = FakeKeychain()
        let vault = KeychainPushVault(ops: keychain)
        vault.save(PushBinding(token: "0aff", owner: "user-a", optedIn: ["user-a"], recipientTag: "tag-user-a"))
        let nseTagStore = KeychainPushRecipientTagStore(ops: keychain)
        XCTAssertEqual(nseTagStore.load(), "tag-user-a")

        let push = PushStore(
            api: FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in nil }) { _ in
                (Data(), HTTPURLResponse())
            },
            vault: vault,
            bundleID: "com.sethdford.ferni",
            environment: "sandbox",
            appVersion: "1.0.0 (7)",
            currentUID: { nil }
        )

        await push.reconcile(uid: nil)
        XCTAssertNil(push.binding.recipientTag)
        XCTAssertNil(nseTagStore.load())
        XCTAssertEqual(
            PushTagFilter.evaluate(userInfo: ["r": "tag-user-a"], activeTag: nseTagStore.load()),
            .suppress(.noActiveRecipientTag)
        )
    }
}
