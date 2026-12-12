import Foundation
import os
import UserNotifications

/// Notification Service Extension (`com.sethdford.ferni.notification-service`).
///
/// Enforces cross-account push isolation (`CE-08`): every APNs alert carries an
/// opaque HMAC recipient tag (`r` / `recipientTag`). Before iOS presents the
/// notification, this extension reads the signed-in account's active
/// `recipientTag` from the shared App Group Keychain (`group.com.sethdford.ferni`,
/// accessible after first unlock) and fails closed whenever the active tag is
/// absent or does not match the payload tag.
///
/// Apple platform prerequisites for full silent suppression on devices:
/// 1. APNs alerts must include `"mutable-content": 1` inside `aps` so iOS
///    invokes this extension prior to presentation.
/// 2. Apple's managed `com.apple.developer.usernotifications.filtering`
///    entitlement (granted per App ID via Apple Developer portal) allows iOS
///    to drop an empty `UNNotificationContent()` without showing any banner.
///    Once granted for `com.sethdford.ferni.notification-service`, add
///    `com.apple.developer.usernotifications.filtering: true` to this target's
///    entitlements in `apps/ios-native/project.yml` and run `xcodegen generate`.
///    Until granted, delivering empty `UNNotificationContent()` still strips all
///    alert text, sound, badge, and custom payload metadata (fail-closed redaction).
final class NotificationService: UNNotificationServiceExtension, @unchecked Sendable {
    private let log = Logger(subsystem: "com.sethdford.ferni.notification-service", category: "push-filter")
    private let tagStore: any PushRecipientTagStore
    private let lock = NSLock()
    private var pendingHandler: ((UNNotificationContent) -> Void)?

    override init() {
        self.tagStore = KeychainPushRecipientTagStore()
        super.init()
    }

    init(tagStore: any PushRecipientTagStore) {
        self.tagStore = tagStore
        super.init()
    }

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        setPendingHandler(contentHandler)

        let activeTag = tagStore.load()
        let (decision, filteredContent) = PushTagFilter.filterContent(
            request.content,
            activeTag: activeTag
        )

        if case .suppress(let reason) = decision {
            log.notice("Suppressed push notification: \(String(describing: reason), privacy: .public)")
        }

        deliverOnce(filteredContent)
    }

    override func serviceExtensionTimeWillExpire() {
        // Fail closed if iOS expires the extension before verification completes:
        // never deliver unverified alert content.
        if deliverOnce(UNNotificationContent()) {
            log.warning("Notification service extension expired before verification; failing closed")
        }
    }

    private func setPendingHandler(_ handler: @escaping (UNNotificationContent) -> Void) {
        lock.lock()
        pendingHandler = handler
        lock.unlock()
    }

    @discardableResult
    private func deliverOnce(_ content: UNNotificationContent) -> Bool {
        lock.lock()
        let handler = pendingHandler
        pendingHandler = nil
        lock.unlock()
        guard let handler else { return false }
        handler(content)
        return true
    }
}
