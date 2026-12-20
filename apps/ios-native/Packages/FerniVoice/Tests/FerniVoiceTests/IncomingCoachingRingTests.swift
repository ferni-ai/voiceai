import FerniKit
import Foundation
import XCTest
@testable import FerniVoice

/// Unit tests for opt-in CallKit incoming coaching rings, per-uid privacy isolation,
/// fail-closed policy gates, caller-title sanitization, VoIP token registration, and unified CallKit lifecycle (#5382).
@MainActor
final class IncomingCoachingRingTests: XCTestCase {
    private var defaultsSuite = ""

    override func setUp() async throws {
        CrisisMarker.reset()
        defaultsSuite = "ferni.test.ring.\(UUID().uuidString)"
    }

    override func tearDown() async throws {
        CrisisMarker.reset()
        if !defaultsSuite.isEmpty { UserDefaults(suiteName: defaultsSuite)?.removePersistentDomain(forName: defaultsSuite) }
    }

    private func makeIdleSession() -> CallSession {
        let room = CallSessionTests.FakeRoom(agentOnConnect: ["lk.agent.state": "listening"])
        let defaults = UserDefaults(suiteName: defaultsSuite) ?? .standard
        return CallSession(
            fetchToken: { _ in CallToken(token: "tok", url: "wss://example.test", room: "r-ring", agentDispatched: true) },
            makeRoom: { room }, audio: CallSessionTests.FakeAudio(), defaults: defaults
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

    func testUnifiedLifecycleRefusesPostPushCrisisAndSyncsEndAcrossCallKitAndSession() async {
        let session = makeIdleSession()
        let coordinator = IncomingCoachingRingCoordinator()
        let payload: [AnyHashable: Any] = ["kind": "coaching_ring", "ringId": "ring-42", "callerName": "Maya", "personaId": "maya-santos"]

        // Flag off -> inert.
        XCTAssertNil(coordinator.handleIncomingPayload(payload, enabled: false, optedIn: true, call: session))

        // Crisis arriving between push and answer -> accept returns false (CallKit action must fail).
        XCTAssertNotNil(coordinator.handleIncomingPayload(payload, enabled: true, optedIn: true, call: session))
        CrisisMarker.mark()
        XCTAssertFalse(coordinator.acceptPendingRing(callUUID: UUID(), call: session))
        XCTAssertNil(coordinator.activeCallUUID)
        XCTAssertFalse(session.isActive)
        CrisisMarker.reset()

        // Valid answer binds UUID and starts CallSession; CallKit hang-up ends CallSession.
        let ringUUID = UUID()
        XCTAssertNotNil(coordinator.handleIncomingPayload(payload, enabled: true, optedIn: true, call: session))
        XCTAssertTrue(coordinator.acceptPendingRing(callUUID: ringUUID, call: session))
        XCTAssertEqual(coordinator.activeCallUUID, ringUUID)
        XCTAssertEqual(session.personaID, "maya-santos")
        XCTAssertTrue(session.isActive)
        await coordinator.handleCallKitEnd(callUUID: ringUUID, call: session)
        XCTAssertNil(coordinator.activeCallUUID)
        XCTAssertFalse(session.isActive)

        // Session ending first returns active UUID so bridge reports CallKit end.
        let secondUUID = UUID()
        XCTAssertNotNil(coordinator.handleIncomingPayload(payload, enabled: true, optedIn: true, call: session))
        XCTAssertTrue(coordinator.acceptPendingRing(callUUID: secondUUID, call: session))
        await session.end()
        XCTAssertEqual(coordinator.consumeActiveCallUUIDForSessionEnd(), secondUUID)
        XCTAssertNil(coordinator.consumeActiveCallUUIDForSessionEnd())
    }

    func testOptInIsPerPersonAndClearedOnForget() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: 0)!
        let threeAM = cal.date(from: DateComponents(year: 2026, month: 12, day: 19, hour: 3, minute: 0))!
        let twoPM = cal.date(from: DateComponents(year: 2026, month: 12, day: 19, hour: 14, minute: 0))!
        let defaults = UserDefaults(suiteName: defaultsSuite) ?? .standard

        XCTAssertFalse(CoachingRingDeviceState.isOptedIn(uid: nil, defaults: defaults))
        XCTAssertFalse(CoachingRingDeviceState.isOptedIn(uid: "user-a", defaults: defaults))
        CoachingRingDeviceState.setOptedIn(true, uid: "user-a", defaults: defaults)
        XCTAssertTrue(CoachingRingDeviceState.isOptedIn(uid: "user-a", defaults: defaults))
        // Person B on the same phone never inherits Person A's opt-in.
        XCTAssertFalse(CoachingRingDeviceState.isOptedIn(uid: "user-b", defaults: defaults))
        CoachingRingDeviceState.forget(uid: "user-a", defaults: defaults)
        XCTAssertFalse(CoachingRingDeviceState.isOptedIn(uid: "user-a", defaults: defaults))
        XCTAssertTrue(CoachingRingDeviceState.isInQuietHours(now: threeAM, defaults: defaults, calendar: cal))
        XCTAssertFalse(CoachingRingDeviceState.isInQuietHours(now: twoPM, defaults: defaults, calendar: cal))
    }

    func testVoipTokenPayloadFlagAndRegistrar() async {
        let payload = VoipTokenRegistrationPayload(
            token: "  " + String(repeating: "A", count: 64) + "  ",
            bundleId: "com.sethdford.ferni", environment: "production", appVersion: "1.0.0", optedIn: true, focusActive: false
        )
        XCTAssertEqual(payload.platform, "ios")
        XCTAssertEqual(payload.token, String(repeating: "a", count: 64))
        XCTAssertFalse(VoipCallkitRingFlag.isOn(info: nil))
        XCTAssertFalse(VoipCallkitRingFlag.isOn(info: ["FerniVoipCallkitRing": "NO"]))
        XCTAssertTrue(VoipCallkitRingFlag.isOn(info: ["FerniVoipCallkitRing": "YES"]))

        final class Recorder: @unchecked Sendable { var requests: [URLRequest] = [] }
        let recorder = Recorder()
        let api = FerniAPI(
            baseURL: URL(string: "https://app.ferni.ai")!,
            idToken: { _ in "test-firebase-jwt" },
            send: { req in
                recorder.requests.append(req)
                let res = HTTPURLResponse(url: req.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
                return (Data("{\"success\":true}".utf8), res)
            }
        )
        let registrar = VoipTokenRegistrar()
        let registered = await registrar.register(payload, using: api)
        XCTAssertTrue(registered)
        XCTAssertEqual(recorder.requests.first?.httpMethod, "POST")
        XCTAssertEqual(recorder.requests.first?.url?.path, "/api/push/voip-tokens")
        XCTAssertEqual(recorder.requests.first?.value(forHTTPHeaderField: "Authorization"), "Bearer test-firebase-jwt")

        let unregistered = await registrar.unregister(token: payload.token, using: api)
        XCTAssertTrue(unregistered)
        XCTAssertEqual(recorder.requests.last?.httpMethod, "DELETE")
        XCTAssertEqual(recorder.requests.last?.url?.path, "/api/push/voip-tokens")
    }
}
