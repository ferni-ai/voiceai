#if FERNI_SENSOR_PACK
import AppIntents
import FerniKit
import Foundation

/// Action Button 1-tap voice memo intent for quick capture into Ferni.
/// Gated by `IOS_SENSOR_PACK` so flag-off builds preserve baseline shortcuts behavior.
/// When a note is supplied, distills strictly on-device (`OnDeviceMemoDistiller`, zero network).
public struct ActionButtonVoiceMemoIntent: AppIntent {
    public static let title: LocalizedStringResource = "Record Ferni Voice Memo"
    public static let description = IntentDescription("Start a quick voice memo with Ferni from the Action Button.")
    public static let openAppWhenRun: Bool = true

    @Parameter(title: "Note")
    public var note: String?

    public init() {}

    @MainActor
    public func perform() async throws -> some IntentResult & ProvidesDialog {
        guard SensorPackGate.isSensorPackEnabled() else {
            return .result(dialog: "Voice memo capture isn't turned on yet.")
        }
        let isSafetyHeld = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        if isSafetyHeld {
            return .result(dialog: "Voice memo capture is paused right now.")
        }
        if let rawNote = note, !rawNote.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            guard let brief = await OnDeviceMemoDistiller().distill(rawMemo: rawNote, safetyHold: isSafetyHeld) else {
                return .result(dialog: "Ready whenever you want to capture a note.")
            }
            let info: [String: Any] = ["actionKind": brief.actionKind.rawValue, "followUpWindow": brief.followUpWindow.rawValue, "redactedCount": brief.redactedCount, "zeroNetwork": brief.zeroNetwork]
            NotificationCenter.default.post(name: .ferniActionButtonMemoRequested, object: nil, userInfo: info)
            return .result(dialog: "Noted on-device — opening Ferni.")
        }
        NotificationCenter.default.post(name: .ferniActionButtonMemoRequested, object: nil)
        return .result(dialog: "Listening for your note.")
    }
}

public extension Notification.Name {
    static let ferniActionButtonMemoRequested = Notification.Name("com.sethdford.ferni.actionButtonMemoRequested")
}
#endif
