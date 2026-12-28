import Foundation
import XCTest
@testable import FerniKit

/// Unit tests for Wave 3 (#5381): Sensor Pack Privacy Hub consent, purge, per-account isolation, and Vision policy.
@MainActor
final class SensorPackPolicyTests: XCTestCase {
    private var suiteName = ""
    private var defaults: UserDefaults!

    override func setUp() async throws {
        suiteName = "com.sethdford.ferni.tests.sensorpack.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suiteName)!
    }

    override func tearDown() async throws {
        defaults.removePersistentDomain(forName: suiteName)
    }

    func testFlagOffFailsClosedForEveryFeed() {
        let store = SensorPackConsentStore(
            defaults: defaults,
            sensorPackFlag: { false },
            visionFlag: { false }
        )
        store.use(uid: "uid-a")
        XCTAssertFalse(store.isHubAvailable)
        for feed in SensorFeed.allCases {
            store.setOptIn(true, for: feed)
            XCTAssertFalse(store.isActive(feed), "Feed \(feed.rawValue) must fail closed when flags are off")
        }
    }

    func testPerAccountOptInIsolationAndForget() {
        let store = SensorPackConsentStore(
            defaults: defaults,
            sensorPackFlag: { true },
            visionFlag: { true }
        )
        store.use(uid: "uid-a")
        XCTAssertTrue(store.isHubAvailable)
        store.setOptIn(true, for: .health)
        store.setOptIn(true, for: .vision)
        XCTAssertTrue(store.isActive(.health))
        XCTAssertTrue(store.isActive(.vision))

        store.use(uid: "uid-b")
        XCTAssertFalse(store.isActive(.health), "Opt-ins must not leak across accounts")
        XCTAssertFalse(store.isActive(.vision))

        store.use(uid: "uid-a")
        XCTAssertTrue(store.isActive(.health))

        store.forget(uid: "uid-a")
        store.use(uid: "uid-a")
        XCTAssertFalse(store.isActive(.health), "forget(uid:) must clear persisted opt-in")
    }

    func testDisconnectAndPurgeRevokesLocalOptInAndInvokesServerPurge() async {
        final class Recorder: @unchecked Sendable {
            private let lock = NSLock()
            private var purged: [SensorFeed] = []
            func record(_ feed: SensorFeed) { lock.withLock { purged.append(feed) } }
            var items: [SensorFeed] { lock.withLock { purged } }
        }
        let recorder = Recorder()
        let store = SensorPackConsentStore(
            defaults: defaults,
            sensorPackFlag: { true },
            visionFlag: { false },
            purgeHandler: { feed in recorder.record(feed) }
        )
        store.use(uid: "uid-a")
        store.setOptIn(true, for: .health)
        XCTAssertTrue(store.isActive(.health))

        let ok = await store.disconnectAndPurge(.health)
        XCTAssertTrue(ok)
        XCTAssertFalse(store.isActive(.health))
        XCTAssertEqual(recorder.items, [.health])
        XCTAssertEqual(store.statusMessage, "Disconnected and removed synced health summaries.")
    }

    func testVisionSessionPolicyEnforcesFlagOptInHoldAndCrisisSuppression() {
        XCTAssertFalse(VisionSessionPolicy.retainsFramesToDisk)
        XCTAssertEqual(VisionSessionPolicy.clampedHoldSeconds(99), 30)
        XCTAssertEqual(VisionSessionPolicy.clampedHoldSeconds(-5), 0)

        XCTAssertTrue(VisionSessionPolicy.isAllowed(
            visionFlagEnabled: true, userOptedIn: true, isHoldingToShow: true, hadCrisis: false
        ))
        XCTAssertFalse(VisionSessionPolicy.isAllowed(
            visionFlagEnabled: false, userOptedIn: true, isHoldingToShow: true, hadCrisis: false
        ))
        XCTAssertFalse(VisionSessionPolicy.isAllowed(
            visionFlagEnabled: true, userOptedIn: false, isHoldingToShow: true, hadCrisis: false
        ))
        XCTAssertFalse(VisionSessionPolicy.isAllowed(
            visionFlagEnabled: true, userOptedIn: true, isHoldingToShow: false, hadCrisis: false
        ))
        XCTAssertFalse(VisionSessionPolicy.isAllowed(
            visionFlagEnabled: true, userOptedIn: true, isHoldingToShow: true, hadCrisis: true
        ))
    }

    func testSensorCopyHasNoAIWording() {
        for feed in SensorFeed.allCases {
            XCTAssertNil(feed.title.range(of: #"(?i)(?<![a-z])(ai|a\.i\.)(?![a-z])"#, options: .regularExpression))
            XCTAssertNil(feed.privacyBoundary.range(of: #"(?i)(?<![a-z])(ai|a\.i\.)(?![a-z])"#, options: .regularExpression))
        }
    }
}
