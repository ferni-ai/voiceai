import Foundation

/// Feature flag for Luxo Jr. character quirks, Echo Dots, and Play & Rituals Arcade
/// (`IOS_PLAY_DELIGHT`, default off). Reads `FerniPlayDelight` from Info.plist so 1.0 builds
/// stay byte-identical when off.
public enum PlayArcadeFlag: Sendable {
    public static let infoKey = "FerniPlayDelight"
    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// Four warm botanical orbs for Echo Dots, Ferni's calm tactile pattern game (#5383).
public enum EchoDotColor: String, CaseIterable, Codable, Sendable, Hashable {
    case sage, terracotta, amber, mist

    public var label: String { rawValue.capitalized }
    public var toneIndex: Int { Self.allCases.firstIndex(of: self) ?? 0 }
}

/// Outcome of tapping a dot in `EchoDotsEngine`.
public enum EchoDotsOutcome: Equatable, Sendable {
    case matched(step: Int, total: Int)
    case roundCleared(nextRound: Int, streak: Int, bestStreak: Int)
    case tryAgain(round: Int)
}

/// Pure, deterministic, no-punishment tactile memory puzzle inspired by Two Dots.
/// Sequences start at 3 orbs, grow by 1 each cleared round up to 12, and never show
/// timers or harsh game-over screens: a miss gently resets the current pattern so you
/// can listen and try again.
public struct EchoDotsEngine: Equatable, Sendable {
    public static let initialLength = 3
    public static let maxLength = 12

    public private(set) var round = 1
    public private(set) var streak = 0
    public private(set) var bestStreak: Int
    public private(set) var sequence: [EchoDotColor] = []
    public private(set) var progress = 0
    private var rngState: UInt64

    public init(seed: UInt64 = 0x5EED_CAFE_1234_5678, bestStreak: Int = 0) {
        self.bestStreak = max(0, bestStreak)
        self.rngState = seed == 0 ? 0x9E37_79B9_7F4A_7C15 : seed
        self.sequence = (0..<Self.initialLength).map { _ in nextColor() }
    }

    public mutating func tap(_ color: EchoDotColor) -> EchoDotsOutcome {
        guard progress < sequence.count else { return .tryAgain(round: round) }
        guard sequence[progress] == color else {
            progress = 0
            streak = 0
            return .tryAgain(round: round)
        }
        progress += 1
        if progress == sequence.count {
            round += 1
            streak += 1
            bestStreak = max(bestStreak, streak)
            progress = 0
            if sequence.count < Self.maxLength {
                sequence.append(nextColor())
            } else {
                sequence = (0..<Self.maxLength).map { _ in nextColor() }
            }
            return .roundCleared(nextRound: round, streak: streak, bestStreak: bestStreak)
        }
        return .matched(step: progress, total: sequence.count)
    }

    public mutating func startFresh() {
        round = 1
        streak = 0
        progress = 0
        sequence = (0..<Self.initialLength).map { _ in nextColor() }
    }

    private mutating func nextColor() -> EchoDotColor {
        rngState &+= 0x9E37_79B9_7F4A_7C15
        var z = rngState
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        z ^= (z >> 31)
        let colors = EchoDotColor.allCases
        return colors[Int(z % UInt64(colors.count))]
    }
}

/// Per-account UserDefaults persistence for the player's Echo Dots personal best streak.
public struct EchoDotsProgressStore: Sendable {
    private static let keyPrefix = "ferni.play.echoDots.best."
    private let suiteName: String?

    public init(suiteName: String? = nil) { self.suiteName = suiteName }
    private func defaults() -> UserDefaults { suiteName.flatMap(UserDefaults.init(suiteName:)) ?? .standard }

    public func bestStreak(for uid: String?) -> Int {
        guard let uid, !uid.isEmpty else { return 0 }
        return max(0, defaults().integer(forKey: Self.keyPrefix + uid))
    }

    public func recordBest(_ streak: Int, for uid: String?) {
        guard let uid, !uid.isEmpty, streak > bestStreak(for: uid) else { return }
        defaults().set(streak, forKey: Self.keyPrefix + uid)
    }

    public func forget(uid: String) {
        guard !uid.isEmpty else { return }
        defaults().removeObject(forKey: Self.keyPrefix + uid)
    }
}
