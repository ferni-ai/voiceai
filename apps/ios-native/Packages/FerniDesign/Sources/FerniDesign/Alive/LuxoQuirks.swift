import Foundation
import simd

/// Feature flag for Luxo Jr. character quirks, tactile Echo Dots, and Play Arcade (`IOS_PLAY_DELIGHT`, default off).
/// Reads `FerniPlayDelight` from Info.plist so 1.0 builds stay byte-identical when off.
public enum PlayDelightFlag: Sendable {
    public static let infoKey = "FerniPlayDelight"

    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// Pure, deterministic character quirk scheduler inspired by Pixar's Luxo Jr. (#5383).
///
/// Governs playful touch combos (tickle -> `.chuckle`, rim double-tap -> `.doubleTake` / `.curiousTilt`)
/// and strictly earned idle quirks (D9: never fires in crisis, during calls, under Reduce Motion,
/// or more than once per quiet stretch).
public struct LuxoQuirkEngine: Equatable, Sendable {
    public static let tickleWindowSeconds: Double = 1.8
    public static let quirkCooldownSeconds: Double = 12.0
    public static let idleThresholdSeconds: Double = 18.0
    public static let rimThresholdRadius: Double = 0.55

    private struct TouchSample: Equatable, Sendable {
        let time: Double
        let radius: Double
    }

    private var recentTouches: [TouchSample] = []
    private var lastQuirkAt: Double = -.infinity
    private var idleQuirkPlayedThisStretch = false
    private var idleAlternator = 0

    public init() {}

    /// Evaluates a playful touch on Ferni at normalized coordinates `(x, y)` in radii from center.
    /// Returns a Luxo Jr. `KeyedMoment` only when enabled, calm (not suppressed), not in Reduce Motion,
    /// and outside the 12 s quirk cooldown.
    public mutating func onTouch(
        at point: SIMD2<Double>,
        now: Double,
        enabled: Bool,
        isSuppressed: Bool,
        reduceMotion: Bool
    ) -> KeyedMoment? {
        guard now.isFinite, point.x.isFinite, point.y.isFinite else { return nil }
        idleQuirkPlayedThisStretch = false
        guard enabled, !isSuppressed, !reduceMotion else {
            recentTouches.removeAll()
            return nil
        }

        let r = hypot(point.x, point.y)
        recentTouches = recentTouches.filter { now - $0.time <= Self.tickleWindowSeconds && now >= $0.time }
        recentTouches.append(TouchSample(time: now, radius: r))

        guard now - lastQuirkAt >= Self.quirkCooldownSeconds else { return nil }

        // Three rapid taps ("tickle") -> joyful belly-laugh chuckle.
        if recentTouches.count >= 3 {
            recentTouches.removeAll()
            lastQuirkAt = now
            return .chuckle
        }

        // Two taps near the rim -> playful Luxo double-take or inquisitive head-cock.
        if recentTouches.count == 2,
           recentTouches.allSatisfy({ $0.radius >= Self.rimThresholdRadius }) {
            recentTouches.removeAll()
            lastQuirkAt = now
            return point.x >= 0 ? .doubleTake : .curiousTilt
        }

        return nil
    }

    /// Evaluates an earned idle character quirk while Ferni is quietly at rest (D9).
    /// Late night (22:00..<05:00) earns a `.cozyYawn`; daytime/evening alternates `.curiousTilt` and `.doubleTake`.
    /// Fires at most once per quiet stretch and never during calls, crisis, or Reduce Motion.
    public mutating func nextIdleQuirk(
        quietSeconds: Double,
        localHour: Double,
        inCall: Bool,
        enabled: Bool,
        isSuppressed: Bool,
        reduceMotion: Bool
    ) -> KeyedMoment? {
        guard enabled, !inCall, !isSuppressed, !reduceMotion else { return nil }
        guard quietSeconds.isFinite, localHour.isFinite,
              quietSeconds >= Self.idleThresholdSeconds,
              !idleQuirkPlayedThisStretch else {
            return nil
        }
        idleQuirkPlayedThisStretch = true
        let hour = localHour.truncatingRemainder(dividingBy: 24)
        let normalizedHour = hour < 0 ? hour + 24 : hour
        if normalizedHour >= 22.0 || normalizedHour < 5.0 {
            return .cozyYawn
        }
        defer { idleAlternator += 1 }
        return idleAlternator.isMultiple(of: 2) ? .curiousTilt : .doubleTake
    }

    /// Resets quiet-stretch tracking (e.g., when a call ends or the person returns).
    public mutating func resetQuietStretch() {
        idleQuirkPlayedThisStretch = false
    }

    /// Clears all touch history and cooldown state (e.g., on sign-out or crisis reset).
    public mutating func resetAll() {
        recentTouches.removeAll()
        lastQuirkAt = -.infinity
        idleQuirkPlayedThisStretch = false
        idleAlternator = 0
    }
}
