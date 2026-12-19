import FerniDesign
import Foundation

/// The avatar's live state for the screen: `AvatarDirector` on a real clock.
/// One pending wake-up at a time (the director's next deadline), no Timer and
/// no asyncAfter. Effects go to `play`, which the app wires to haptics and
/// VoiceOver announcements.
@MainActor
@Observable
public final class AvatarModel {
    public private(set) var director = AvatarDirector()
    private let started = ContinuousClock.now
    private let play: @MainActor (AvatarEffect) -> Void
    private var wake: Task<Void, Never>?

    public init(play: @escaping @MainActor (AvatarEffect) -> Void = { _ in }) {
        self.play = play
    }

    public var pose: AvatarPose { director.pose }
    public var expression: AvatarExpression { director.expression }
    public var personaID: String { director.personaID }
    public var musicBpm: Double? { director.musicBpm }
    public var guestReaction: GuestReaction? { director.guestReaction }
    public var guestReactionSequence: Int { director.guestReactionSequence }
    public private(set) var isRaining = false

    /// Feature gate mirroring `IOS_LIVING_CRAFT` / `ALIVE_GUEST_REACTIONS` (default off).
    public var aliveGuestReactionsEnabled: Bool {
        get { director.aliveGuestReactionsEnabled }
        set {
            director.aliveGuestReactionsEnabled = newValue
            if !newValue { isRaining = false }
        }
    }

    public var crisisState: CallCrisisState {
        get { director.crisisState }
        set {
            director.crisisState = newValue
            if newValue != .none { isRaining = false }
        }
    }

    /// Reduce Motion lengthens the turn settle (the view drops scale and gaze).
    public var reduceMotion: Bool {
        get { director.reduceMotion }
        set { director.reduceMotion = newValue }
    }

    public func send(_ event: CallEvent) {
        if event == .ended || event == .failed { isRaining = false }
        apply(director.send(event, now: ContinuousClock.now - started))
    }

    /// Consumes `guest_micro_react`, `music_bpm`, and `ambient_weather` side-events.
    public func consumeSideEvent(_ json: [String: Any]) {
        apply(director.consumeSideEvent(json, now: ContinuousClock.now - started))
        guard director.aliveGuestReactionsEnabled, director.crisisState == .none else {
            isRaining = false
            return
        }
        if (json["type"] as? String) == "ambient_weather" {
            if let flag = json["is_raining"] as? Bool {
                isRaining = flag
            } else if let condition = (json["condition"] as? String)?.lowercased() {
                isRaining = Self.rainConditions.contains(condition)
            }
        }
    }

    /// Consumes `music_bpm`, `guest_micro_react`, and `is_raining` participant attributes.
    public func consumeAttributes(_ attributes: [String: String]) {
        apply(director.consumeAttributes(attributes, now: ContinuousClock.now - started))
        guard director.aliveGuestReactionsEnabled, director.crisisState == .none else {
            isRaining = false
            return
        }
        if let rawRain = attributes["ferni.is_raining"] ?? attributes["is_raining"] {
            let lowered = rawRain.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if lowered == "true" || lowered == "1" {
                isRaining = true
            } else if lowered == "false" || lowered == "0" {
                isRaining = false
            }
        }
    }

    private static let rainConditions: Set<String> = ["rain", "rainy", "drizzle", "showers", "storm", "thunderstorm"]

    private func apply(_ effects: [AvatarEffect]) {
        effects.forEach(play)
        wake?.cancel()
        guard let deadline = director.nextDeadline else { return }
        let at = started + deadline
        wake = Task { [weak self] in
            try? await Task.sleep(until: at, clock: .continuous)
            guard !Task.isCancelled, let self else { return }
            self.apply(self.director.tick(now: ContinuousClock.now - self.started))
        }
    }
}
