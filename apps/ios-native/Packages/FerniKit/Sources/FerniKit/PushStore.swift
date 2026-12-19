import Foundation
import os
import Security

/// Who this phone's push token belongs to, kept in the Keychain so it
/// survives relaunches.
public struct PushBinding: Codable, Equatable, Sendable {
    public var token: String?
    /// The account the server has confirmed it's registered to; nil when unbound.
    public var owner: String?
    /// Accounts a registration was sent as whose outcome is unknown (timed
    /// out, server error, or the account changed before it finished), so the
    /// server might have the token bound to any of them. Each is recorded
    /// before sending and removed only by a confirmed answer.
    public var maybeOwners: Set<String> = []
    /// Everyone on this phone who said yes to notes from Ferni.
    public var optedIn: Set<String> = []
    /// The server's opaque tag for the owner (after #1991); the notification
    /// extension drops pushes whose tag doesn't match.
    public var recipientTag: String?

    public init(
        token: String? = nil,
        owner: String? = nil,
        maybeOwners: Set<String> = [],
        optedIn: Set<String> = [],
        recipientTag: String? = nil
    ) {
        self.token = token
        self.owner = owner
        self.maybeOwners = maybeOwners
        self.optedIn = optedIn
        self.recipientTag = recipientTag
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        token = try c.decodeIfPresent(String.self, forKey: .token)
        owner = try c.decodeIfPresent(String.self, forKey: .owner)
        maybeOwners = try c.decodeIfPresent(Set<String>.self, forKey: .maybeOwners) ?? []
        optedIn = try c.decodeIfPresent(Set<String>.self, forKey: .optedIn) ?? []
        recipientTag = try c.decodeIfPresent(String.self, forKey: .recipientTag)
    }

    /// The server might have the token bound to someone: confirmed or unknown.
    var mightBeBound: Bool { owner != nil || !maybeOwners.isEmpty }
}

/// Where the binding is kept. The Keychain in the app; memory in tests.
public protocol PushVault: Sendable {
    func load() -> PushBinding
    func save(_ binding: PushBinding)
}

/// This phone's push address, bound only to someone who said yes (#1991):
/// POST /api/push/devices registers it to the signed-in account (moving it
/// from anyone else), DELETE unbinds it (owner-only; a no-op for anyone else).
///
/// A signed-out person's notes must stop reaching the phone even when a
/// request fails or races a sign-out:
/// - every operation runs one at a time, so sign-out waits for a
///   registration still in flight;
/// - an unconfirmed registration is recorded before it's sent (`maybeOwners`),
///   and only an explicit rejection clears it;
/// - `reconcile` registers the token to whoever is signed in now (which takes
///   it from anyone else) and, unless they opted in, unbinds it again.
@MainActor
@Observable
public final class PushStore {
    public private(set) var binding: PushBinding
    private let api: FerniAPI
    private let vault: any PushVault
    private let bundleID: String
    private let environment: String
    private let appVersion: String
    private let currentUID: @MainActor () -> String?
    private var tail: Task<Void, Never>?
    private let log = Logger(subsystem: "com.sethdford.ferni", category: "push")

    /// - Parameters:
    ///   - environment: "sandbox" for development builds, "production" for TestFlight and the App Store.
    ///   - currentUID: who is signed in right now (the account the API asks as).
    public init(api: FerniAPI, vault: any PushVault, bundleID: String, environment: String, appVersion: String,
                currentUID: @escaping @MainActor () -> String?) {
        self.api = api
        self.vault = vault
        self.bundleID = bundleID
        self.environment = environment
        self.appVersion = appVersion
        self.currentUID = currentUID
        binding = vault.load()
    }

    public func hasOptedIn(_ uid: String?) -> Bool { uid.map(binding.optedIn.contains) ?? false }

    /// Work is waiting for an account: the token might still be bound to
    /// someone and nobody is signed in to finish the unbind.
    public var needsAccount: Bool { binding.token != nil && binding.mightBeBound && currentUID() == nil }

    /// "Yes, check in" while signed in as `uid`.
    public func optIn(uid: String) async {
        await serially {
            self.binding.optedIn.insert(uid)
            self.save()
            await self.settle(uid: uid)
        }
    }

    /// APNs gave the app a token (it can change at any launch).
    public func received(deviceToken: Data, uid: String?) async {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        await serially {
            if token != self.binding.token { // a new token isn't registered anywhere yet
                self.binding.owner = nil
                self.binding.maybeOwners = []
                self.binding.recipientTag = nil
            }
            self.binding.token = token
            self.save()
            await self.settle(uid: uid)
        }
    }

    /// Makes the server match: bound to `uid` if they opted in, else to nobody.
    /// Safe to call any time (launch, sign-in change, network back).
    public func reconcile(uid: String?) async {
        await serially { await self.settle(uid: uid) }
    }

    /// Before signing out, as the person leaving; waits for any registration
    /// in flight first. False if the server never confirmed; the binding then
    /// remembers them and `reconcile` finishes as the next account.
    @discardableResult
    public func unbindBeforeSignOut(uid: String) async -> Bool {
        await serially {
            // Clear the active recipientTag immediately on sign-out even if the
            // server DELETE fails offline, so the notification service extension
            // drops any in-flight push for the departing account while `owner`
            // stays recorded for the next account to finish unbinding on the server.
            defer {
                self.binding.optedIn.remove(uid)
                self.binding.recipientTag = nil
                self.save()
            }
            // This person might own it: DELETE (a no-op on the server for anyone else).
            guard self.binding.token != nil, self.binding.owner == uid || self.binding.maybeOwners.contains(uid) else { return true }
            for attempt in 0..<2 {
                if attempt > 0 { try? await Task.sleep(for: .seconds(1)) }
                if await self.unregister(as: uid) { return true }
            }
            self.log.error("Sign-out unbind failed; the next account takes the token over")
            return false
        }
    }

    /// Restores opt-in and recipientTag when sign-out failed and `uid` is still signed in.
    /// If the earlier DELETE failed offline, `owner` is still `uid` so `settle` would no-op;
    /// restoring `recipientTag` keeps the notification service extension working.
    public func restoreAfterFailedSignOut(uid: String, recipientTag: String?) async {
        await serially {
            guard self.currentUID() == uid else { return }
            self.binding.optedIn.insert(uid)
            if self.binding.owner == uid && self.binding.maybeOwners.isEmpty && self.binding.recipientTag == nil {
                self.binding.recipientTag = recipientTag
            }
            self.save()
            await self.settle(uid: uid)
        }
    }

    // MARK: - One at a time

    /// Runs `work` after everything queued before it.
    private func serially<T: Sendable>(_ work: @escaping @MainActor () async -> T) async -> T {
        let previous = tail
        let task = Task { @MainActor in
            await previous?.value
            return await work()
        }
        tail = Task { _ = await task.value }
        return await task.value
    }

    private func settle(uid: String?) async {
        // Never keep a prior account's recipientTag active after sign-out, an
        // account switch, or opting out — even before network reconciliation finishes.
        if uid == nil || binding.owner != uid || !hasOptedIn(uid) {
            if binding.recipientTag != nil {
                binding.recipientTag = nil
                save()
            }
        }
        guard binding.token != nil else { return }
        guard let uid else {
            if binding.mightBeBound { log.info("Push unbind waits for an account") }
            return
        }
        let wanted = hasOptedIn(uid)
        if binding.maybeOwners.isEmpty {
            if binding.owner == uid && wanted { return }
            if binding.owner == nil && !wanted { return }
        }
        if binding.owner != uid || !binding.maybeOwners.isEmpty {
            guard await register(as: uid, keepRecipientTag: wanted) else {
                // Signed in as someone else by the time it answered: settle as them.
                if let now = currentUID(), now != uid { await settle(uid: now) }
                return
            }
        }
        if !wanted { _ = await unregister(as: uid) }
    }

    // MARK: - Server

    /// POST as `uid`. True only when the server confirmed it for `uid`.
    /// Nobody leaves `maybeOwners` here except on a confirmed registration,
    /// which moved the token away from all of them.
    private func register(as uid: String, keepRecipientTag: Bool) async -> Bool {
        guard let token = binding.token else { return false }
        let before = binding.maybeOwners
        binding.maybeOwners.insert(uid)
        save()
        switch await post(token) {
        case .rejected:
            binding.maybeOwners = before // the server changed nothing
        case .unknown:
            break
        case .registered(let tag):
            guard let now = currentUID(), now == uid else {
                // Sent as `uid` or as whoever signed in meanwhile: the token
                // moved away from the old owner, to one of those two.
                log.error("Account changed during registration; settling as the new account")
                binding.owner = nil
                binding.recipientTag = nil
                if let now = currentUID() { binding.maybeOwners.insert(now) }
                break
            }
            binding.owner = uid
            binding.maybeOwners = []
            binding.recipientTag = keepRecipientTag ? tag : nil
            save()
            return true
        }
        save()
        return false
    }

    /// DELETE as `uid`. Clears what that answer settles: their confirmed
    /// binding and their unknown one (the server only removes it if it's theirs).
    private func unregister(as uid: String) async -> Bool {
        guard let token = binding.token, currentUID() == uid, await delete(token) else { return false }
        if binding.owner == uid {
            binding.owner = nil
            binding.recipientTag = nil
        }
        binding.maybeOwners.remove(uid)
        save()
        return true
    }

    private enum PostOutcome { case registered(tag: String?), rejected, unknown }

    private func post(_ token: String) async -> PostOutcome {
        struct Body: Encodable, Sendable {
            let platform = "ios"
            let token: String
            let bundleId: String
            let environment: String
            let appVersion: String
        }
        struct Answer: Decodable { let recipientTag: String? }
        do {
            let data = try await api.data("/api/push/devices", method: "POST", json: Body(
                token: token, bundleId: bundleID, environment: environment, appVersion: appVersion
            ))
            return .registered(tag: (try? JSONDecoder().decode(Answer.self, from: data))?.recipientTag)
        } catch FerniAPIError.status(let code) where [400, 403, 404, 422].contains(code) {
            log.error("Device registration refused: \(code, privacy: .public)")
            return .rejected
        } catch {
            // Timeouts, 5xx, 408/409/429, and no session to send with: keep
            // the maybe-owner (an extra DELETE later is harmless; a lost one isn't).
            log.error("Device registration outcome unknown: \(String(describing: error), privacy: .public)")
            return .unknown
        }
    }

    private func delete(_ token: String) async -> Bool {
        struct Body: Encodable, Sendable { let token: String }
        do {
            _ = try await api.data("/api/push/devices", method: "DELETE", json: Body(token: token))
            return true
        } catch {
            return false
        }
    }

    private func save() { vault.save(binding) }
}

/// The binding in the shared App Group Keychain (this device only, available
/// after first unlock), mirroring `recipientTag` into `KeychainPushRecipientTagStore`
/// so `FerniNotificationService` can filter pushes in the background.
public struct KeychainPushVault: PushVault {
    private let service: String
    private let account: String
    private let accessGroup: String?
    private let ops: any KeychainOperations
    private let tagStore: any PushRecipientTagStore

    public init(accessGroup: String? = PushKeychainConfig.accessGroup) {
        let ops = LiveKeychainOperations()
        self.service = PushKeychainConfig.service
        self.account = PushKeychainConfig.bindingAccount
        self.accessGroup = accessGroup
        self.ops = ops
        self.tagStore = KeychainPushRecipientTagStore(
            service: PushKeychainConfig.service,
            account: PushKeychainConfig.recipientTagAccount,
            accessGroup: accessGroup,
            ops: ops
        )
    }

    init(
        service: String = PushKeychainConfig.service,
        account: String = PushKeychainConfig.bindingAccount,
        accessGroup: String? = PushKeychainConfig.accessGroup,
        ops: any KeychainOperations,
        tagStore: (any PushRecipientTagStore)? = nil
    ) {
        self.service = service
        self.account = account
        self.accessGroup = accessGroup
        self.ops = ops
        self.tagStore = tagStore ?? KeychainPushRecipientTagStore(
            service: service,
            account: PushKeychainConfig.recipientTagAccount,
            accessGroup: accessGroup,
            ops: ops
        )
    }

    public func load() -> PushBinding {
        if let binding = readBinding(accessGroup: accessGroup) {
            tagStore.save(binding.recipientTag)
            return binding
        }
        // Migrate legacy binding saved before App Group Keychain sharing was enabled.
        if accessGroup != nil, let legacy = readBinding(accessGroup: nil) {
            if writeBinding(legacy, accessGroup: accessGroup) == errSecSuccess {
                _ = ops.delete(base(accessGroup: nil))
            }
            tagStore.save(legacy.recipientTag)
            return legacy
        }
        return PushBinding()
    }

    public func save(_ binding: PushBinding) {
        let status = writeBinding(binding, accessGroup: accessGroup)
        // Unsigned simulator runs lack App Group entitlements (-34018); fall back
        // to the default app Keychain there while signed builds use the shared group.
        if status == errSecMissingEntitlement, accessGroup != nil {
            _ = writeBinding(binding, accessGroup: nil)
        }
        tagStore.save(binding.recipientTag)
    }

    private func readBinding(accessGroup: String?) -> PushBinding? {
        var query = base(accessGroup: accessGroup)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        let result = ops.copyMatching(query)
        guard result.status == errSecSuccess,
              let data = result.data,
              let binding = try? JSONDecoder().decode(PushBinding.self, from: data)
        else { return nil }
        return binding
    }

    @discardableResult
    private func writeBinding(_ binding: PushBinding, accessGroup: String?) -> OSStatus {
        guard let data = try? JSONEncoder().encode(binding) else { return errSecParam }
        let update: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let updateStatus = ops.update(base(accessGroup: accessGroup), attributes: update)
        if updateStatus == errSecItemNotFound {
            var add = base(accessGroup: accessGroup)
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            return ops.add(add)
        }
        return updateStatus
    }

    private func base(accessGroup: String?) -> [String: Any] {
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
