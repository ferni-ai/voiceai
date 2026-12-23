import FerniDesign
import FerniKit
import SwiftUI
import UIKit

/// iPhone: the room. iPad (regular width): a sidebar beside it, with the call
/// as its own full-height detail (UX spec §9). A call that starts brings the
/// room back to the front.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var width
    @State private var section: Section? = .talk
    private let companionShellEnabled = CompanionShellFlag.isOn()

    enum Section: Hashable, CaseIterable {
        case talk, yourWorld, ourStory, team, remembers, settings

        static func visible(
            companionShell: Bool,
            inCall: Bool = false,
            hadCrisis: Bool = false
        ) -> [Section] {
            CompanionShellPolicy.showsNavigation(
                shellEnabled: companionShell,
                inCall: inCall,
                hadCrisis: hadCrisis
            )
                ? [.yourWorld, .talk, .ourStory, .team, .remembers, .settings]
                : [.talk, .team, .remembers, .settings]
        }

        var title: String {
            switch self {
            case .talk: String(localized: "Talk")
            case .yourWorld: String(localized: "Your World")
            case .ourStory: String(localized: "Our Story")
            case .team: String(localized: "Team")
            case .remembers: String(localized: "What Ferni remembers")
            case .settings: String(localized: "Settings")
            }
        }

        var symbol: String {
            switch self {
            case .talk: "waveform"
            case .yourWorld: "sun.horizon"
            case .ourStory: "book.pages"
            case .team: "person.2" // person.3 is wider than the sidebar's icon column
            case .remembers: "heart.text.square"
            case .settings: "gearshape"
            }
        }
    }

    var body: some View {
        @Bindable var model = model
        layout
            // The quick action's Help, over any sheet; `initial` for the one that launched the app.
            .onChange(of: model.isShowingHelp, initial: true) { _, showing in
                if showing { HelpSheet.present { model.isShowingHelp = false } }
            }
            .onChange(of: CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis, initial: true) { _, crisis in
                if crisis { PlayDelightCleanup.clearWidget() }
            }
            .onChange(of: model.account.user?.uid, initial: true) { old, uid in
                if old != nil, uid == nil { UniversalLinkStore.shared.clear() }
                guard let uid else { return }
                Task {
                    if await UniversalLinkStore.shared.redeemPendingReferral(api: model.api, uid: uid) == .redeemed {
                        model.notice = String(localized: "Invite applied")
                        model.noticeDetail = String(localized: "Your friend's invite bonus is ready in your garden.")
                    }
                }
            }
            .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                guard let url = activity.webpageURL,
                      UniversalLinkStore.shared.handle(url) != nil else { return }
                Task {
                    if await UniversalLinkStore.shared.redeemPendingReferral(
                        api: model.api, uid: model.account.user?.uid
                    ) == .redeemed {
                        model.notice = String(localized: "Invite applied")
                        model.noticeDetail = String(localized: "Your friend's invite bonus is ready in your garden.")
                    }
                }
            }
            .alert(model.notice ?? "", isPresented: Binding(
                get: { model.notice != nil }, set: { if !$0 { model.notice = nil; model.noticeDetail = nil } }
            )) {
                Button("OK", role: .cancel) {}
            } message: {
                if let detail = model.noticeDetail { Text(detail) }
            }
            // Only a build the server names as too old; nothing can dismiss it.
            .fullScreenCover(isPresented: .constant(model.minimumBuild.updateRequired)) {
                UpdateRequiredView(message: model.minimumBuild.message)
            }
            .sheet(item: $model.pendingActionPresentation) { presentation in
                PendingActionSheet(store: model.pendingAction, actionID: presentation.id)
            }
            .sheet(item: $model.breathingPattern) { pattern in
                BreathingSanctuaryView(
                    pattern: pattern,
                    isCrisisActive: { CrisisMarker.latestCallHadCrisis },
                    playGroundingBreath: { model.feedback.playGroundingBreath(explicitOptIn: $0) }
                )
            }
    }

    private var showsCompanionSurfaces: Bool {
        CompanionShellPolicy.showsNavigation(
            shellEnabled: companionShellEnabled,
            inCall: model.call.isActive,
            hadCrisis: CrisisMarker.latestCallHadCrisis
        )
    }

    @ViewBuilder private var layout: some View {
        if width == .regular {
            let visibleSections = Section.visible(
                companionShell: companionShellEnabled,
                inCall: model.call.isActive,
                hadCrisis: CrisisMarker.latestCallHadCrisis
            )
            let effectiveSection: Section = {
                let current = section ?? .talk
                if !showsCompanionSurfaces && (current == .yourWorld || current == .ourStory) {
                    return .talk
                }
                return current
            }()
            NavigationSplitView {
                List(visibleSections, id: \.self, selection: $section) { item in
                    Label {
                        // The selected row's words in the accent green measured 4.54:1
                        // on the grey selection; the primary text colour is clear of it.
                        Text(item.title)
                            .foregroundStyle(section == item ? FerniColor.textPrimary : Color.primary)
                    } icon: {
                        Image(systemName: item.symbol)
                    }
                }
                .navigationTitle("Ferni")
            } detail: {
                Group {
                    switch effectiveSection {
                    case .talk: HomeView(showsAccountButton: false)
                    case .yourWorld:
                        YourWorldSurface(store: model.companionWorld, lock: model.memoryLock) {
                            section = .talk
                            model.talk()
                        }
                        .task { await model.refreshCompanionIfUnlocked() }
                    case .ourStory:
                        OurStorySurface(store: model.companionStory, lock: model.memoryLock)
                            .task { await model.refreshCompanionIfUnlocked() }
                    case .team: NavigationStack { TeamScreen(team: model.team) { section = .talk } }
                    case .remembers: NavigationStack { MemoryScreen(memory: model.memory, lock: model.memoryLock) }
                    case .settings: SettingsView(showsDone: false)
                    }
                }
                // The accent stays out of the sidebar: green text on the grey
                // selection fell below 4.5:1.
                .tint(FerniColor.accent)
            }
            .onChange(of: model.call.isActive) { _, active in
                if active || CrisisMarker.latestCallHadCrisis { section = .talk }
            }
            .onChange(of: model.call.phase) { _, _ in
                if !showsCompanionSurfaces && (section == .yourWorld || section == .ourStory) {
                    section = .talk
                }
            }
            .onChange(of: model.memoryLock.isLocked) { _, locked in
                if locked {
                    model.companionWorld.reset()
                    model.companionStory.reset()
                } else {
                    Task { await model.refreshCompanionIfUnlocked() }
                }
            }
            .onChange(of: model.account.user?.uid) { old, uid in
                if uid == nil {
                    model.companionWorld.reset()
                    model.companionStory.reset()
                } else if old != uid {
                    model.companionWorld.reset()
                    model.companionStory.reset()
                    Task { await model.refreshCompanionIfUnlocked() }
                }
            }
        } else if companionShellEnabled {
            CompanionShellView()
        } else {
            HomeView()
        }
    }
}

/// The whole team on iPad: who answers next, who's on your team, and why the
/// rest aren't yet, in their own words.
struct TeamScreen: View {
    let team: TeamStore
    let talk: () -> Void

    var body: some View {
        List(PersonaRegistry.all) { persona in
            let here = team.isOnTeam(persona.id)
            Button {
                if here { team.choose(persona.id); talk() }
            } label: {
                HStack(spacing: FerniSpace.pause) {
                    AvatarPortrait(persona: WindowPersona(personaId: persona.id), present: here)
                        .frame(width: 56, height: 56)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(persona.name) · \(persona.role)").font(FerniType.headline)
                        Text(here ? persona.specialty
                             : team.teasers[persona.id] ?? "\(persona.name) joins as you and Ferni get to know each other.")
                            .font(FerniType.body)
                            .foregroundStyle(FerniColor.textSecondary)
                    }
                    Spacer(minLength: 0)
                    if team.chosen == persona.id {
                        Image(systemName: "checkmark").foregroundStyle(FerniColor.accent).accessibilityHidden(true)
                    }
                }
                .frame(minHeight: 64)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .disabled(!here)
            .accessibilityValue(team.chosen == persona.id ? "Answers next" : here ? "On your team" : "Not on your team yet")
        }
        .navigationTitle("Team")
    }
}

/// This build is too old to keep using: say so plainly, and keep help close.
struct UpdateRequiredView: View {
    let message: String?
    var destination: FerniConfig.UpdateDestination = FerniConfig.updateDestination()

    var body: some View {
        VStack(spacing: FerniSpace.rest) {
            AvatarPortrait(persona: .ferni).frame(width: 96, height: 96)
            Text("Time for an update")
                .font(FerniType.greeting)
                .foregroundStyle(FerniColor.textPrimary)
            Text(message ?? String(localized: "This version of Ferni is out of date. Update Ferni to keep talking."))
                .font(FerniType.bodyLarge)
                .foregroundStyle(FerniColor.textSecondary)
                .multilineTextAlignment(.center)
            Link(destination: destination.url) {
                Label(destination.title, systemImage: "arrow.down.app")
                    .font(FerniType.button)
                    .frame(minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(FerniColor.accent)
            Link(destination: URL(string: "tel:988")!) {
                Label("Need help now? Call 988", systemImage: "phone")
            }
            .tint(FerniColor.accent)
        }
        .padding(FerniSpace.meditation)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(FerniColor.background)
        .interactiveDismissDisabled()
    }
}

/// Help from the Home Screen's "Get help now", over whatever is on screen:
/// the consent screen, Settings, sign-in. A sheet on RootView can't present
/// while another sheet is up, and help never waits for one to close.
@MainActor enum HelpSheet {
    /// Presents as soon as something can (at launch the window may not be up
    /// yet, or a sheet may be mid-animation); `closed` runs once it's gone.
    static func present(closed: @escaping @MainActor () -> Void) {
        Task {
            for _ in 0..<50 {
                if let top = UIApplication.shared.topViewController,
                   top.viewIfLoaded?.window != nil, top.transitionCoordinator == nil {
                    let host = UIHostingController(rootView: HelpSheetView(closed: closed))
                    host.rootView.done = { [weak host] in host?.dismiss(animated: true) }
                    top.present(host, animated: true)
                    return
                }
                try? await Task.sleep(for: .milliseconds(100))
            }
            closed() // so the next press tries again
        }
    }
}

private struct HelpSheetView: View {
    var done: () -> Void = {}
    let closed: @MainActor () -> Void

    var body: some View {
        NavigationStack {
            HelpView().toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done", action: done) }
            }
        }
        // Done or a swipe down.
        .onDisappear(perform: closed)
    }
}
