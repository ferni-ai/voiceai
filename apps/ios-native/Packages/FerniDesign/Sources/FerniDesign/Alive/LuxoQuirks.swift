import Foundation
import simd

/// Pure, deterministic character quirk scheduler inspired by Pixar's Luxo Jr. (#5383).
/// Callers gate invocations with `FerniKit.PlayArcadeFlag.isOn()` (`IOS_PLAY_DELIGHT`, off by default).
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
    /// Returns a Luxo Jr. `KeyedMoment` only when enabled, not in a call, calm (not suppressed),
    /// not in Reduce Motion, and outside the shared 12 s quirk cooldown.
    public mutating func onTouch(
        at point: SIMD2<Double>,
        now: Double,
        inCall: Bool = false,
        enabled: Bool,
        isSuppressed: Bool,
        reduceMotion: Bool
    ) -> KeyedMoment? {
        guard enabled, now.isFinite, point.x.isFinite, point.y.isFinite else { return nil }
        guard !inCall, !isSuppressed, !reduceMotion else {
            recentTouches.removeAll()
            return nil
        }

        // Recover cleanly if a non-monotonic clock jumps backwards.
        if now < lastQuirkAt {
            lastQuirkAt = -.infinity
            recentTouches.removeAll()
        }

        // Ignore taps inside the shared cooldown so they cannot accumulate to fire immediately after.
        guard now - lastQuirkAt >= Self.quirkCooldownSeconds else {
            recentTouches.removeAll()
            return nil
        }

        idleQuirkPlayedThisStretch = false
        let r = hypot(point.x, point.y)
        recentTouches = recentTouches.filter { now - $0.time <= Self.tickleWindowSeconds && now >= $0.time }
        recentTouches.append(TouchSample(time: now, radius: r))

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
    /// Shares the 12 s cooldown with touch quirks, fires at most once per quiet stretch,
    /// and never fires during calls, crisis, or Reduce Motion.
    public mutating func nextIdleQuirk(
        quietSeconds: Double,
        localHour: Double,
        now: Double,
        inCall: Bool,
        enabled: Bool,
        isSuppressed: Bool,
        reduceMotion: Bool
    ) -> KeyedMoment? {
        guard enabled, !inCall, !isSuppressed, !reduceMotion else { return nil }
        guard now.isFinite, quietSeconds.isFinite, localHour.isFinite,
              quietSeconds >= Self.idleThresholdSeconds,
              !idleQuirkPlayedThisStretch else {
            return nil
        }
        if now < lastQuirkAt {
            lastQuirkAt = -.infinity
        }
        guard now - lastQuirkAt >= Self.quirkCooldownSeconds else { return nil }

        idleQuirkPlayedThisStretch = true
        lastQuirkAt = now
        let hour = localHour.truncatingRemainder(dividingBy: 24)
        let normalizedHour = hour < 0 ? hour + 24 : hour
        if normalizedHour >= 22.0 || normalizedHour < 5.0 {
            return .cozyYawn
        }
        defer { idleAlternator += 1 }
        return idleAlternator.isMultiple(of: 2) ? .curiousTilt : .doubleTake
    }

    /// Resets quiet-stretch tracking when the person returns fresh to a calm home screen.
    /// Per D9, callers must keep `isSuppressed = true` after a goodbye, heavy turn, or crisis.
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

/// Stateful per-avatar coordinator that wires `LuxoQuirkEngine` into `AvatarView`
/// without mutating SwiftUI `@State` during `TimelineView` frame evaluation.
/// Enforces D9 (post-goodbye quiet, crisis reset, zero side effects when flag is off).
@MainActor
public final class AvatarQuirkSession {
    /// Holds touch quirks until `.goodbye` (168 frames @ 60 fps = 2.8 s) has finished settling.
    public static let goodbyeSettleSeconds: Double = 3.5

    public private(set) var engine = LuxoQuirkEngine()
    public private(set) var lastInteractionAt: Double = 0
    public private(set) var postGoodbyeQuiet = false
    private var goodbyeSettleUntil: Double = -.infinity
    private var wasSuppressed = false

    public init() {}

    /// Tracks transitions in and out of calls so post-goodbye stays quiet (D9).
    public func noteActivityChange(from previous: AvatarActivity, to next: AvatarActivity, now: Double) {
        guard now.isFinite else { return }
        lastInteractionAt = now
        if next != .idle {
            postGoodbyeQuiet = false
            goodbyeSettleUntil = -.infinity
            return
        }
        if previous != .idle, previous != .arriving {
            postGoodbyeQuiet = true
            goodbyeSettleUntil = now + Self.goodbyeSettleSeconds
            engine.resetQuietStretch()
        } else if previous == .arriving {
            engine.resetQuietStretch()
        }
    }

    /// Resets quiet tracking on a fresh calm return (e.g. foreground wake).
    public func noteWake(now: Double, isSuppressed: Bool) {
        guard now.isFinite else { return }
        lastInteractionAt = now
        syncSuppression(isSuppressed)
        if !isSuppressed {
            postGoodbyeQuiet = false
            goodbyeSettleUntil = -.infinity
            engine.resetQuietStretch()
        }
    }

    /// Resets the quiet timer when the avatar becomes visible again (e.g. sheet closed or
    /// foreground resume) so time hidden behind a sheet never counts as idle watching time.
    public func noteResume(now: Double) {
        guard now.isFinite else { return }
        lastInteractionAt = now
    }

    /// Evaluates a tap on Ferni at rest; ignores taps during goodbye settle, calls, crisis, or flag-off.
    /// Does not clear `postGoodbyeQuiet`, so D9 post-goodbye idle suppression stays intact until a fresh wake.
    public func handleTouch(
        at point: SIMD2<Double>,
        now: Double,
        activity: AvatarActivity,
        enabled: Bool,
        isSuppressed: Bool,
        reduceMotion: Bool
    ) -> KeyedMoment? {
        syncSuppression(isSuppressed)
        guard enabled, now.isFinite, !isSuppressed else { return nil }
        lastInteractionAt = now
        if now < goodbyeSettleUntil { return nil }
        return engine.onTouch(
            at: point, now: now, inCall: activity != .idle,
            enabled: enabled, isSuppressed: isSuppressed, reduceMotion: reduceMotion
        )
    }

    /// Evaluates an earned idle quirk once per quiet stretch while calm and not post-goodbye (D9).
    public func stepFrame(
        now: Double,
        localHour: Double,
        activity: AvatarActivity,
        enabled: Bool,
        isSuppressed: Bool,
        reduceMotion: Bool
    ) -> KeyedMoment? {
        syncSuppression(isSuppressed)
        guard enabled, now.isFinite, !isSuppressed, activity == .idle, !postGoodbyeQuiet, !reduceMotion else {
            return nil
        }
        if now < lastInteractionAt { lastInteractionAt = now }
        return engine.nextIdleQuirk(
            quietSeconds: now - lastInteractionAt,
            localHour: localHour,
            now: now,
            inCall: false,
            enabled: true,
            isSuppressed: false,
            reduceMotion: false
        )
    }

    private func syncSuppression(_ isSuppressed: Bool) {
        if isSuppressed, !wasSuppressed {
            engine.resetAll()
            postGoodbyeQuiet = true
        }
        wasSuppressed = isSuppressed
    }
}
