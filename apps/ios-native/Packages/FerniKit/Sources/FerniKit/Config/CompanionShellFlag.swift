import Foundation

public enum CompanionLoadState: Equatable, Sendable { case idle, loading, loaded, unavailable, failed }

/// Mirror of `IOS_COMPANION_SHELL` (off by default). Reads `FerniCompanionShell`
/// from Info.plist. When off, the app renders the 1.0 single-room layout unchanged.
public enum CompanionShellFlag: Sendable {
    public static let infoKey = "FerniCompanionShell"

    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// The three spatial surfaces of the native Ferni companion (#5380).
/// Warm names paired with plain subtitles (standing decision D8); zero "AI" (D2).
public enum CompanionSurface: String, CaseIterable, Hashable, Identifiable, Sendable {
    case yourWorld
    case theRoom
    case ourStory

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .yourWorld: "Your World"
        case .theRoom: "The Room"
        case .ourStory: "Our Story"
        }
    }

    public var subtitle: String {
        switch self {
        case .yourWorld: "Your Day & Promises"
        case .theRoom: "Talk with Ferni"
        case .ourStory: "Memories, History & Insights"
        }
    }

    public var symbol: String {
        switch self {
        case .yourWorld: "sun.horizon"
        case .theRoom: "waveform"
        case .ourStory: "book.pages"
        }
    }
}

/// Pure navigation visibility rules for the 3-surface companion shell.
/// Active calls and crisis moments always collapse back to The Room.
public enum CompanionShellPolicy: Sendable {
    public static func showsNavigation(shellEnabled: Bool, inCall: Bool, hadCrisis: Bool) -> Bool {
        shellEnabled && !inCall && !hadCrisis
    }

    public static func effectiveSurface(
        selected: CompanionSurface,
        shellEnabled: Bool,
        inCall: Bool,
        hadCrisis: Bool
    ) -> CompanionSurface {
        showsNavigation(shellEnabled: shellEnabled, inCall: inCall, hadCrisis: hadCrisis)
            ? selected
            : .theRoom
    }
}
