import Foundation
import Observation

/// Opt-in iOS device context feeds (#5381), all gated behind `IOS_SENSOR_PACK` / `LIVEKIT_VISION_TRACK`
/// (off by default) with strict local privacy boundaries.
public enum SensorFeed: String, CaseIterable, Identifiable, Equatable, Sendable {
    case health
    case calendar
    case contacts
    case places
    case vision

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .health: "Health summaries"
        case .calendar: "Today's schedule"
        case .contacts: "Private contact match"
        case .places: "Named places"
        case .vision: "Push-to-show camera"
        }
    }

    public var privacyBoundary: String {
        switch self {
        case .health: "Daily totals from the last 35 days only. Never raw readings. Disconnecting deletes synced summaries."
        case .calendar: "Busy and free windows during an active call only. Cleared when the call ends."
        case .contacts: "Matches names using one-way hashes on this iPhone. Raw phone numbers and emails stay on your device."
        case .places: "Home, work, or gym arrival cues only. Exact GPS coordinates never leave this iPhone."
        case .vision: "Streams only while you hold to show. Nothing is saved to disk or Photos."
        }
    }

    public var requiresVisionFlag: Bool { self == .vision }
}

/// Pure policy for ephemeral Push-to-Show LiveKit camera vision (#5381).
/// Enforces off-by-default flag, explicit opt-in, active press-and-hold, crisis suppression, and zero disk retention.
public struct VisionSessionPolicy: Equatable, Sendable {
    public static let maxHoldSeconds: TimeInterval = 30
    public static let retainsFramesToDisk = false

    public static func isAllowed(
        visionFlagEnabled: Bool,
        userOptedIn: Bool,
        isHoldingToShow: Bool,
        hadCrisis: Bool
    ) -> Bool {
        visionFlagEnabled && userOptedIn && isHoldingToShow && !hadCrisis
    }

    public static func clampedHoldSeconds(_ requested: TimeInterval) -> TimeInterval {
        max(0, min(requested, maxHoldSeconds))
    }
}

/// Per-account opt-in state and instant disconnect/purge coordinator for Wave 3 sensor feeds (#5381).
@MainActor
@Observable
public final class SensorPackConsentStore {
    public typealias PurgeHandler = @Sendable (SensorFeed) async throws -> Void

    public private(set) var enabledFeeds: Set<SensorFeed> = []
    public private(set) var statusMessage: String?
    public private(set) var isPurging = false

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let sensorPackFlag: @Sendable () -> Bool
    @ObservationIgnored private let visionFlag: @Sendable () -> Bool
    @ObservationIgnored private let purgeHandler: PurgeHandler
    @ObservationIgnored private var currentUID: String?
    @ObservationIgnored private var generation = 0

    public init(
        defaults: UserDefaults = .standard,
        sensorPackFlag: @escaping @Sendable () -> Bool,
        visionFlag: @escaping @Sendable () -> Bool,
        purgeHandler: @escaping PurgeHandler = { _ in }
    ) {
        self.defaults = defaults
        self.sensorPackFlag = sensorPackFlag
        self.visionFlag = visionFlag
        self.purgeHandler = purgeHandler
    }

    public var isHubAvailable: Bool {
        sensorPackFlag() || visionFlag()
    }

    public func isFlagEnabled(for feed: SensorFeed) -> Bool {
        feed.requiresVisionFlag ? visionFlag() : sensorPackFlag()
    }

    /// Returns true only when the build flag is on, an account is active, and the person opted into this feed.
    public func isActive(_ feed: SensorFeed) -> Bool {
        guard currentUID != nil, isFlagEnabled(for: feed) else { return false }
        return enabledFeeds.contains(feed)
    }

    public func use(uid: String?) {
        generation += 1
        currentUID = uid
        statusMessage = nil
        isPurging = false
        guard let uid else {
            enabledFeeds = []
            return
        }
        enabledFeeds = loadFeeds(for: uid)
    }

    public func setOptIn(_ enabled: Bool, for feed: SensorFeed) {
        guard let uid = currentUID else { return }
        if enabled {
            guard isFlagEnabled(for: feed) else { return }
            enabledFeeds.insert(feed)
        } else {
            enabledFeeds.remove(feed)
        }
        saveFeeds(enabledFeeds, for: uid)
        statusMessage = nil
    }

    /// Immediately revokes local opt-in and asks the server to purge any synced data for that feed.
    @discardableResult
    public func disconnectAndPurge(_ feed: SensorFeed) async -> Bool {
        guard !isPurging else { return false }
        let asked = generation
        setOptIn(false, for: feed)
        isPurging = true
        statusMessage = nil
        defer { if asked == generation { isPurging = false } }
        do {
            try await purgeHandler(feed)
            guard asked == generation else { return false }
            statusMessage = feed == .health
                ? "Disconnected and removed synced health summaries."
                : "Disconnected \(feed.title.lowercased())."
            return true
        } catch {
            guard asked == generation else { return false }
            statusMessage = "Disconnected locally. Couldn't confirm server removal right now."
            return false
        }
    }

    public func forget(uid: String?) {
        if let uid {
            defaults.removeObject(forKey: storageKey(for: uid))
        }
        if uid == nil || uid == currentUID {
            generation += 1
            currentUID = nil
            enabledFeeds = []
            statusMessage = nil
            isPurging = false
        }
    }

    private func storageKey(for uid: String) -> String {
        "ferni.sensorPack.optIn.\(uid)"
    }

    private func loadFeeds(for uid: String) -> Set<SensorFeed> {
        let raw = defaults.stringArray(forKey: storageKey(for: uid)) ?? []
        return Set(raw.compactMap(SensorFeed.init(rawValue:)))
    }

    private func saveFeeds(_ feeds: Set<SensorFeed>, for uid: String) {
        defaults.set(feeds.map(\.rawValue).sorted(), forKey: storageKey(for: uid))
    }
}
