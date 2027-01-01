import XCTest

/// Critic M8: only audio keeps a call going in the background. No PushKit,
/// so no VoIP mode (guideline 2.5.4); a locked call runs on audio (verified
/// on device: docs/ios/device-test-checklist.md step 5).
final class BackgroundModeTests: XCTestCase {
    func testOnlyAudioRunsInTheBackground() {
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String], ["audio"])
    }

    /// #5377 / #5383: App Review hygiene — declare only permissions wired in the binary.
    /// `NSMotionUsageDescription` is wired for opt-in AirPods spatial audio behind `IOS_SPATIAL_POSE` (off by default).
    /// `NSCameraUsageDescription` is there because LiveKit refers to the camera (ITMS-90683); the app never opens it.
    /// `NSFocusStatusUsageDescription` is wired for opt-in coaching rings behind `IOS_VOIP_CALLKIT_RING` (off by default).
    /// HealthKit, EventKit, Contacts, and Location return only when their Wave 3 lanes (#5381) ship.
    func testOnlyActivePrivacyUsageDescriptionsAreDeclared() {
        let keys = (Bundle.main.infoDictionary ?? [:]).keys.filter {
            $0.hasPrefix("NS") && $0.hasSuffix("UsageDescription")
        }
        XCTAssertEqual(
            Set(keys),
            [
                "NSMicrophoneUsageDescription",
                "NSFaceIDUsageDescription",
                "NSMotionUsageDescription",
                "NSCameraUsageDescription",
                "NSFocusStatusUsageDescription",
            ]
        )
    }
}
