import Foundation

/// A single star vertex in normalized `[0...1]` sky coordinates.
public struct ConstellationStar: Equatable, Hashable, Sendable {
    public let x: Double
    public let y: Double

    public init(x: Double, y: Double) {
        self.x = min(max(x, 0.08), 0.92)
        self.y = min(max(y, 0.10), 0.90)
    }
}

/// A botanical night-sky pattern traced in Constellation Connect (#5383).
public struct ConstellationPattern: Identifiable, Equatable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let subtitle: String
    public let stars: [ConstellationStar]

    public init(id: String, name: String, subtitle: String, stars: [ConstellationStar]) {
        self.id = id
        self.name = name
        self.subtitle = subtitle
        self.stars = stars
    }

    public static let catalog: [ConstellationPattern] = [
        ConstellationPattern(
            id: "sprout",
            name: "Sprout",
            subtitle: "Trace four gentle stars from root to leaf.",
            stars: [
                ConstellationStar(x: 0.24, y: 0.76),
                ConstellationStar(x: 0.42, y: 0.56),
                ConstellationStar(x: 0.58, y: 0.36),
                ConstellationStar(x: 0.76, y: 0.28),
            ]
        ),
        ConstellationPattern(
            id: "lantern",
            name: "Lantern",
            subtitle: "Light five warm points around a quiet glow.",
            stars: [
                ConstellationStar(x: 0.50, y: 0.18),
                ConstellationStar(x: 0.28, y: 0.46),
                ConstellationStar(x: 0.50, y: 0.78),
                ConstellationStar(x: 0.72, y: 0.46),
                ConstellationStar(x: 0.50, y: 0.46),
            ]
        ),
        ConstellationPattern(
            id: "river",
            name: "River",
            subtitle: "Follow five soft bends across the evening sky.",
            stars: [
                ConstellationStar(x: 0.18, y: 0.72),
                ConstellationStar(x: 0.34, y: 0.42),
                ConstellationStar(x: 0.52, y: 0.62),
                ConstellationStar(x: 0.70, y: 0.34),
                ConstellationStar(x: 0.84, y: 0.54),
            ]
        ),
        ConstellationPattern(
            id: "canopy",
            name: "Canopy",
            subtitle: "Arc six stars across tall woodland boughs.",
            stars: [
                ConstellationStar(x: 0.18, y: 0.74),
                ConstellationStar(x: 0.26, y: 0.42),
                ConstellationStar(x: 0.44, y: 0.24),
                ConstellationStar(x: 0.62, y: 0.26),
                ConstellationStar(x: 0.78, y: 0.44),
                ConstellationStar(x: 0.82, y: 0.74),
            ]
        ),
        ConstellationPattern(
            id: "harbor",
            name: "Harbor",
            subtitle: "Connect seven sheltered stars in a calm crescent.",
            stars: [
                ConstellationStar(x: 0.22, y: 0.26),
                ConstellationStar(x: 0.18, y: 0.54),
                ConstellationStar(x: 0.30, y: 0.76),
                ConstellationStar(x: 0.52, y: 0.82),
                ConstellationStar(x: 0.74, y: 0.72),
                ConstellationStar(x: 0.82, y: 0.46),
                ConstellationStar(x: 0.64, y: 0.28),
            ]
        ),
    ]
}

/// Outcome of tapping a star in `ConstellationEngine`.
public enum ConstellationOutcome: Equatable, Sendable {
    case connected(star: Int, total: Int)
    case constellationComplete(completedName: String, nextPattern: ConstellationPattern, completedCount: Int, bestCompleted: Int)
    case gentleHint(expectedStar: Int)
}

/// Pure, deterministic, no-punishment tactile star-tracing game (#5383).
/// Out-of-order taps never reset progress; they softly highlight the next star in sequence.
public struct ConstellationEngine: Equatable, Sendable {
    public let patterns: [ConstellationPattern]
    public private(set) var patternIndex: Int
    public private(set) var connectedCount: Int = 0
    public private(set) var completedCount: Int = 0
    public private(set) var bestCompleted: Int

    public init(
        patterns: [ConstellationPattern] = ConstellationPattern.catalog,
        startingIndex: Int = 0,
        bestCompleted: Int = 0
    ) {
        let nonEmpty = patterns.filter { $0.stars.count >= 2 }
        self.patterns = nonEmpty.isEmpty ? ConstellationPattern.catalog : nonEmpty
        self.patternIndex = ((startingIndex % self.patterns.count) + self.patterns.count) % self.patterns.count
        self.bestCompleted = max(0, bestCompleted)
    }

    public var currentPattern: ConstellationPattern { patterns[patternIndex] }
    public var nextExpectedStarIndex: Int { min(connectedCount, max(0, currentPattern.stars.count - 1)) }

    public mutating func tap(starIndex: Int) -> ConstellationOutcome {
        let pattern = currentPattern
        guard starIndex >= 0, starIndex < pattern.stars.count else {
            return .gentleHint(expectedStar: nextExpectedStarIndex)
        }
        guard starIndex == connectedCount else {
            return .gentleHint(expectedStar: nextExpectedStarIndex)
        }
        connectedCount += 1
        if connectedCount >= pattern.stars.count {
            let finishedName = pattern.name
            completedCount += 1
            bestCompleted = max(bestCompleted, completedCount)
            connectedCount = 0
            patternIndex = (patternIndex + 1) % patterns.count
            return .constellationComplete(
                completedName: finishedName,
                nextPattern: currentPattern,
                completedCount: completedCount,
                bestCompleted: bestCompleted
            )
        }
        return .connected(star: connectedCount, total: pattern.stars.count)
    }

    public mutating func skipToNext() {
        connectedCount = 0
        patternIndex = (patternIndex + 1) % patterns.count
    }

    public mutating func resetCurrent() {
        connectedCount = 0
    }
}

/// Per-account UserDefaults persistence for completed Constellation Connect count (non-PII integer).
public struct ConstellationProgressStore: Sendable {
    private static let keyPrefix = "ferni.play.constellation.best."
    private let suiteName: String?

    public init(suiteName: String? = nil) { self.suiteName = suiteName }
    private func defaults() -> UserDefaults { suiteName.flatMap(UserDefaults.init(suiteName:)) ?? .standard }

    public func bestCompleted(for uid: String?) -> Int {
        guard let uid, !uid.isEmpty else { return 0 }
        return max(0, defaults().integer(forKey: Self.keyPrefix + uid))
    }

    public func recordBest(_ count: Int, for uid: String?) {
        guard let uid, !uid.isEmpty, count > bestCompleted(for: uid) else { return }
        defaults().set(count, forKey: Self.keyPrefix + uid)
    }

    public func forget(uid: String) {
        guard !uid.isEmpty else { return }
        defaults().removeObject(forKey: Self.keyPrefix + uid)
    }
}
