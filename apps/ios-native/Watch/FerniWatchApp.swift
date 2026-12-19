import FerniLink
import SwiftUI
import WatchConnectivity
#if canImport(WatchKit)
import WatchKit
#endif

/// Ferni on the wrist: a remote for the call on your iPhone.
@main
struct FerniWatchApp: App {
    @State private var link = PhoneLink.shared

    init() {
        PhoneLink.shared.start()
        TalkOnPhoneIntent.handler = { PhoneLink.shared.send(.talk) }
    }

    var body: some Scene {
        WindowGroup { RemoteView(link: link) }
    }
}

/// The connection to the phone: commands out, the call's state in.
@MainActor
@Observable
final class PhoneLink: NSObject {
    static let shared = PhoneLink()

    private(set) var state = RemoteState()
    private(set) var reachable = false
    private(set) var problem: String?

    func start() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func send(_ command: RemoteCommand) {
        let session = WCSession.default
        guard session.activationState == .activated, session.isReachable else {
            problem = String(localized: "Open Ferni on your iPhone")
            return
        }
        problem = nil
        session.sendMessage(command.message, replyHandler: nil) { _ in
            Task { @MainActor in PhoneLink.shared.problem = String(localized: "Couldn't reach your iPhone") }
        }
    }

    fileprivate func update(state: RemoteState) { self.state = state }
    fileprivate func update(reachable: Bool) { self.reachable = reachable }
}

extension PhoneLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: (any Error)?) {
        let remote = RemoteState(context: session.receivedApplicationContext), reachable = session.isReachable
        Task { @MainActor in
            PhoneLink.shared.update(state: remote)
            PhoneLink.shared.update(reachable: reachable)
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
        let remote = RemoteState(context: context)
        Task { @MainActor in PhoneLink.shared.update(state: remote) }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        let reachable = session.isReachable
        Task { @MainActor in PhoneLink.shared.update(reachable: reachable) }
    }
}

/// Who's on and what's happening; Talk, or Mute and End. Double tap is the
/// main action: Mute in a call, Talk otherwise.
struct RemoteView: View {
    let link: PhoneLink
    let livingCraftEnabled: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(link: PhoneLink, livingCraftEnabled: Bool = Self.isLivingCraftEnabled()) {
        self.link = link
        self.livingCraftEnabled = livingCraftEnabled
    }

    static func isLivingCraftEnabled(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?["FerniLivingCraft"] as? String) == "YES" || (info?["FerniLivingCraft"] as? Bool) == true
    }

    var body: some View {
        let state = link.state
        VStack(spacing: livingCraftEnabled ? 6 : 8) {
            if livingCraftEnabled {
                WatchFerniOrb(phase: state.phase, muted: state.muted, reduceMotion: reduceMotion)
                    .frame(width: 44, height: 44)
                    .accessibilityHidden(true)
            }
            Text(state.name)
                .font(livingCraftEnabled ? .headline.bold() : .title3.bold())
            Text(Self.line(state))
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            if state.inCall {
                HStack {
                    Button {
                        if livingCraftEnabled { playHaptic(.click) }
                        link.send(.mute)
                    } label: {
                        Image(systemName: state.muted ? "mic.slash.fill" : "mic.fill")
                    }
                    .accessibilityLabel(state.muted ? "Unmute" : "Mute")
                    .handGestureShortcut(.primaryAction)
                    .disabled(state.phase != .live)
                    Button(role: .destructive) {
                        if livingCraftEnabled { playHaptic(.stop) }
                        link.send(.end)
                    } label: {
                        Image(systemName: "phone.down.fill")
                    }
                    .accessibilityLabel("End call")
                    .tint(.red)
                }
            } else {
                Button {
                    if livingCraftEnabled { playHaptic(.start) }
                    link.send(.talk)
                } label: {
                    Label("Talk", systemImage: "waveform")
                }
                .buttonStyle(.borderedProminent)
                .tint(Color(red: 0.29, green: 0.40, blue: 0.25))
                .handGestureShortcut(.primaryAction)
            }
            if let problem = link.problem {
                Text(problem).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    private func playHaptic(_ kind: WatchHapticKind) {
        #if canImport(WatchKit)
        switch kind {
        case .start: WKInterfaceDevice.current().play(.start)
        case .click: WKInterfaceDevice.current().play(.click)
        case .stop: WKInterfaceDevice.current().play(.stop)
        }
        #endif
    }

    private enum WatchHapticKind { case start, click, stop }

    static func line(_ state: RemoteState) -> String {
        switch state.phase {
        case .idle: String(localized: "On your iPhone, whenever you're ready.")
        case .connecting: String(localized: "Calling \(state.name)…")
        case .live: state.muted ? String(localized: "You're muted") : String(localized: "In a call")
        case .onHold: String(localized: "On hold")
        case .ended: String(localized: "Talk soon.")
        }
    }
}

/// Miniature living Ferni face on the wrist: sage glow orb, D1 warm-ivory eyelid domes
/// over OLED dark ink, gentle breathing scale, and subtle active-call pulse.
private struct WatchFerniOrb: View {
    let phase: RemoteState.Phase
    let muted: Bool
    let reduceMotion: Bool
    @Environment(\.isLuminanceReduced) private var luminanceReduced

    private let sage = Color(red: 0.557, green: 0.682, blue: 0.478)
    private let ivoryLid = Color(red: 0.902, green: 0.875, blue: 0.831)
    private let pupil = Color(red: 0.14, green: 0.12, blue: 0.10)

    var body: some View {
        let still = reduceMotion || luminanceReduced
        TimelineView(.animation(minimumInterval: still ? 1.0 : 1.0 / 20.0, paused: still)) { timeline in
            let t = still ? 0 : timeline.date.timeIntervalSinceReferenceDate
            let breath = still ? 1.0 : 1.0 + 0.035 * sin(t * (phase == .live ? 3.2 : 1.5))
            let blinkCycle = t.truncatingRemainder(dividingBy: 4.4)
            let lidDrop: CGFloat = (!still && blinkCycle > 4.22) ? 0.72 : (phase == .onHold ? 0.45 : 0.16)
            ZStack {
                if phase == .live && !muted {
                    Circle()
                        .stroke(sage.opacity(0.35), lineWidth: 2)
                        .scaleEffect(breath * 1.12)
                }
                Circle()
                    .fill(
                        RadialGradient(
                            colors: [sage, Color(red: 0.24, green: 0.35, blue: 0.27)],
                            center: UnitPoint(x: 0.38, y: 0.32),
                            startRadius: 2,
                            endRadius: 24
                        )
                    )
                    .scaleEffect(breath)
                HStack(spacing: 8) {
                    watchEye(lidDrop: lidDrop)
                    watchEye(lidDrop: lidDrop)
                }
                .offset(y: -1)
            }
        }
    }

    private func watchEye(lidDrop: CGFloat) -> some View {
        ZStack(alignment: .top) {
            Capsule()
                .fill(pupil)
                .frame(width: 6, height: 9)
            Rectangle()
                .fill(ivoryLid)
                .frame(width: 7, height: 9 * lidDrop)
        }
        .clipShape(Capsule())
    }
}
