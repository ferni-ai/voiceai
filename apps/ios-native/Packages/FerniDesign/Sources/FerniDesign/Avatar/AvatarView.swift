import SwiftUI

/// Ferni, live: the GPU-rendered body from the owner's alive prototype
/// (`AliveShader`), moved by `AliveRig` on a single TimelineView clock
/// (ios-motion-spec §6.10).
///
/// The view takes a square slot in the layout; the Metal canvas extends past
/// it (headroom for hops, the ring and the corner teammate) so Ferni is never
/// clipped. Display rate (120 Hz on ProMotion) only while speaking; 30 fps
/// otherwise and always in Low Power Mode or when the device is hot; paused
/// when the app isn't active or something covers Ferni (`covered`). Reduce Motion scales motion to 35% and skips
/// the big moments.
public struct AvatarView: View {
    let persona: WindowPersona
    let expression: AvatarExpression
    let activity: AvatarActivity
    let level: @Sendable () -> Float
    let name: String
    let covered: Bool
    let onCue: ((KeyedCue) -> Void)?
    let reading: Bool
    let wake: Int
    let personSpeaking: Bool
    let crisisSuppressed: Bool
    let isSuppressed: @MainActor () -> Bool
    let livingCraftEnabled: Bool
    let playDelightEnabled: Bool
    let musicBpm: Double?
    let guestReaction: GuestReaction?
    let guestReactionSequence: Int
    let isRaining: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.displayScale) private var displayScale
    @State private var rig = AliveRig()
    @State private var tilt = DeviceTiltTracker()
    @State private var quirkSession = AvatarQuirkSession()
    @State private var woke = Date()
    @State private var lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
    @State private var hot = ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue
    @State private var slot = CGSize.zero
    @State private var arrivingSince: Date?
    @State private var arrivedThisCall = false

    /// Canvas size and Ferni's place in it, in slot widths.
    static let canvas = CGSize(width: 1.7, height: 1.5)
    static let radius = 0.30, lift = 0.1
    /// Expressions that earn the hand-keyed "big win".
    static let wins: Set<AvatarExpression> = [.cheering, .proud, .excited]
    /// The part of the slot a finger can touch: Ferni himself (radius 0.30 of
    /// the slot) with a little slop, never the slot's corners.
    static let touchScale = 0.7

    /// - Parameters:
    ///   - level: Ferni's voice level from the remote audio track, read once per frame.
    ///   - onCue: what the body asks the app for (a haptic on a touch, a chime on landing), after each frame.
    public init(
        persona: WindowPersona, expression: AvatarExpression, activity: AvatarActivity,
        name: String = "Ferni", covered: Bool = false, wake: Int = 0, personSpeaking: Bool = false,
        crisisSuppressed: Bool = false,
        level: @escaping @Sendable () -> Float = { 0 },
        reading: Bool = false, onCue: ((KeyedCue) -> Void)? = nil,
        isSuppressed: @escaping @MainActor () -> Bool = { false },
        livingCraftEnabled: Bool = false,
        playDelightEnabled: Bool = false,
        musicBpm: Double? = nil,
        guestReaction: GuestReaction? = nil,
        guestReactionSequence: Int = 0,
        isRaining: Bool = false
    ) {
        self.persona = persona
        self.expression = expression
        self.activity = activity
        self.name = name
        self.covered = covered
        self.level = level
        self.onCue = onCue
        self.reading = reading
        self.wake = wake
        self.personSpeaking = personSpeaking
        self.crisisSuppressed = crisisSuppressed
        self.isSuppressed = isSuppressed
        self.livingCraftEnabled = livingCraftEnabled
        self.playDelightEnabled = playDelightEnabled
        self.musicBpm = musicBpm
        self.guestReaction = guestReaction
        self.guestReactionSequence = guestReactionSequence
        self.isRaining = isRaining
    }

    private var currentlySuppressed: Bool { crisisSuppressed || isSuppressed() }

    private var tiltEligible: Bool {
        livingCraftEnabled && !reduceMotion && !lowPower && !hot && !covered && scenePhase == .active
    }

    public var body: some View {
        Color.clear
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                GeometryReader { geo in
                    let side = min(geo.size.width, geo.size.height)
                    if let renderer = AliveRenderer.shared {
                        let throttled = lowPower || hot
                        let clock = Self.schedule(
                            speaking: activity == .speaking, throttled: throttled,
                            covered: covered, active: scenePhase == .active
                        )
                        TimelineView(.animation(minimumInterval: clock.interval, paused: clock.paused)) { timeline in
                            let suppressed = currentlySuppressed
                            let u = frame(at: timeline.date, suppressed: suppressed)
                            let w = side * Self.canvas.width, h = side * Self.canvas.height, r = side * Self.radius
                            ZStack {
                                VoiceResonanceAura(
                                    persona: persona,
                                    voiceLevel: rig.voiceLevel,
                                    personSpeaking: personSpeaking,
                                    activity: activity,
                                    enabled: livingCraftEnabled,
                                    reduceMotion: reduceMotion,
                                    isSuppressed: suppressed
                                )
                                .frame(width: r * 2.6, height: r * 2.6)
                                .offset(y: side * Self.lift)
                                AliveMetalView(
                                    renderer: renderer, uniforms: u,
                                    radius: Float(Self.radius / Self.canvas.width), below: Float(Self.lift / Self.canvas.width),
                                    scale: Self.renderScale(display: displayScale, throttled: throttled)
                                )
                                AliveParticles(
                                    particles: rig.particles,
                                    centre: CGPoint(x: w / 2 + CGFloat(u.pos.x) * r, y: h / 2 + side * Self.lift - CGFloat(u.pos.y) * r),
                                    radius: r
                                )
                            }
                        }
                        .frame(width: side * Self.canvas.width, height: side * Self.canvas.height)
                        .position(x: geo.size.width / 2, y: geo.size.height / 2 - side * Self.lift)
                    } else {
                        AvatarPortrait(persona: persona) // no Metal: Ferni at rest
                    }
                }
                .allowsHitTesting(false)
            }
            .onGeometryChange(for: CGSize.self) { $0.size } action: { slot = $0 }
            // At rest Ferni can be touched; in a call only the app's own gestures apply.
            .contentShape(.interaction, Circle().scale(Self.touchScale))
            .gesture(SpatialTapGesture().onEnded { touch(at: $0.location) }, including: activity == .idle ? .all : .none)
            .accessibilityElement()
            .accessibilityLabel(name)
            .accessibilityValue(Self.words(for: activity, name: name))
            .onAppear {
                rig.show(persona, animated: false)
                if let moment = Self.launchMoment(reduceMotion: reduceMotion) { rig.play(moment) }
                tilt.setActive(tiltEligible && !currentlySuppressed)
            }
            .onDisappear { tilt.stop() }
            .onChange(of: tiltEligible) { _, eligible in tilt.setActive(eligible && !currentlySuppressed) }
            .onChange(of: persona) { _, next in
                // In a call a new teammate arrives at the family table; at home the light just changes.
                if activity == .idle { rig.show(next) } else { rig.handOff(to: next) }
            }
            .onChange(of: activity) { previous, next in
                if playDelightEnabled {
                    quirkSession.noteActivityChange(from: previous, to: next, now: Date().timeIntervalSince(woke))
                }
                if next == .arriving, previous == .idle { arrivingSince = .now }
                let waited = arrivingSince.map { Date.now.timeIntervalSince($0) } ?? 0
                switch Self.joinPlan(from: previous, to: next, waited: waited, reduceMotion: reduceMotion, arrived: arrivedThisCall) {
                case .hop: rig.play(.join); arrivedThisCall = true
                case .settle: [KeyedCue.arrivalChime, .land].forEach { onCue?($0) }; arrivedThisCall = true
                case .none: if next != .arriving, previous == .arriving { arrivedThisCall = true }
                }
                if next == .idle { arrivedThisCall = false; arrivingSince = nil }
                if next == .idle, previous != .idle, previous != .arriving {
                    if !reduceMotion { rig.play(.goodbye) }
                    rig.dismissGuest()
                }
            }
            .onChange(of: covered) { wasCovered, isCovered in
                if playDelightEnabled, wasCovered, !isCovered {
                    quirkSession.noteResume(now: Date().timeIntervalSince(woke))
                }
            }
            .onChange(of: scenePhase) { previous, next in
                if playDelightEnabled, previous != .active, next == .active {
                    quirkSession.noteResume(now: Date().timeIntervalSince(woke))
                }
            }
            // Back after a long time away: he wakes where he is, as on opening the app.
            .onChange(of: wake) { _, _ in
                if playDelightEnabled {
                    quirkSession.noteWake(now: Date().timeIntervalSince(woke), isSuppressed: currentlySuppressed)
                }
                if activity == .idle, let moment = Self.launchMoment(reduceMotion: reduceMotion) { rig.play(moment) }
            }
            .onChange(of: expression) { _, next in
                if Self.winPlays(next, reduceMotion: reduceMotion, personSpeaking: personSpeaking, crisisSuppressed: currentlySuppressed) { rig.play(.win) }
            }
            .onChange(of: guestReactionSequence) { _, _ in
                if livingCraftEnabled, !currentlySuppressed, !reduceMotion, let reaction = guestReaction {
                    _ = rig.reactGuest(reaction)
                }
            }
            .onReceive(NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange)) { _ in
                lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
            }
            .onReceive(NotificationCenter.default.publisher(for: ProcessInfo.thermalStateDidChangeNotification)) { _ in
                hot = ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue
            }
    }

    /// A tap at `location` in the slot, as a point in Ferni radii from his centre.
    private func touch(at location: CGPoint) {
        let side = min(slot.width, slot.height)
        guard side > 0 else { return }
        let r = side * Self.radius
        let point = SIMD2((location.x - slot.width / 2) / r, (slot.height / 2 - location.y) / r)
        rig.poke(at: point)
        if playDelightEnabled,
           let moment = quirkSession.handleTouch(
               at: point, now: Date().timeIntervalSince(woke), activity: activity,
               enabled: true, isSuppressed: currentlySuppressed, reduceMotion: reduceMotion
           ) {
            rig.play(moment)
        }
    }

    /// One frame: this moment's inputs into the rig, out come the uniforms.
    private func frame(at date: Date, suppressed: Bool) -> AliveUniforms {
        rig.activity = activity
        rig.expression = expression.rawValue
        rig.voiceLevel = level()
        rig.reduceMotion = reduceMotion
        rig.reading = reading
        rig.isUserSpeaking = personSpeaking
        rig.isSuppressed = suppressed
        let guestAllowed = livingCraftEnabled && !suppressed && !reduceMotion
        rig.guestReactionsEnabled = guestAllowed
        rig.musicBpm = guestAllowed ? musicBpm : nil
        let dark = colorScheme == .dark
        rig.dark = dark
        let elapsed = date.timeIntervalSince(woke)
        // Step the rig first so `rig.time` reflects `elapsed` before any idle quirk starts.
        var u = rig.frame(at: elapsed)
        let localHour: Double? = (playDelightEnabled || livingCraftEnabled) ? {
            let comps = Calendar.current.dateComponents([.hour, .minute], from: date)
            return Double(comps.hour ?? 12) + Double(comps.minute ?? 0) / 60.0
        }() : nil
        if playDelightEnabled, let hour = localHour,
           let moment = quirkSession.stepFrame(
               now: elapsed, localHour: hour, activity: activity,
               enabled: true, isSuppressed: suppressed, reduceMotion: reduceMotion
           ) {
            rig.play(moment)
        }
        // After the frame, never during it: the app's handlers may change state.
        if let onCue, !rig.cues.isEmpty {
            let cues = rig.cues
            Task { @MainActor in cues.forEach(onCue) }
        }
        if livingCraftEnabled {
            let shouldTilt = tiltEligible && !suppressed
            if tilt.isActive != shouldTilt {
                Task { @MainActor [tilt] in tilt.setActive(shouldTilt) }
            }
        }
        u.light(dark: dark, roomTop: linear(hex: dark ? "#1e1a16" : "#faf8f5"), roomBottom: linear(hex: dark ? "#14110e" : "#efe9e0"))
        if livingCraftEnabled, let hour = localHour {
            let gate = AliveAtmosphere.GateSnapshot(
                state: suppressed ? "crisis" : "none",
                suppressPlayfulSounds: suppressed,
                suppressCelebrations: suppressed,
                heavyCallSticky: suppressed,
                sessionPlayfulness: "subtle"
            )
            let atmosphere = AliveAtmosphere.resolve(
                localHour: hour, isRaining: isRaining && !suppressed, enabled: true, gate: gate, reduceMotion: reduceMotion
            )
            u.applyLivingPresence(
                tilt: suppressed ? .zero : tilt.current, atmosphere: atmosphere, enabled: true,
                gate: gate, reduceMotion: reduceMotion, isSuppressed: suppressed
            )
        }
        return u
    }

    /// What plays when Ferni first appears: he wakes where he is (gap 3).
    /// Under Reduce Motion he's simply there.
    static func launchMoment(reduceMotion: Bool) -> KeyedMoment? { reduceMotion ? nil : .wake }

    /// What Ferni's body does when he joins a call (gap 4): the keyed join
    /// (`hop`); for a join under ~300 ms only its note and tap (`settle`), so
    /// a fast join never feels slowed down; nothing under Reduce Motion (the
    /// director plays the note and tap) or after he already arrived this call.
    enum JoinPlan: Equatable { case hop, settle, none }

    static func joinPlan(from: AvatarActivity, to: AvatarActivity, waited: Double, reduceMotion: Bool, arrived: Bool) -> JoinPlan {
        guard from == .arriving, to == .listening || to == .speaking, !arrived, !reduceMotion else { return .none }
        return waited < 0.3 ? .settle : .hop
    }

    /// The big win (a spin and hops) plays for a celebrating face, never while
    /// the person is speaking (it would spin over them), not under Reduce Motion,
    /// and never during a crisis (#2868 item 46).
    static func winPlays(
        _ expression: AvatarExpression, reduceMotion: Bool, personSpeaking: Bool, crisisSuppressed: Bool = false
    ) -> Bool {
        wins.contains(expression) && !reduceMotion && !personSpeaking && !crisisSuppressed
    }

    /// Ferni draws at the screen's own scale (3x on most iPhones, gap 8), at
    /// most 3x; 1.5x in Low Power Mode or when the device is hot.
    static func renderScale(display: CGFloat, throttled: Bool) -> CGFloat {
        throttled ? 1.5 : min(max(display, 1), 3)
    }

    /// Frame interval (nil = the display's rate) and whether the clock is paused.
    static func schedule(speaking: Bool, throttled: Bool, covered: Bool, active: Bool) -> (interval: Double?, paused: Bool) {
        (speaking && !throttled ? nil : 1.0 / 30, covered || !active)
    }

    static func words(for activity: AvatarActivity, name: String) -> String {
        switch activity {
        case .idle: "\(name) is here"
        case .arriving: "\(name) is on the way"
        case .listening: "\(name) is listening"
        case .thinking: "\(name) is thinking"
        case .speaking: "\(name) is speaking"
        case .reconnecting: "Reconnecting"
        case .error: "\(name) couldn't connect"
        }
    }
}

/// What Ferni is doing, as the avatar shows it.
public enum AvatarActivity: Equatable, Sendable {
    case idle, arriving, listening, thinking, speaking, reconnecting, error
}
