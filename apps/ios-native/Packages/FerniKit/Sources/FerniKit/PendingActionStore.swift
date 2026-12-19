import CoreFoundation
import Foundation
import Observation

/// Mirror of `IOS_NATIVE_APPROVALS` (#5380, off by default). Reads `FerniNativeApprovals` from Info.plist.
public enum NativeApprovalsFlag: Sendable {
    public static let infoKey = "FerniNativeApprovals"

    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// Pending action returned by `GET /api/pending-actions/:id` (matching `apps/web/src/ui/approve-page.ui.ts`).
public struct PendingActionItem: Equatable, Sendable {
    public enum Kind: String, Equatable, Sendable {
        case sendText = "send_text"
        case placeCall = "place_call"
        case purchase

        public var title: String {
            switch self {
            case .sendText: "Send a text message"
            case .placeCall: "Place a phone call"
            case .purchase: "Confirm a purchase"
            }
        }
    }

    public struct Field: Identifiable, Equatable, Sendable {
        public let id: String
        public let key: String
        public let value: String
        public init(key: String, value: String) {
            self.id = key; self.key = key; self.value = value
        }
    }

    public let id: String
    public let kind: Kind
    public let fields: [Field]
    public let actionHash: String
    public let moneyMoving: Bool
    public let expiresAt: Date
    public let status: String

    public init(id: String, kind: Kind, fields: [Field], actionHash: String,
                moneyMoving: Bool, expiresAt: Date, status: String) {
        self.id = id; self.kind = kind; self.fields = fields
        self.actionHash = actionHash; self.moneyMoving = moneyMoving
        self.expiresAt = expiresAt; self.status = status
    }
}

/// Native `/p/:id` action approval store (#5380):
/// - Validates strict 43-char base64url action IDs from Universal Links (`https://app.ferni.ai/p/:id`)
///   or `ferniapp://approve/:id`.
/// - Fetches exact stored fields (`GET /api/pending-actions/:id`).
/// - Enforces `approveArmSeconds` (1.5 s) anti-accidental-tap arming, biometric confirmation via the
///   shared `DeviceOwnerCheck` (`MemoryLock.swift`), post-biometric expiry re-check, re-entrancy lock,
///   and generation-isolated `reset()` before sending `POST /api/pending-actions/:id/decision`.
@MainActor
@Observable
public final class PendingActionStore {
    public enum Decision: String, Sendable { case approve, decline }

    public enum State: Equatable, Sendable {
        case idle
        case loading
        case ready(PendingActionItem)
        case confirming(PendingActionItem)
        case submitting(PendingActionItem)
        case completed(String)
        case failed(String)
    }

    nonisolated public static let approveArmSeconds: TimeInterval = 1.5
    nonisolated public static let allowedHosts: Set<String> = ["app.ferni.ai", "ferni.ai"]

    public private(set) var state: State = .idle
    public private(set) var shownAt: Date?

    @ObservationIgnored private let api: FerniAPI
    @ObservationIgnored private let ownerCheck: any DeviceOwnerCheck
    @ObservationIgnored private let now: @Sendable () -> Date
    @ObservationIgnored private var generation = 0

    public init(
        api: FerniAPI,
        ownerCheck: any DeviceOwnerCheck = LocalOwnerCheck(),
        now: @escaping @Sendable () -> Date = Date.init
    ) {
        self.api = api
        self.ownerCheck = ownerCheck
        self.now = now
    }

    nonisolated public static func isValidActionID(_ raw: String) -> Bool {
        guard raw.count == 43 else { return false }
        return raw.unicodeScalars.allSatisfy { scalar in
            (scalar >= "A" && scalar <= "Z")
                || (scalar >= "a" && scalar <= "z")
                || (scalar >= "0" && scalar <= "9")
                || scalar == "-" || scalar == "_"
        }
    }

    /// Parses `https://app.ferni.ai/p/<43-char>` or `ferniapp://approve/<43-char>`.
    nonisolated public static func parseActionID(from url: URL) -> String? {
        if url.scheme == "https", let host = url.host?.lowercased(), allowedHosts.contains(host) {
            let parts = url.pathComponents.filter { $0 != "/" }
            if parts.count == 2, parts[0] == "p", isValidActionID(parts[1]) { return parts[1] }
        }
        if url.scheme == "ferniapp", url.host?.lowercased() == "approve" {
            let parts = url.pathComponents.filter { $0 != "/" }
            if parts.count == 1, isValidActionID(parts[0]) { return parts[0] }
        }
        return nil
    }

    public func isApproveArmed(at date: Date? = nil) -> Bool {
        guard let shownAt else { return false }
        return (date ?? now()).timeIntervalSince(shownAt) >= Self.approveArmSeconds
    }

    public func load(actionID: String) async {
        generation += 1
        let asked = generation
        guard Self.isValidActionID(actionID) else {
            state = .failed("That approval link isn't valid.")
            return
        }
        state = .loading
        shownAt = nil
        do {
            let data = try await api.data("/api/pending-actions/\(actionID)")
            guard asked == generation else { return }
            guard let item = Self.parseItem(data) else {
                state = .failed("Couldn't read that request.")
                return
            }
            if item.status != "pending" {
                state = .completed("This request has already been answered.")
                return
            }
            let currentTime = now()
            if currentTime > item.expiresAt {
                state = .failed("This approval request has expired.")
                return
            }
            shownAt = currentTime
            state = .ready(item)
        } catch FerniAPIError.status(404) {
            guard asked == generation else { return }
            state = .failed("This approval request wasn't found.")
        } catch FerniAPIError.status(410) {
            guard asked == generation else { return }
            state = .failed("This approval request has expired.")
        } catch {
            guard asked == generation else { return }
            state = .failed("Couldn't load this request right now. Try again in a moment.")
        }
    }

    public func decide(_ decision: Decision) async {
        guard case .ready(let item) = state else { return }
        let asked = generation
        let preCheckNow = now()
        guard preCheckNow <= item.expiresAt else {
            state = .failed("This approval request has expired.")
            return
        }
        if decision == .approve {
            guard isApproveArmed(at: preCheckNow) else { return }
            state = .confirming(item)
            let confirmed = await ownerCheck.confirm(reason: "Confirm \(item.kind.title.lowercased()) for Ferni")
            guard asked == generation else { return }
            guard confirmed else {
                state = .ready(item)
                return
            }
            guard case .confirming(let current) = state,
                  current.id == item.id,
                  current.actionHash == item.actionHash else { return }
            guard now() <= current.expiresAt else {
                state = .failed("This approval request has expired.")
                return
            }
        }
        state = .submitting(item)
        struct Body: Encodable, Sendable { let decision, actionHash: String }
        do {
            _ = try await api.data(
                "/api/pending-actions/\(item.id)/decision",
                method: "POST",
                json: Body(decision: decision.rawValue, actionHash: item.actionHash)
            )
            guard asked == generation else { return }
            state = .completed(decision == .approve ? "Approved. Ferni will take it from here." : "Declined. Nothing was sent.")
        } catch FerniAPIError.status(401) {
            guard asked == generation else { return }
            state = .failed("Please sign in again to confirm this action.")
        } catch FerniAPIError.status(410) {
            guard asked == generation else { return }
            state = .failed("This approval request has expired.")
        } catch FerniAPIError.status(409) {
            guard asked == generation else { return }
            state = .failed("This request changed before you confirmed it.")
        } catch FerniAPIError.status(403) {
            guard asked == generation else { return }
            state = .failed(item.moneyMoving
                ? "This purchase requires passkey verification on the web."
                : "You can't approve this request right now.")
        } catch FerniAPIError.status(404) {
            guard asked == generation else { return }
            state = .failed("This approval request wasn't found.")
        } catch {
            guard asked == generation else { return }
            state = .failed("Couldn't send your answer right now.")
        }
    }

    public func reset() {
        generation += 1
        state = .idle
        shownAt = nil
    }

    nonisolated static func parseItem(_ data: Data) -> PendingActionItem? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let action = root["action"] as? [String: Any],
              let id = action["id"] as? String, isValidActionID(id),
              let kindRaw = action["kind"] as? String, let kind = PendingActionItem.Kind(rawValue: kindRaw),
              let hash = action["actionHash"] as? String, !hash.isEmpty,
              let expiresAt = parseDate(action["expiresAt"]),
              let status = action["status"] as? String else {
            return nil
        }
        let payload = (action["payload"] as? [String: Any]) ?? [:]
        let fields = payload.keys.sorted().compactMap { key -> PendingActionItem.Field? in
            if let str = payload[key] as? String { return .init(key: key, value: str) }
            if let num = payload[key] as? NSNumber {
                if CFGetTypeID(num) == CFBooleanGetTypeID() {
                    return .init(key: key, value: num.boolValue ? "Yes" : "No")
                }
                return .init(key: key, value: num.stringValue)
            }
            return nil
        }
        let moneyMoving = strictBool(action["moneyMoving"]) == true
        return PendingActionItem(
            id: id, kind: kind, fields: fields, actionHash: hash,
            moneyMoving: moneyMoving,
            expiresAt: expiresAt,
            status: status
        )
    }

    nonisolated private static func strictBool(_ raw: Any?) -> Bool? {
        guard let num = raw as? NSNumber, CFGetTypeID(num) == CFBooleanGetTypeID() else { return nil }
        return num.boolValue
    }

    nonisolated private static func parseDate(_ raw: Any?) -> Date? {
        if let num = raw as? NSNumber, CFGetTypeID(num) != CFBooleanGetTypeID() {
            return Date(timeIntervalSince1970: num.doubleValue / 1000.0)
        }
        if let iso = raw as? String {
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let d = f.date(from: iso) { return d }
            return ISO8601DateFormatter().date(from: iso)
        }
        return nil
    }
}
