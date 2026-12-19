import FerniKit
import Foundation
import XCTest
@testable import FerniVoice

/// Unit tests for opt-in CallKit incoming coaching rings, fail-closed policy gates,
/// caller-title sanitization, and CallSession routing (#5382).
@MainActor
final class IncomingCoachingRingTests: XCTestCase {
    private var defaultsSuite = ""

    override func setUp() async throws {
        CrisisMarker.reset()
        defaultsSuite = "ferni.test.ring.\(UUID().uuidString)"
    }

    override func tearDown() async throws {
        CrisisMarker.reset()
        if !defaultsSuite.isEmpty {
            UserDefaults(suiteName: defaultsSuite)?.removePersistentDomain(forName: defaultsSuite)
        }
    }

    private func makeIdleSession() -> CallSession {
        let room = CallSessionTests.FakeRoom(agentOnConnect: ["lk.agent.state": "listening"])
        let audio = CallSessionTests.FakeAudio()
        let defaults = UserDefaults(suiteName: defaultsSuite) ?? .standard
        return CallSession(
            fetchToken: { _ in CallToken(token: "tok", url: "wss://example.test", room: "r-ring", agentDispatched: true) },
            makeRoom: { room },
            audio: audio,
            defaults: defaults
        )
    }

    func testPolicyFailsClosedOnFlagOffOptOutCrisisFocusQuietHoursAndActiveCall() {
        XCTAssertEqual(CoachingRingPolicy.evaluate(enabled: false, optedIn: true, hadCrisis: false), .flagOff)
        XCTAssertEqual(CoachingRingPolicy.evaluate(enabled: true, optedIn: false, hadCrisis: false), .notOptedIn)
        XCTAssertEqual(CoachingRingPolicy.evaluate(enabled: true, optedIn: true, hadCrisis: true), .crisisCooldown)
        XCTAssertEqual(CoachingRingPolicy.evaluate(enabled: true, optedIn: true, hadCrisis: false, focusActive: true), .focusActive)
        XCTAssertEqual(CoachingRingPolicy.evaluate(enabled: true, optedIn: true, hadCrisis: false, inQuietHours: true), .quietHours)
        XCTAssertEqual(CoachingRingPolicy.evaluate(enabled: true, optedIn: true, hadCrisis: false, callActive: true), .callActive)
        XCTAssertEqual(CoachingRingPolicy.evaluate(enabled: true, optedIn: true, hadCrisis: false), .allow)
    }

    func testSanitizesUnsafeCallerTitlesToFerni() {
        XCTAssertEqual(CoachingRingRequest.sanitizeCallerTitle("Maya"), "Maya")
        XCTAssertEqual(CoachingRingRequest.sanitizeCallerTitle("Board prep: negotiate $250k\nwith CEO"), "Ferni")
        XCTAssertEqual(CoachingRingRequest.sanitizeCallerTitle("   "), "Ferni")
    }

    func testCoordinatorIgnoresWhenFlagOffOrCrisisAndLaunchesCallOnAccept() async {
        let session = makeIdleSession()
        let coordinator = IncomingCoachingRingCoordinator()
        let payload: [AnyHashable: Any] = [
            "kind": "coaching_ring",
            "ringId": "ring-42",
            "callerName": "Maya",
            "personaId": "maya-santos",
        ]

        // Flag off -> completely inert.
        XCTAssertNil(coordinator.handleIncomingPayload(payload, enabled: false, optedIn: true, call: session))

        // Crisis active -> completely inert.
        CrisisMarker.mark()
        XCTAssertNil(coordinator.handleIncomingPayload(payload, enabled: true, optedIn: true, call: session))
        CrisisMarker.reset()

        // Valid opted-in ring -> stored, then answer starts CallSession with Maya.
        let accepted = coordinator.handleIncomingPayload(payload, enabled: true, optedIn: true, call: session)
        XCTAssertEqual(accepted, CoachingRingRequest(ringID: "ring-42", callerName: "Maya", personaID: "maya-santos"))
        XCTAssertTrue(coordinator.acceptPendingRing(call: session))
        XCTAssertNil(coordinator.pendingRing)
        XCTAssertEqual(session.personaID, "maya-santos")
        XCTAssertTrue(session.isActive)

        await session.end()
    }

    func testVoipTokenPayloadNormalizesHexLowercase() throws {
        let payload = VoipTokenRegistrationPayload(
            token: "  " + String(repeating: "A", count: 64) + "  ",
            bundleId: "com.sethdford.ferni",
            environment: "production",
            appVersion: "1.0.0",
            optedIn: true
        )
        XCTAssertEqual(payload.platform, "ios")
        XCTAssertEqual(payload.token, String(repeating: "a", count: 64))
        XCTAssertTrue(payload.optedIn)
    }
}
