import Foundation

/// Runtime gate for Wave 12 PR 12.1 iOS sensor pack and LiveKit vision track.
/// Both default to off (byte-identical flag-off behavior) unless explicitly enabled
/// via build configuration (`IOS_SENSOR_PACK` / `LIVEKIT_VISION_TRACK`).
public enum SensorPackGate: Sendable {
    public static func isSensorPackEnabled(bundle: Bundle = .main) -> Bool {
        parseBoolFlag(bundle.object(forInfoDictionaryKey: "FerniSensorPack"))
    }

    public static func isLiveKitVisionEnabled(bundle: Bundle = .main) -> Bool {
        parseBoolFlag(bundle.object(forInfoDictionaryKey: "FerniLiveKitVision"))
    }

    private static func parseBoolFlag(_ raw: Any?) -> Bool {
        if let boolVal = raw as? Bool { return boolVal }
        guard let strVal = raw as? String else { return false }
        switch strVal.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "1", "true", "yes", "on":
            return true
        default:
            return false
        }
    }
}
