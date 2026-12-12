import Foundation
import UniformTypeIdentifiers

/// Untrusted external capture payload staged by the Share Sheet ("Save to Ferni").
/// Always marked `tainted = true` so shared text/URLs can never directly trigger mutating tools.
public struct SharedTaintedCaptureItem: Codable, Sendable, Equatable {
    public let captureId: String
    public let capturedAtIso: String
    public let text: String
    public let sourceURL: String?
    public let tainted: Bool
    public let trustLevel: String
    public let allowDirectMutatingTools: Bool

    public init(captureId: String = UUID().uuidString, text: String, sourceURL: String? = nil, now: Date = Date()) {
        self.captureId = captureId
        self.capturedAtIso = ISO8601DateFormatter().string(from: now)
        self.text = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2_000))
        self.sourceURL = sourceURL
        self.tainted = true
        self.trustLevel = "untrusted_external"
        self.allowDirectMutatingTools = false
    }
}

/// Share Sheet ("Save to Ferni") queue writer using the shared App Group container.
public actor SaveToFerniShareQueue {
    public static let appGroupIdentifier = "group.com.sethdford.ferni"
    private static let queueKey = "ferni.share.taintedQueue.v1"

    private let defaults: UserDefaults?

    public init(appGroupIdentifier: String = SaveToFerniShareQueue.appGroupIdentifier) {
        self.defaults = UserDefaults(suiteName: appGroupIdentifier)
    }

    public func enqueueSharedText(_ text: String, sourceURL: String? = nil) throws -> SharedTaintedCaptureItem {
        let item = SharedTaintedCaptureItem(text: text, sourceURL: sourceURL)
        var existing = pendingItems()
        existing.append(item)
        let bounded = Array(existing.suffix(20))
        let encoded = try JSONEncoder().encode(bounded)
        defaults?.set(encoded, forKey: Self.queueKey)
        return item
    }

    public func pendingItems() -> [SharedTaintedCaptureItem] {
        guard let data = defaults?.data(forKey: Self.queueKey),
              let decoded = try? JSONDecoder().decode([SharedTaintedCaptureItem].self, from: data)
        else {
            return []
        }
        return decoded
    }

    public func drainAll() -> [SharedTaintedCaptureItem] {
        let items = pendingItems()
        defaults?.removeObject(forKey: Self.queueKey)
        return items
    }
}
