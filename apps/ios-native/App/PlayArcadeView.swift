import FerniDesign
import FerniKit
import FerniVoice
import SwiftUI
import UIKit

/// Native Play & Daily Spark Arcade (#5383), gated behind `IOS_PLAY_DELIGHT` (default off).
/// Combines Echo Dots (a calm tactile pattern game), one-tap Daily Rituals (`/api/rituals`),
/// unlocked Milestones, and the 19-game Play with Ferni library.
struct PlayArcadeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dismiss) private var dismiss

    @State private var store: PlayArcadeStore?
    @State private var selectedCategory: PlayGame.Category = .music
    @State private var launchBanner: String?
    @State private var completingRitualID: String?

    private let progressStore = EchoDotsProgressStore()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: FerniSpace.rest) {
                if CrisisMarker.latestCallHadCrisis {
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
                    EchoDotsBoardView(
                        uid: model.account.user?.uid,
                        progressStore: progressStore,
                        reduceMotion: reduceMotion,
                        suppressed: CrisisMarker.latestCallHadCrisis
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
        .task(id: model.account.user?.uid) {
            if store == nil { store = PlayArcadeStore(api: model.api) } else { store?.reset() }
            guard !CrisisMarker.latestCallHadCrisis else { return }
            await store?.refresh()
        }
    }

    private var calmSuppressedCard: some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text("Taking it slow").font(FerniType.headline).foregroundStyle(FerniColor.textPrimary)
            Text("Playful games stay tucked away right after a heavy moment. Ferni is here whenever you'd like to talk quietly.")
                .font(FerniType.body).foregroundStyle(FerniColor.textSecondary)
        }
        .padding(FerniSpace.rest)
        .frame(maxWidth: .infinity, alignment: .leading)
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
            }
            .pickerStyle(.segmented)

            ForEach(store.games.filter { $0.category == selectedCategory }) { game in
                Button { Task { await play(game) } } label: {
                    HStack(spacing: FerniSpace.pause) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(game.name).font(FerniType.headline).foregroundStyle(FerniColor.textPrimary)
                            Text(game.description).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary)
                                .multilineTextAlignment(.leading)
                            HStack(spacing: FerniSpace.breath) {
                                if let duration = game.duration {
                                    Text(duration).font(FerniType.caption).foregroundStyle(FerniColor.textMuted)
                                }
                                if let difficulty = game.difficulty {
                                    Text(difficulty).font(FerniType.caption).foregroundStyle(FerniColor.textMuted)
                                }
                            }
                        }
                        Spacer()
                        Image(systemName: model.call.phase == .live ? "play.circle.fill" : "waveform")
                            .font(.title3).foregroundStyle(FerniColor.accent)
                    }
                    .padding(FerniSpace.pause)
                    .frame(maxWidth: .infinity, alignment: .leading)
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
        let ok = await store.completeRitual(id: ritual.id)
        if ok, !reduceMotion, !CrisisMarker.latestCallHadCrisis {
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        }
    }

    private func play(_ game: PlayGame) async {
        if model.call.phase == .live {
            let sent = await model.call.startGame(game)
            launchBanner = sent ? "Asked Ferni to start \(game.name)." : "Couldn't start \(game.name) right now."
            if sent { dismiss() }
        } else {
            launchBanner = "Starting a call with Ferni so you can play \(game.name)."
            dismiss()
            model.talk()
        }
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
                    Text("Round \(engine.round) · Best \(engine.bestStreak)")
                        .font(FerniType.caption).foregroundStyle(FerniColor.textMuted)
                }
                Spacer()
                Button(isPlayingPattern ? "Listening…" : "Replay") { replayPattern() }
                    .font(FerniType.button).foregroundStyle(FerniColor.accent)
                    .disabled(isPlayingPattern)
            }
            Text(statusText).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary)

            LazyVGrid(columns: columns, spacing: FerniSpace.pause) {
                ForEach(EchoDotColor.allCases, id: \.self) { color in
                    let isLit = litColor == color
                    Button { handleTap(color) } label: {
                        RoundedRectangle(cornerRadius: FerniRadius.large)
                            .fill(orbFill(for: color).opacity(isLit ? 1.0 : 0.72))
                            .frame(height: 82)
                            .overlay(Text(color.label).font(FerniType.caption).foregroundStyle(Color.white))
                            .scaleEffect(isLit && !reduceMotion ? 1.05 : 1.0)
                            .animation(reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.7), value: isLit)
                    }
                    .buttonStyle(.plain)
                    .disabled(isPlayingPattern)
                    .accessibilityLabel("\(color.label) orb")
                }
            }
        }
        .padding(FerniSpace.rest)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
        .onAppear { engine = EchoDotsEngine(seed: UInt64.random(in: 1...UInt64.max), bestStreak: progressStore.bestStreak(for: uid)) }
        .onChange(of: uid) { oldUID, nextUID in
            if let oldUID, nextUID == nil { progressStore.forget(uid: oldUID) }
            playbackTask?.cancel(); flashTask?.cancel()
            isPlayingPattern = false; litColor = nil
            engine = EchoDotsEngine(seed: UInt64.random(in: 1...UInt64.max), bestStreak: progressStore.bestStreak(for: nextUID))
            statusText = "Tap Replay to see the gentle pattern, then echo it back."
        }
        .onDisappear {
            playbackTask?.cancel(); playbackTask = nil
            flashTask?.cancel(); flashTask = nil
        }
    }

    private func replayPattern() {
        playbackTask?.cancel(); flashTask?.cancel()
        let sequence = engine.sequence
        isPlayingPattern = true
        statusText = "Watch the pattern…"
        playbackTask = Task { @MainActor in
            defer { litColor = nil; isPlayingPattern = false }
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
        flashTask?.cancel()
        litColor = color
        flashTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(160))
            if !Task.isCancelled, litColor == color { litColor = nil }
        }
        switch engine.tap(color) {
        case .matched(let step, let total):
            statusText = "\(step) of \(total) matched."
        case .roundCleared(let nextRound, _, let best):
            progressStore.recordBest(best, for: uid)
            statusText = "Lovely. Round \(nextRound) is ready."
            replayPattern()
        case .tryAgain(let round):
            statusText = "No rush. Tap Replay to try round \(round) again."
        }
    }

    private func orbFill(for color: EchoDotColor) -> Color {
        switch color {
        case .sage: Color(red: 0.36, green: 0.54, blue: 0.42)
        case .terracotta: Color(red: 0.78, green: 0.42, blue: 0.33)
        case .amber: Color(red: 0.80, green: 0.58, blue: 0.24)
        case .mist: Color(red: 0.40, green: 0.54, blue: 0.64)
        }
    }
}
