import Foundation

/// Mirror of `IOS_HOME_CARDS` (off by default). Reads the `FerniHomeCards`
/// Info.plist key (same pattern as `LocalDuckFlag` and `EmotionalHapticsFlag`).
///
/// Off: Home makes no `/api/on-it` or `/api/keepsakes` requests and renders
/// identically to 1.0.
public enum HomeCardsFlag: Sendable {
    public static let infoKey = "FerniHomeCards"

    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}
