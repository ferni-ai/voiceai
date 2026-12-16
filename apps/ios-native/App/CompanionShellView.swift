import FerniDesign
import FerniKit
import SwiftUI

/// Liquid Glass 3-surface companion shell for iPhone (`IOS_COMPANION_SHELL`, default off):
/// **Your World** · **The Room** · **Our Story**. Active calls and crisis collapse back to The Room.
struct CompanionShellView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var selected: CompanionSurface = .theRoom
    @Namespace private var glass

    private var showsNavigation: Bool {
        CompanionShellPolicy.showsNavigation(shellEnabled: true, inCall: model.call.isActive, hadCrisis: CrisisMarker.latestCallHadCrisis)
    }
    private var activeSurface: CompanionSurface {
        CompanionShellPolicy.effectiveSurface(selected: selected, shellEnabled: true, inCall: model.call.isActive, hadCrisis: CrisisMarker.latestCallHadCrisis)
    }

    var body: some View {
        Group {
            switch activeSurface {
            case .yourWorld:
                YourWorldSurface(store: model.companionWorld, lock: model.memoryLock) { selected = .theRoom; model.talk() }
            case .theRoom: HomeView()
            case .ourStory: OurStorySurface(store: model.companionStory, lock: model.memoryLock)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .safeAreaInset(edge: .top, spacing: 0) {
            if showsNavigation {
                switcher.padding(.vertical, FerniSpace.breath).frame(maxWidth: .infinity).background(FerniColor.background)
            }
        }
        .task { await model.refreshCompanionIfUnlocked() }
        .onChange(of: model.call.isActive) { _, active in if active || CrisisMarker.latestCallHadCrisis { selected = .theRoom } }
        .onChange(of: model.call.phase) { _, _ in if !showsNavigation { selected = .theRoom } }
        .onChange(of: model.memoryLock.isLocked) { _, locked in
            if locked { model.companionWorld.reset(); model.companionStory.reset() }
            else { Task { await model.refreshCompanionIfUnlocked() } }
        }
        .onChange(of: model.account.user?.uid) { old, uid in
            if uid == nil { model.companionWorld.reset(); model.companionStory.reset() }
            else if old != uid { model.companionWorld.reset(); model.companionStory.reset(); Task { await model.refreshCompanionIfUnlocked() } }
        }
    }

    private var switcher: some View {
        GlassEffectContainer(spacing: 4) {
            HStack(spacing: 4) {
                ForEach(CompanionSurface.allCases) { surface in
                    let isSelected = activeSurface == surface
                    Button {
                        selected = surface
                        if surface != .theRoom { Task { await model.refreshCompanionIfUnlocked() } }
                    } label: {
                        Label(surface.title, systemImage: surface.symbol)
                            .labelStyle(.titleAndIcon).font(FerniType.caption)
                            .foregroundStyle(isSelected ? FerniColor.onAccent : FerniColor.textPrimary)
                            .padding(.horizontal, 12).frame(minHeight: 44).contentShape(.capsule)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(isSelected ? .regular.tint(FerniColor.accent).interactive() : .regular.interactive(), in: .capsule)
                    .glassEffectID(surface.rawValue, in: glass)
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                    .accessibilityHint(surface.subtitle)
                }
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: activeSurface)
    }
}

/// **Your World** — Your Day, Promises & Emotional Sky Check.
struct YourWorldSurface: View {
    let store: CompanionWorldStore
    let lock: MemoryLock
    let onTalk: () -> Void
    @Environment(\.scenePhase) private var scenePhase
    @State private var selectedEnergy = "medium"

    var body: some View {
        NavigationStack {
            Group {
                if lock.isLocked {
                    LockedSurfaceView(title: CompanionSurface.yourWorld.title, lock: lock)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: FerniSpace.rest) {
                            SurfaceHeader(surface: .yourWorld)
                            skyCheckCard
                            promisesCard
                        }
                        .padding(.top, FerniSpace.rest).padding(.horizontal, FerniSpace.rest).padding(.bottom, FerniSpace.meditation)
                    }
                    .refreshable { await store.refresh() }
                }
            }
            .background(FerniColor.background)
            .memoryLockPrivacyShield(lock: lock, scenePhase: scenePhase)
        }
    }

    private var skyCheckCard: some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            Text("How is your sky today?").font(FerniType.headline).foregroundStyle(FerniColor.textPrimary).accessibilityAddTraits(.isHeader)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: FerniSpace.breath) {
                    ForEach(CompanionWorldStore.SkyWeather.allCases) { weather in
                        Button {
                            Task { _ = await store.recordSkyCheck(primary: weather, energy: selectedEnergy) }
                        } label: {
                            Label(weather.label, systemImage: weather.symbol).font(FerniType.caption)
                                .foregroundStyle(FerniColor.textPrimary).padding(.horizontal, 12).frame(minHeight: 44)
                                .background(FerniColor.background, in: .capsule)
                                .overlay(Capsule().strokeBorder(FerniColor.border, lineWidth: 1))
                        }
                        .buttonStyle(.plain).disabled(store.isSavingSkyCheck)
                    }
                }
            }
            Picker("Energy", selection: $selectedEnergy) {
                Text("Low").tag("low"); Text("Steady").tag("medium"); Text("High").tag("high")
            }.pickerStyle(.segmented)
            if let error = store.skyCheckError {
                Text(error).font(FerniType.caption).foregroundStyle(FerniColor.textSecondary)
            } else if let latest = store.skyHistory.first {
                Text("Latest check-in: \(latest.primary.replacingOccurrences(of: "-", with: " ")) · \(latest.energy) energy")
                    .font(FerniType.caption).foregroundStyle(FerniColor.textSecondary)
            }
        }
        .companionCard()
    }

    private var promisesCard: some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            Text("Ferni's following through").font(FerniType.headline).foregroundStyle(FerniColor.textPrimary).accessibilityAddTraits(.isHeader)
            if store.promisesState == .failed && store.openPromises.isEmpty {
                Text("Couldn't reach your promises right now.").font(FerniType.body).foregroundStyle(FerniColor.textSecondary)
                Button("Try again") { Task { await store.refresh() } }.font(FerniType.button).tint(FerniColor.accent).frame(minHeight: 44)
            } else if !store.openPromises.isEmpty {
                ForEach(store.openPromises) { item in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.text).font(FerniType.body).foregroundStyle(FerniColor.textPrimary)
                        if item.waitingOnYou { Text("Waiting on your go-ahead").font(FerniType.caption).foregroundStyle(FerniColor.accent) }
                    }.padding(.vertical, 4)
                }
            } else if store.promisesState == .loading {
                ProgressView()
            } else {
                Text("Nothing open right now. Tell Ferni whenever you'd like help keeping track of something.")
                    .font(FerniType.body).foregroundStyle(FerniColor.textSecondary)
                Button("Talk with Ferni", action: onTalk).font(FerniType.button).tint(FerniColor.accent).frame(minHeight: 44)
            }
        }
        .companionCard()
    }
}

/// **Our Story** — Relationship Chapter, Conversation History & Growth Moments.
struct OurStorySurface: View {
    let store: CompanionStoryStore
    let lock: MemoryLock
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        NavigationStack {
            Group {
                if lock.isLocked {
                    LockedSurfaceView(title: CompanionSurface.ourStory.title, lock: lock)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: FerniSpace.rest) {
                            SurfaceHeader(surface: .ourStory)
                            if let chapter = store.chapter { chapterCard(chapter) }
                            chronicleCard
                            if !store.growthEntries.isEmpty { growthCard(store.growthEntries) }
                        }
                        .padding(.top, FerniSpace.rest).padding(.horizontal, FerniSpace.rest).padding(.bottom, FerniSpace.meditation)
                    }
                    .refreshable { await store.refresh() }
                }
            }
            .background(FerniColor.background)
            .memoryLockPrivacyShield(lock: lock, scenePhase: scenePhase)
        }
    }

    private func chapterCard(_ chapter: CompanionStoryStore.RelationshipChapter) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text(chapter.stageLabel).font(FerniType.headline).foregroundStyle(FerniColor.textPrimary).accessibilityAddTraits(.isHeader)
            ProgressView(value: Double(chapter.progress), total: 100).tint(FerniColor.accent)
            Text("\(chapter.totalConversations) conversations · \(chapter.currentStreak)-day rhythm").font(FerniType.caption).foregroundStyle(FerniColor.textSecondary)
        }
        .companionCard()
    }

    private var chronicleCard: some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            Text("Recent conversations").font(FerniType.headline).foregroundStyle(FerniColor.textPrimary).accessibilityAddTraits(.isHeader)
            if store.conversationsState == .failed && store.conversations.isEmpty {
                Text("Couldn't reach your conversation history right now.").font(FerniType.body).foregroundStyle(FerniColor.textSecondary)
                Button("Try again") { Task { await store.refresh() } }.font(FerniType.button).tint(FerniColor.accent).frame(minHeight: 44)
            } else if !store.conversations.isEmpty {
                ForEach(store.conversations) { item in
                    HStack(alignment: .top, spacing: FerniSpace.pause) {
                        AvatarPortrait(persona: WindowPersona(personaId: item.personaId)).frame(width: 36, height: 36)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(item.personaName) · \(max(1, item.durationMinutes)) min").font(FerniType.caption).foregroundStyle(FerniColor.textSecondary)
                            if let summary = item.summary { Text(summary).font(FerniType.body).foregroundStyle(FerniColor.textPrimary) }
                        }
                    }.padding(.vertical, 4)
                }
            } else if store.conversationsState == .loading {
                ProgressView()
            } else {
                Text("Your conversations will gather here after you talk.").font(FerniType.body).foregroundStyle(FerniColor.textSecondary)
            }
        }
        .companionCard()
    }

    private func growthCard(_ entries: [CompanionStoryStore.GrowthEntry]) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            Text("Moments of growth").font(FerniType.headline).foregroundStyle(FerniColor.textPrimary).accessibilityAddTraits(.isHeader)
            ForEach(entries.prefix(5)) { entry in
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.title).font(FerniType.body).foregroundStyle(FerniColor.textPrimary)
                    Text(entry.content).font(FerniType.caption).foregroundStyle(FerniColor.textSecondary)
                }.padding(.vertical, 2)
            }
        }
        .companionCard()
    }
}

private struct SurfaceHeader: View {
    let surface: CompanionSurface
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(surface.title).font(FerniType.greeting).foregroundStyle(FerniColor.textPrimary).accessibilityAddTraits(.isHeader)
            Text(surface.subtitle).font(FerniType.body).foregroundStyle(FerniColor.textSecondary)
        }
    }
}

private struct LockedSurfaceView: View {
    let title: String
    let lock: MemoryLock
    var body: some View {
        VStack(spacing: FerniSpace.rest) {
            Image(systemName: "lock.fill").font(.title).foregroundStyle(FerniColor.textSecondary).accessibilityHidden(true)
            Text("\(title) is locked").font(FerniType.headline).foregroundStyle(FerniColor.textPrimary)
            Button("Unlock with \(lock.method ?? "passcode")") { Task { _ = await lock.unlock() } }
                .font(FerniType.button).tint(FerniColor.accent).frame(minHeight: 44)
        }
        .padding(FerniSpace.meditation).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private extension View {
    func companionCard() -> some View {
        self.padding(FerniSpace.rest)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
            .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).strokeBorder(FerniColor.border, lineWidth: 1))
    }

    /// Hides personal companion data from the iOS app switcher snapshot when Memory Lock is enabled.
    func memoryLockPrivacyShield(lock: MemoryLock, scenePhase: ScenePhase) -> some View {
        overlay { if lock.isEnabled && scenePhase != .active { Rectangle().fill(.regularMaterial).ignoresSafeArea() } }
    }
}
