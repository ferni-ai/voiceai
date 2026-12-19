import FerniDesign
import FerniKit
import FerniVoice
import SwiftUI
import UIKit
#if FERNI_PLAY_DELIGHT
import WidgetKit
#endif

/// Native Play & Daily Spark Arcade (#5383), gated behind `IOS_PLAY_DELIGHT` (default off).
/// Combines Echo Dots, Constellation Connect, Ambient Soundscapes, one-tap Daily Rituals,
/// unlocked Milestones, and the 19-game Play with Ferni library.
struct PlayArcadeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dismiss) private var dismiss

    var onDismissSheet: (() -> Void)? = nil

    @State private var store: PlayArcadeStore?
    @State private var coachingStore: FrontierCoachingStore?
    @State private var selectedCategory: PlayGame.Category = .music
    @State private var launchBanner: String?
    @State private var completingRitualID: String?

    private let progressStore = EchoDotsProgressStore()
    private let constellationProgressStore = ConstellationProgressStore()
    private var isCrisisSuppressed: Bool { CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: FerniSpace.rest) {
                if isCrisisSuppressed {
                    calmSuppressedCard
                } else {
                    if let launchBanner {
                        Text(launchBanner)
                            .font(FerniType.footnote).foregroundStyle(FerniColor.accent)
                            .padding(.horizontal, FerniSpace.pause).padding(.vertical, FerniSpace.breath)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.medium))
                            .overlay(RoundedRectangle(cornerRadius: FerniRadius.medium).stroke(FerniColor.border))
                    }
                    if FrontierCoachingFlag.isOn(), let coachingStore {
                        FrontierCoachingStudioView(
                            props: coachingProps(from: coachingStore),
                            suppressed: isCrisisSuppressed,
                            onRefreshPlaybook: { Task { await coachingStore.refreshMorningPlaybook(hadCrisis: isCrisisSuppressed) } },
                            onSimulateCausal: { sleep, late in Task { await coachingStore.runCounterfactual(sleepHoursTarget: sleep, lateMeetingsTarget: late, hadCrisis: isCrisisSuppressed) } },
                            onSaveDecision: { domain, rule, days in
                                Task {
                                    let draft = rule.isEmpty ? nil : DecisionCapsuleDraft(domain: domain, personalRule: rule, horizonDays: days)
                                    await coachingStore.evaluateDecisionWisdom(newCapsule: draft, domainQuery: domain, hadCrisis: isCrisisSuppressed)
                                }
                            },
                            onRunRehearsal: { topic, candid in
                                Task { await coachingStore.runHonestMirror(domainLabel: topic, style: candid ? .candidPressureTest : .warmSparring, hadCrisis: isCrisisSuppressed) }
                            },
                            onStartVoiceRehearsal: { if !model.call.isActive { closeArcade(); model.talk() } }
                        )
                        .id(model.account.user?.uid)
                    }
                    EchoDotsBoardView(
                        uid: model.account.user?.uid, progressStore: progressStore,
                        reduceMotion: reduceMotion, suppressed: isCrisisSuppressed
                    )
                    ConstellationBoardView(
                        uid: model.account.user?.uid, progressStore: constellationProgressStore,
                        reduceMotion: reduceMotion, suppressed: isCrisisSuppressed
                    )
                    AmbientSanctuaryCard(
                        enabled: PlayArcadeFlag.isOn(),
                        isCrisis: isCrisisSuppressed,
                        inCall: model.call.isActive
                    )
                    if let store {
                        ritualsSection(store: store)
                        gamesSection(store: store)
                    }
                }
            }
            .padding(FerniSpace.rest)
        }
        .background(FerniColor.background.ignoresSafeArea())
        .navigationTitle("Play & rituals")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: isCrisisSuppressed) { _, crisis in
            if crisis { coachingStore?.reset() }
        }
        .task(id: model.account.user?.uid) {
            if store == nil { store = PlayArcadeStore(api: model.api) } else { store?.reset() }
            if FrontierCoachingFlag.isOn() {
                coachingStore?.reset()
                coachingStore = FrontierCoachingStore(api: model.api)
            } else {
                coachingStore?.reset()
                coachingStore = nil
            }
            guard !isCrisisSuppressed, model.account.user?.uid != nil else {
                PlayDelightCleanup.clearWidget()
                return
            }
            await store?.refresh()
            guard !Task.isCancelled, let store, store.hasLoadedRituals else { return }
            PlayDelightCleanup.syncWidget(from: store, uid: model.account.user?.uid, isCrisis: isCrisisSuppressed)
        }
    }

    private func coachingProps(from coaching: FrontierCoachingStore) -> FrontierCoachingProps {
        let noticeFor: (FrontierEngineStatus) -> String? = { status in
            switch status {
            case .unavailable: "Not enabled for this account yet."
            case .failed(let msg): msg
            default: nil
            }
        }
        let formatDelta: (Double?) -> String? = { val in
            guard let val, val.isFinite else { return nil }
            return String(format: "%+.1f", val)
        }
        return FrontierCoachingProps(
            playbookSampleBanner: FrontierCoachingStore.playbookSampleBanner,
            playbookNotice: noticeFor(coaching.playbookStatus),
            briefLines: coaching.playbook?.nextDayBrief ?? [],
            playbooks: (coaching.playbook?.distilledPlaybooks ?? []).map {
                .init(id: $0.id, title: $0.triggerLabel, steps: $0.steps, tone: $0.preferredTone)
            },
            causalSampleBanner: FrontierCoachingStore.causalSampleBanner,
            causalNotice: noticeFor(coaching.causalStatus),
            drivers: coaching.causalDrivers.map {
                .init(
                    id: $0.id,
                    label: $0.cause.replacingOccurrences(of: "_", with: " ").capitalized,
                    effectLabel: String(format: "%+.2f / unit", $0.totalEffectPerUnit),
                    isPositive: $0.direction == "positive"
                )
            },
            focusDeltaText: formatDelta(coaching.counterfactual?.deltas["focus"]),
            energyDeltaText: formatDelta(coaching.counterfactual?.deltas["energy"]),
            wisdomNotice: noticeFor(coaching.wisdomStatus),
            wisdomRows: coaching.wisdomLessons.map {
                .init(id: $0.id, domain: $0.domain, rule: $0.personalRule, horizonDays: $0.horizonDays)
            },
            rehearsalNotice: noticeFor(coaching.rehearsalStatus),
            rehearsalStance: coaching.rehearsalAssessment?.stance.replacingOccurrences(of: "_", with: " ").capitalized,
            rehearsalGuidance: coaching.rehearsalAssessment?.calibratedFrictionDirective,
            isLoading: [coaching.playbookStatus, coaching.causalStatus, coaching.wisdomStatus, coaching.rehearsalStatus]
                .contains(.loading)
        )
    }

    private var calmSuppressedCard: some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text("Taking it slow").font(FerniType.headline).foregroundStyle(FerniColor.textPrimary)
            Text("Playful games stay tucked away right after a heavy moment. Ferni is here whenever you'd like to talk quietly.")
                .font(FerniType.body).foregroundStyle(FerniColor.textSecondary)
        }
        .padding(FerniSpace.rest).frame(maxWidth: .infinity, alignment: .leading)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
    }

    private func ritualsSection(store: PlayArcadeStore) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            HStack {
                Text("Daily rituals").font(FerniType.section).foregroundStyle(FerniColor.textPrimary)
                Spacer()
                if !store.milestones.isEmpty {
                    Label("\(store.milestones.count) milestones", systemImage: "sparkles")
                        .font(FerniType.caption).foregroundStyle(FerniColor.accent)
                }
            }
            if let notice = store.notice {
                Text(notice).font(FerniType.footnote).foregroundStyle(FerniColor.error)
            }
            ForEach(store.rituals) { ritual in
                HStack(spacing: FerniSpace.pause) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(ritual.title).font(FerniType.headline).foregroundStyle(FerniColor.textPrimary)
                        Text(ritual.subtitle).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary)
                    }
                    Spacer()
                    if ritual.currentStreak > 0 {
                        Text("\(ritual.currentStreak)d").font(FerniType.caption).foregroundStyle(FerniColor.textMuted)
                            .accessibilityLabel("\(ritual.currentStreak) day streak")
                    }
                    Button { Task { await checkIn(ritual: ritual, store: store) } } label: {
                        Image(systemName: ritual.completedToday ? "checkmark.circle.fill" : "circle")
                            .font(.title3).foregroundStyle(ritual.completedToday ? FerniColor.success : FerniColor.accent)
                    }
                    .buttonStyle(.plain)
                    .disabled(ritual.completedToday || completingRitualID == ritual.id)
                    .accessibilityLabel(ritual.completedToday ? "\(ritual.title) completed today" : "Complete \(ritual.title)")
                }
                .padding(FerniSpace.pause)
                .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.medium))
                .overlay(RoundedRectangle(cornerRadius: FerniRadius.medium).stroke(FerniColor.border))
            }
        }
    }

    private func gamesSection(store: PlayArcadeStore) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            HStack {
                Text("Play with Ferni").font(FerniType.section).foregroundStyle(FerniColor.textPrimary)
                Spacer()
                if store.stats.gamesPlayed > 0 {
                    Text("\(store.stats.gamesPlayed) played").font(FerniType.caption).foregroundStyle(FerniColor.textMuted)
                }
            }
            Picker("Category", selection: $selectedCategory) {
                Text("Music").tag(PlayGame.Category.music)
                Text("Word & Play").tag(PlayGame.Category.text)
                Text("Reflection").tag(PlayGame.Category.reflection)
            }.pickerStyle(.segmented)

            ForEach(store.games.filter { $0.category == selectedCategory }) { game in
                Button { Task { await play(game) } } label: {
                    HStack(spacing: FerniSpace.pause) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(game.name).font(FerniType.headline).foregroundStyle(FerniColor.textPrimary)
                            Text(game.description).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary)
                                .multilineTextAlignment(.leading)
                            HStack(spacing: FerniSpace.breath) {
                                if let d = game.duration { Text(d).font(FerniType.caption).foregroundStyle(FerniColor.textMuted) }
                                if let diff = game.difficulty { Text(diff).font(FerniType.caption).foregroundStyle(FerniColor.textMuted) }
                            }
                        }
                        Spacer()
                        Image(systemName: model.call.phase == .live ? "play.circle.fill" : "waveform")
                            .font(.title3).foregroundStyle(FerniColor.accent)
                    }
                    .padding(FerniSpace.pause).frame(maxWidth: .infinity, alignment: .leading)
                    .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.medium))
                    .overlay(RoundedRectangle(cornerRadius: FerniRadius.medium).stroke(FerniColor.border))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Play \(game.name)")
            }
        }
    }

    private func checkIn(ritual: DailyRitualCard, store: PlayArcadeStore) async {
        completingRitualID = ritual.id
        defer { completingRitualID = nil }
        if await store.completeRitual(id: ritual.id) {
            PlayDelightCleanup.syncWidget(from: store, uid: model.account.user?.uid, isCrisis: isCrisisSuppressed)
            if !reduceMotion, !isCrisisSuppressed {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            }
        }
    }

    private func play(_ game: PlayGame) async {
        if model.call.phase == .live {
            if await model.call.startGame(game) { closeArcade() }
            else { launchBanner = "Couldn't start \(game.name) right now." }
        } else if !model.call.isActive {
            closeArcade(); model.talk()
        } else {
            launchBanner = "Wait a moment for Ferni to join, then tap \(game.name) again."
        }
    }

    private func closeArcade() { if let onDismissSheet { onDismissSheet() } else { dismiss() } }
}

/// Clears or updates per-account play progress and Lock Screen widget snapshots
/// on sign-out, account deletion, account switch, ritual check-in, or crisis.
enum PlayDelightCleanup {
    @MainActor
    static func syncWidget(from store: PlayArcadeStore, uid: String?, isCrisis: Bool) {
        guard PlayArcadeFlag.isOn(), uid != nil, !isCrisis else {
            clearWidget()
            return
        }
        let completed = store.rituals.filter(\.completedToday).count
        let best = max(store.longestRitualStreak, store.rituals.map(\.currentStreak).max() ?? 0)
        let snapshot = RitualStreakSnapshot(
            completedTodayCount: completed,
            totalRituals: max(store.rituals.count, 1),
            bestStreak: best,
            dayISO: RitualStreakSnapshot.utcDayString()
        )
        RitualStreakSnapshotStore.shared.save(snapshot, isCrisis: false)
        reloadWidget()
    }

    static func forget(uid: String) {
        EchoDotsProgressStore().forget(uid: uid)
        ConstellationProgressStore().forget(uid: uid)
        clearWidget()
    }

    static func clearWidget() {
        RitualStreakSnapshotStore.shared.clear()
        reloadWidget()
    }

    static func reloadWidget() {
        #if FERNI_PLAY_DELIGHT
        WidgetCenter.shared.reloadTimelines(ofKind: RitualStreakSnapshotStore.widgetKind)
        #endif
    }
}

/// Calm 2×2 botanical orb memory board backed by `EchoDotsEngine`.
private struct EchoDotsBoardView: View {
    let uid: String?
    let progressStore: EchoDotsProgressStore
    let reduceMotion: Bool
    let suppressed: Bool

    @State private var engine = EchoDotsEngine(seed: UInt64.random(in: 1...UInt64.max))
    @State private var litColor: EchoDotColor?
    @State private var isPlayingPattern = false
    @State private var statusText = "Tap Replay to see the gentle pattern, then echo it back."
    @State private var playbackTask: Task<Void, Never>?
    @State private var flashTask: Task<Void, Never>?

    private let columns = [GridItem(.flexible(), spacing: FerniSpace.pause), GridItem(.flexible(), spacing: FerniSpace.pause)]

    var body: some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Echo Dots").font(FerniType.section).foregroundStyle(FerniColor.textPrimary)
                    Text("Round \(engine.round) · Best \(engine.bestStreak)").font(FerniType.caption).foregroundStyle(FerniColor.textMuted)
                }
                Spacer()
                Button(isPlayingPattern ? "Listening…" : "Replay") { replayPattern() }
                    .font(FerniType.button).foregroundStyle(FerniColor.accent).disabled(isPlayingPattern)
            }
            Text(statusText).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary)
            LazyVGrid(columns: columns, spacing: FerniSpace.pause) {
                ForEach(EchoDotColor.allCases, id: \.self) { color in
                    let isLit = litColor == color
                    Button { handleTap(color) } label: {
                        RoundedRectangle(cornerRadius: FerniRadius.large)
                            .fill(orbFill(for: color).opacity(isLit ? 1.0 : 0.88)).frame(height: 82)
                            .overlay(
                                Text(color.label)
                                    .font(FerniType.caption)
                                    .foregroundStyle(color == .sage ? FerniColor.onAccent : Color.white)
                            )
                            .scaleEffect(isLit && !reduceMotion ? 1.05 : 1.0)
                            .animation(reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.7), value: isLit)
                    }
                    .buttonStyle(.plain).disabled(isPlayingPattern).accessibilityLabel("\(color.label) orb")
                }
            }
        }
        .padding(FerniSpace.rest)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
        .onAppear { engine = EchoDotsEngine(seed: UInt64.random(in: 1...UInt64.max), bestStreak: progressStore.bestStreak(for: uid)) }
        .onChange(of: uid) { _, nextUID in
            playbackTask?.cancel(); flashTask?.cancel(); isPlayingPattern = false; litColor = nil
            engine = EchoDotsEngine(seed: UInt64.random(in: 1...UInt64.max), bestStreak: progressStore.bestStreak(for: nextUID))
            statusText = "Tap Replay to see the gentle pattern, then echo it back."
        }
        .onDisappear { playbackTask?.cancel(); playbackTask = nil; flashTask?.cancel(); flashTask = nil }
    }

    private func replayPattern(leadPauseMs: Int = 0) {
        playbackTask?.cancel(); flashTask?.cancel()
        let sequence = engine.sequence
        isPlayingPattern = true
        if leadPauseMs == 0 { statusText = "Watch the pattern…" }
        playbackTask = Task { @MainActor in
            defer { litColor = nil; isPlayingPattern = false }
            if leadPauseMs > 0 {
                try? await Task.sleep(for: .milliseconds(leadPauseMs))
                guard !Task.isCancelled else { return }
                statusText = "Watch the pattern…"
            }
            for step in sequence {
                guard !Task.isCancelled else { return }
                litColor = step
                try? await Task.sleep(for: .milliseconds(reduceMotion ? 520 : 420))
                litColor = nil
                try? await Task.sleep(for: .milliseconds(180))
            }
            if !Task.isCancelled { statusText = "Your turn (\(sequence.count) notes)." }
        }
    }

    private func handleTap(_ color: EchoDotColor) {
        if !reduceMotion, !suppressed { UIImpactFeedbackGenerator(style: .soft).impactOccurred() }
        flashTask?.cancel(); litColor = color
        flashTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(160))
            if !Task.isCancelled, litColor == color { litColor = nil }
        }
        switch engine.tap(color) {
        case .matched(let step, let total): statusText = "\(step) of \(total) matched."
        case .roundCleared(let nextRound, _, let best):
            progressStore.recordBest(best, for: uid)
            statusText = "Lovely. Round \(nextRound) is ready."
            replayPattern(leadPauseMs: 550)
        case .tryAgain(let round): statusText = "No rush. Tap Replay to try round \(round) again."
        }
    }

    /// High-contrast botanical tones (>= 4.5:1 in light and dark modes; Sage pairs with `FerniColor.onAccent`).
    private func orbFill(for color: EchoDotColor) -> Color {
        switch color {
        case .sage: FerniColor.accent
        case .terracotta: Color(red: 0.62, green: 0.25, blue: 0.18)
        case .amber: Color(red: 0.55, green: 0.35, blue: 0.08)
        case .mist: Color(red: 0.18, green: 0.32, blue: 0.40)
        }
    }
}
