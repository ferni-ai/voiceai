#if FERNI_SENSOR_PACK
import AppIntents
import Foundation

/// Action Button 1-tap voice memo intent for quick capture into Ferni.
/// Gated by `IOS_SENSOR_PACK` so flag-off builds preserve baseline shortcuts behavior.
public struct ActionButtonVoiceMemoIntent: AppIntent {
    public static let title: LocalizedStringResource = "Record Ferni Voice Memo"
    public static let description = IntentDescription("Start a quick voice memo with Ferni from the Action Button.")
    public static let openAppWhenRun: Bool = true

    public init() {}

    @MainActor
    public func perform() async throws -> some IntentResult & ProvidesDialog {
        guard SensorPackGate.isSensorPackEnabled() else {
            return .result(dialog: "Voice memo capture isn't turned on yet.")
        }
        NotificationCenter.default.post(name: .ferniActionButtonMemoRequested, object: nil)
        return .result(dialog: "Listening for your note.")
    }
}

public extension Notification.Name {
    static let ferniActionButtonMemoRequested = Notification.Name("com.sethdford.ferni.actionButtonMemoRequested")
}
#endif
