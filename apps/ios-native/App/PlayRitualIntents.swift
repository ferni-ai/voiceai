#if FERNI_PLAY_DELIGHT
import AppIntents
import FerniKit
import FerniVoice

/// Daily rituals available to Siri and Shortcuts when `IOS_PLAY_DELIGHT` is enabled (#5383).
enum RitualOption: String, AppEnum {
    case skyCheck = "ferni-sky-check"
    case morningStillness = "nayan-morning-stillness"
    case habitHeartbeat = "maya-habit-heartbeat"
    case todaysChapter = "jordan-todays-chapter"

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Daily Ritual"
    static let caseDisplayRepresentations: [RitualOption: DisplayRepresentation] = [
        .skyCheck: "Sky Check",
        .morningStillness: "Morning Stillness",
        .habitHeartbeat: "Habit Heartbeat",
        .todaysChapter: "Today's Chapter",
    ]
}

/// Curated voice games available to Siri and Shortcuts when `IOS_PLAY_DELIGHT` is enabled (#5383).
enum VoiceGameOption: String, AppEnum {
    case twentyQuestions = "20-questions"
    case wouldYouRather = "would-you-rather"
    case wordAssociation = "word-association"
    case oneWordSong = "one-word-song"
    case storyBuilder = "story-builder"
    case tinyWinTracker = "tiny-win-tracker"

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Ferni Game"
    static let caseDisplayRepresentations: [VoiceGameOption: DisplayRepresentation] = [
        .twentyQuestions: "20 Questions",
        .wouldYouRather: "Would You Rather",
        .wordAssociation: "Word Association",
        .oneWordSong: "One Word Song",
        .storyBuilder: "Story Builder",
        .tinyWinTracker: "Tiny Win Tracker",
    ]
}

/// "Complete a Ferni ritual": logs a daily check-in through `/api/rituals/:id/complete`.
/// Strictly gated behind `PlayArcadeFlag.isOn()` (`IOS_PLAY_DELIGHT`, off by default) and crisis suppression.
struct StartDailyRitualIntent: AppIntent {
    static let title: LocalizedStringResource = "Complete a Ferni ritual"
    static let description = IntentDescription("Log a daily check-in ritual with Ferni.")
    static let supportedModes: IntentModes = .foreground

    @Parameter(title: "Ritual", default: .skyCheck)
    var ritual: RitualOption

    init() {}

    init(ritual: RitualOption) {
        self.ritual = ritual
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let isCrisis = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        if isCrisis { PlayDelightCleanup.clearWidget() }
        let gate = PlayRitualIntentRouter.gate(playDelightEnabled: PlayArcadeFlag.isOn(), isCrisis: isCrisis)
        guard gate == .allow else {
            return .result(dialog: IntentDialog(stringLiteral: PlayRitualIntentRouter.unavailableDialog(for: gate)))
        }
        guard let model = AppModel.shared,
              let card = PlayRitualIntentRouter.resolveRitual(id: ritual.rawValue) else {
            return .result(dialog: "Open Ferni to complete your daily ritual.")
        }
        // Resolve cold-launch `.starting` state before inspecting `needsSignIn`.
        await model.account.start()
        if model.account.needsSignIn {
            model.isSigningIn = true
            return .result(dialog: "Sign in to Ferni to log \(card.title).")
        }
        let store = PlayArcadeStore(api: model.api)
        let saved = await store.completeRitual(id: card.id)
        guard saved else {
            return .result(dialog: "Couldn't log \(card.title) right now. Try again in a moment.")
        }
        await store.refresh()
        if store.hasLoadedRituals {
            PlayDelightCleanup.syncWidget(
                from: store,
                uid: model.account.user?.uid,
                isCrisis: CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
            )
        }
        let streak = store.rituals.first(where: { $0.id == card.id })?.currentStreak ?? 1
        let posture = FocusFilterPostureStore().load(hadCrisis: CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis)
        let message = PlayRitualIntentRouter.ritualCompletedDialog(title: card.title, streak: streak, posture: posture)
        return .result(dialog: IntentDialog(stringLiteral: message))
    }
}

/// "Play a game with Ferni": launches a voice game if already live, or starts talking with Ferni
/// through the same consent/sign-in door as `TalkIntent`.
struct PlayGameWithFerniIntent: AppIntent {
    static let title: LocalizedStringResource = "Play a game with Ferni"
    static let description = IntentDescription("Start a voice conversation with Ferni to play a game together.")
    static let supportedModes: IntentModes = .foreground

    @Parameter(title: "Game", default: .twentyQuestions)
    var game: VoiceGameOption

    init() {}

    init(game: VoiceGameOption) {
        self.game = game
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let isCrisis = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        let gate = PlayRitualIntentRouter.gate(playDelightEnabled: PlayArcadeFlag.isOn(), isCrisis: isCrisis)
        guard gate == .allow else {
            return .result(dialog: IntentDialog(stringLiteral: PlayRitualIntentRouter.unavailableDialog(for: gate)))
        }
        guard let model = AppModel.shared,
              let playGame = PlayRitualIntentRouter.resolveGame(id: game.rawValue) else {
            return .result(dialog: "Open Ferni to play together.")
        }
        let posture = FocusFilterPostureStore().load(hadCrisis: isCrisis)
        if model.call.phase == .live {
            let started = await model.call.startGame(playGame)
            let message = started
                ? PlayRitualIntentRouter.gameReadyDialog(name: playGame.name, alreadyLive: true, posture: posture)
                : "Couldn't start \(playGame.name) right now."
            return .result(dialog: IntentDialog(stringLiteral: message))
        }
        if !model.call.isActive {
            model.talk()
        }
        let message = PlayRitualIntentRouter.gameReadyDialog(name: playGame.name, alreadyLive: false, posture: posture)
        return .result(dialog: IntentDialog(stringLiteral: message))
    }
}

/// Focus mode posture options exposed to iOS Focus Filters (`#5383`).
enum FocusPostureOption: String, AppEnum {
    case personal
    case work
    case sleep
    case quiet

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Ferni Focus Posture"
    static let caseDisplayRepresentations: [FocusPostureOption: DisplayRepresentation] = [
        .personal: "Warm and open",
        .work: "Focused and concise",
        .sleep: "Quiet wind-down",
        .quiet: "Calm and minimal",
    ]

    var posture: FerniFocusPosture {
        FerniFocusPosture(rawValue: rawValue) ?? .personal
    }
}

/// Adapts Ferni's tone and playful-cue posture automatically when an iOS Focus activates (#5383).
struct FerniFocusFilterIntent: SetFocusFilterIntent {
    static let title: LocalizedStringResource = "Set Ferni Focus posture"
    static let description: IntentDescription? = IntentDescription("Adapt how brief and quiet Ferni stays during this Focus.")

    @Parameter(title: "Posture", default: .personal)
    var posture: FocusPostureOption

    init() {}

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "Ferni Focus", subtitle: "\(posture.posture.summaryLabel)")
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        let isCrisis = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        let store = FocusFilterPostureStore()
        if PlayArcadeFlag.isOn() {
            store.save(posture.posture, hadCrisis: isCrisis)
        } else {
            store.clear()
        }
        if isCrisis { OfflineMemoTriageStore.shared.wipeAllPersisted() }
        return .result()
    }
}

/// "Capture a thought for Ferni": distills a quick note locally on-device with zero network (#5383).
struct CaptureOfflineThoughtIntent: AppIntent {
    static let title: LocalizedStringResource = "Capture a thought for Ferni"
    static let description = IntentDescription("Distill a quick private note on-device without leaving what you're doing.")
    static let supportedModes: IntentModes = .background

    @Parameter(title: "Thought")
    var thought: String

    init() {}

    init(thought: String) {
        self.thought = thought
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let isCrisis = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        if isCrisis { OfflineMemoTriageStore.shared.wipeAllPersisted() }
        let gate = PlayRitualIntentRouter.gate(playDelightEnabled: PlayArcadeFlag.isOn(), isCrisis: isCrisis)
        guard gate == .allow else {
            return .result(dialog: IntentDialog(stringLiteral: PlayRitualIntentRouter.unavailableDialog(for: gate)))
        }
        guard let model = AppModel.shared else {
            OfflineMemoTriageStore.shared.useAccount(nil)
            return .result(dialog: "Open Ferni to capture a private thought.")
        }
        if model.account.user == nil {
            await model.account.start()
        }
        let crisisNow = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        if crisisNow {
            OfflineMemoTriageStore.shared.wipeAllPersisted()
            return .result(dialog: IntentDialog(stringLiteral: PlayRitualIntentRouter.unavailableDialog(for: .crisisSuppressed)))
        }
        guard !model.account.needsSignIn, let uid = model.account.user?.uid, !uid.isEmpty else {
            OfflineMemoTriageStore.shared.useAccount(nil)
            return .result(dialog: "Sign in to Ferni to capture private thoughts.")
        }
        OfflineMemoTriageStore.shared.useAccount(uid)
        guard let envelope = OfflineMemoTriageStore.shared.capture(rawText: thought, hadCrisis: crisisNow) else {
            return .result(dialog: "Say or type a short note to capture it.")
        }
        let posture = FocusFilterPostureStore().load(hadCrisis: crisisNow)
        let message = PlayRitualIntentRouter.capturedThoughtDialog(kind: envelope.kind, posture: posture)
        return .result(dialog: IntentDialog(stringLiteral: message))
    }
}
#endif
