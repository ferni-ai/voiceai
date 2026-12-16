import FerniDesign
import FerniKit
import SwiftUI

/// Liquid Glass 3-surface companion shell for iPhone (`IOS_COMPANION_SHELL`, default off):
/// **Your World** (Your Day & Promises) · **The Room** (Talk with Ferni) · **Our Story** (Chronicle & Growth).
///
/// Active calls and crisis moments automatically hide navigation and collapse back to The Room.
struct CompanionShellView: View {
    @Environment(AppModel.self) private var model
    @State private var selected: CompanionSurface = .theRoom
    @State private var world: CompanionWorldStore?
    @State private var story: CompanionStoryStore?
    @Namespace private var glass

    private var showsNavigation: Bool {
        CompanionShellPolicy.showsNavigation(
            shellEnabled: true,
            inCall: model.call.isActive,
            hadCrisis: CrisisMarker.latestCallHadCrisis
        )
    }

    private var activeSurface: CompanionSurface {
        CompanionShellPolicy.effectiveSurface(
            selected: selected,
            shellEnabled: true,
            inCall: model.call.isActive,
            hadCrisis: CrisisMarker.latestCallHadCrisis
        )
    }

    var body: some View {
        ZStack(alignment: .top) {
            Group {
                switch activeSurface {
                case .yourWorld:
                    YourWorldSurface(store: world, lock: model.memoryLock, onTalk: { selected = .theRoom; model.talk() })
                case .theRoom:
                    HomeView()
                case .ourStory:
                    OurStorySurface(store: story, lock: model.memoryLock)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if showsNavigation {
                switcher
                    .padding(.top, FerniSpace.breath)
            }
        }
        .task {
            ensureStores()
            await refreshStoresIfUnlocked()
        }
        .onChange(of: model.call.isActive) { _, active in
            if active { selected = .theRoom }
        }
        .onChange(of: model.memoryLock.isLocked) { _, locked in
            if locked {
                resetStores()
            } else {
                Task { await refreshStoresIfUnlocked() }
            }
        }
        .onChange(of: model.account.user?.uid) { old, uid in
            guard old != nil, old != uid else { return }
            resetStores()
            Task { await refreshStoresIfUnlocked() }
        }
    }

    private var switcher: some View {
        GlassEffectContainer(spacing: 4) {
            HStack(spacing: 4) {
                ForEach(CompanionSurface.allCases) { surface in
                    let isSelected = activeSurface == surface
                    Button {
                        selected = surface
                        if surface != .theRoom { Task { await refreshStoresIfUnlocked() } }
                    } label: {
                        Label(surface.title, systemImage: surface.symbol)
                            .labelStyle(.titleAndIcon)
                            .font(FerniType.caption)
                            .foregroundStyle(isSelected ? FerniColor.onAccent : FerniColor.textPrimary)
                            .padding(.horizontal, 12)
                            .frame(minHeight: 44)
                            .contentShape(.capsule)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(
                        isSelected
                            ? .regular.tint(FerniColor.accent).interactive()
                            : .regular.interactive(),
                        in: .capsule
                    )
                    .glassEffectID(surface.rawValue, in: glass)
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                    .accessibilityHint(surface.subtitle)
                }
            }
        }
        .animation(.easeOut(duration: 0.2), value: activeSurface)
    }

    private func ensureStores() {
        if world == nil { world = CompanionWorldStore(api: model.api) }
        if story == nil { story = CompanionStoryStore(api: model.api) }
    }

    private func resetStores() {
        world?.reset()
        story?.reset()
    }

    private func refreshStoresIfUnlocked() async {
        guard !model.memoryLock.isLocked else {
            resetStores()
            return
        }
        ensureStores()
        guard let world, let story else { return }
        async let w: Void = world.refresh()
        async let s: Void = story.refresh()
        _ = await (w, s)
    }
}

/// **Your World** — Your Day, Promises & Emotional Sky Check.
struct YourWorldSurface: View {
    let store: CompanionWorldStore?
    let lock: MemoryLock
    let onTalk: () -> Void
    @State private var selectedEnergy = "medium"

    var body: some View {
        NavigationStack {
            Group {
                if lock.isLocked {
                    LockedSurfaceView(title: "Your World", lock: lock)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: FerniSpace.rest) {
                            header
                            skyCheckCard
                            promisesCard
                        }
                        .padding(.top, 64)
                        .padding(.horizontal, FerniSpace.rest)
                        .padding(.bottom, FerniSpace.meditation)
                    }
                    .refreshable { await store?.refresh() }
                }
            }
            .background(FerniColor.background)
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Your World")
                .font(FerniType.greeting)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)
            Text("Your Day & Promises")
                .font(FerniType.body)
                .foregroundStyle(FerniColor.textSecondary)
        }
    }

    private var skyCheckCard: some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            Text("How is your sky today?")
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: FerniSpace.breath) {
                    ForEach(CompanionWorldStore.SkyWeather.allCases) { weather in
                        Button {
                            Task { _ = await store?.recordSkyCheck(primary: weather, energy: selectedEnergy) }
                        } label: {
                            Label(weather.label, systemImage: weather.symbol)
                                .font(FerniType.caption)
                                .foregroundStyle(FerniColor.textPrimary)
                                .padding(.horizontal, 12)
                                .frame(minHeight: 44)
                                .background(FerniColor.background, in: .capsule)
                                .overlay(Capsule().strokeBorder(FerniColor.border, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                        .disabled(store?.isSavingSkyCheck == true)
                    }
                }
            }

            Picker("Energy", selection: $selectedEnergy) {
                Text("Low").tag("low")
                Text("Steady").tag("medium")
                Text("High").tag("high")
            }
            .pickerStyle(.segmented)

            if let latest = store?.skyHistory.first {
                Text("Latest check-in: \(latest.primary.replacingOccurrences(of: "-", with: " ")) · \(latest.energy) energy")
                    .font(FerniType.caption)
                    .foregroundStyle(FerniColor.textSecondary)
            }
        }
        .padding(FerniSpace.rest)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).strokeBorder(FerniColor.border, lineWidth: 1))
    }

    private var promisesCard: some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            Text("Ferni's following through")
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)

            if let open = store?.openPromises, !open.isEmpty {
                ForEach(open) { item in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.text)
                            .font(FerniType.body)
                            .foregroundStyle(FerniColor.textPrimary)
                        if item.waitingOnYou {
                            Text("Waiting on your go-ahead")
                                .font(FerniType.caption)
                                .foregroundStyle(FerniColor.accent)
                        }
                    }
                    .padding(.vertical, 4)
                }
            } else {
                Text("Nothing open right now. Tell Ferni whenever you'd like help keeping track of something.")
                    .font(FerniType.body)
                    .foregroundStyle(FerniColor.textSecondary)
                Button("Talk with Ferni", action: onTalk)
                    .font(FerniType.button)
                    .tint(FerniColor.accent)
                    .frame(minHeight: 44)
            }
        }
        .padding(FerniSpace.rest)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).strokeBorder(FerniColor.border, lineWidth: 1))
    }
}

/// **Our Story** — Relationship Chapter, The Chronicle & Growth Moments.
struct OurStorySurface: View {
    let store: CompanionStoryStore?
    let lock: MemoryLock

    var body: some View {
        NavigationStack {
            Group {
                if lock.isLocked {
                    LockedSurfaceView(title: "Our Story", lock: lock)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: FerniSpace.rest) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Our Story")
                                    .font(FerniType.greeting)
                                    .foregroundStyle(FerniColor.textPrimary)
                                    .accessibilityAddTraits(.isHeader)
                                Text("Chronicle & Growth")
                                    .font(FerniType.body)
                                    .foregroundStyle(FerniColor.textSecondary)
                            }

                            if let chapter = store?.chapter {
                                chapterCard(chapter)
                            }
                            chronicleCard
                            if let growth = store?.growthEntries, !growth.isEmpty {
                                growthCard(growth)
                            }
                        }
                        .padding(.top, 64)
                        .padding(.horizontal, FerniSpace.rest)
                        .padding(.bottom, FerniSpace.meditation)
                    }
                    .refreshable { await store?.refresh() }
                }
            }
            .background(FerniColor.background)
        }
    }

    private func chapterCard(_ chapter: CompanionStoryStore.RelationshipChapter) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text(chapter.stageLabel)
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)
            ProgressView(value: Double(chapter.progress), total: 100)
                .tint(FerniColor.accent)
            Text("\(chapter.totalConversations) conversations · \(chapter.currentStreak)-day rhythm")
                .font(FerniType.caption)
                .foregroundStyle(FerniColor.textSecondary)
        }
        .padding(FerniSpace.rest)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).strokeBorder(FerniColor.border, lineWidth: 1))
    }

    private var chronicleCard: some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            Text("The Chronicle")
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)

            if let items = store?.conversations, !items.isEmpty {
                ForEach(items) { item in
                    HStack(alignment: .top, spacing: FerniSpace.pause) {
                        AvatarPortrait(persona: WindowPersona(personaId: item.personaId))
                            .frame(width: 36, height: 36)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(item.personaName) · \(max(1, item.durationMinutes)) min")
                                .font(FerniType.caption)
                                .foregroundStyle(FerniColor.textSecondary)
                            if let summary = item.summary {
                                Text(summary)
                                    .font(FerniType.body)
                                    .foregroundStyle(FerniColor.textPrimary)
                            }
                        }
                    }
                    .padding(.vertical, 4)
                }
            } else {
                Text("Your conversations will gather here after you talk.")
                    .font(FerniType.body)
                    .foregroundStyle(FerniColor.textSecondary)
            }
        }
        .padding(FerniSpace.rest)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).strokeBorder(FerniColor.border, lineWidth: 1))
    }

    private func growthCard(_ entries: [CompanionStoryStore.GrowthEntry]) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            Text("Moments of growth")
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
                .accessibilityAddTraits(.isHeader)
            ForEach(entries.prefix(5)) { entry in
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.title)
                        .font(FerniType.body)
                        .foregroundStyle(FerniColor.textPrimary)
                    Text(entry.content)
                        .font(FerniType.caption)
                        .foregroundStyle(FerniColor.textSecondary)
                }
                .padding(.vertical, 2)
            }
        }
        .padding(FerniSpace.rest)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).strokeBorder(FerniColor.border, lineWidth: 1))
    }
}

private struct LockedSurfaceView: View {
    let title: String
    let lock: MemoryLock

    var body: some View {
        VStack(spacing: FerniSpace.rest) {
            Image(systemName: "lock.fill")
                .font(.title)
                .foregroundStyle(FerniColor.textSecondary)
                .accessibilityHidden(true)
            Text("\(title) is locked")
                .font(FerniType.headline)
                .foregroundStyle(FerniColor.textPrimary)
            Button("Unlock with \(lock.method ?? "passcode")") {
                Task { _ = await lock.unlock() }
            }
            .font(FerniType.button)
            .tint(FerniColor.accent)
            .frame(minHeight: 44)
        }
        .padding(FerniSpace.meditation)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
