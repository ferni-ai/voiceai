import Foundation
import XCTest
@testable import FerniKit

/// Unit tests for Wave 2B–2D (#5380): Breathing Sanctuary patterns/haptics and native `/p/:id` Face ID approvals.
@MainActor
final class BreathingAndApprovalsTests: XCTestCase {
    private let validID = String(repeating: "x", count: 43)

    private struct FakeBiometric: BiometricGate {
        let result: Bool
        func confirm(reason: String) async -> Bool { result }
    }

    private final class SpyServer: @unchecked Sendable {
        private let lock = NSLock()
        private var responses: [String: (Int, String)] = [:]
        private var calls: [(method: String, path: String, body: String)] = []

        func set(_ path: String, status: Int = 200, body: String) {
            lock.withLock { responses[path] = (status, body) }
        }
        func handle(_ request: URLRequest) -> (Data, HTTPURLResponse) {
            let path = request.url?.path ?? ""
            let method = request.httpMethod ?? "GET"
            let bodyStr = request.httpBody.flatMap { String(data: $0, encoding: .utf8) } ?? ""
            let (status, body) = lock.withLock {
                calls.append((method, path, bodyStr))
                return responses[path] ?? (404, "")
            }
            return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!)
        }
        var recorded: [(method: String, path: String, body: String)] { lock.withLock { calls } }
    }

    func testBreathingPatternMappingAndHapticSuppression() {
        XCTAssertEqual(BreathingPattern.from(technique: "box"), .box)
        XCTAssertEqual(BreathingPattern.from(technique: "4-7-8"), .sleep)
        XCTAssertEqual(BreathingPattern.from(technique: "coherent"), .focus)
        XCTAssertEqual(BreathingPattern.from(purpose: "sleep"), .sleep)
        XCTAssertEqual(BreathingPattern.from(pattern: "box"), .box)
        XCTAssertEqual(BreathingPattern.from(), .relaxing)

        for pattern in BreathingPattern.allCases {
            XCTAssertFalse(pattern.phases.isEmpty)
            XCTAssertFalse(pattern.title.localizedCaseInsensitiveContains(" ai "))
        }

        XCTAssertTrue(BreathingPattern.allowsTactileHaptics(hadCrisis: false, reduceMotion: false, userOptedIn: true))
        XCTAssertFalse(BreathingPattern.allowsTactileHaptics(hadCrisis: true, reduceMotion: false, userOptedIn: true))
        XCTAssertFalse(BreathingPattern.allowsTactileHaptics(hadCrisis: false, reduceMotion: true, userOptedIn: true))
        XCTAssertFalse(BreathingPattern.allowsTactileHaptics(hadCrisis: false, reduceMotion: false, userOptedIn: false))
    }

    func testNativeApprovalsFlagAndURLParsing() {
        XCTAssertFalse(NativeApprovalsFlag.isOn(nil))
        XCTAssertFalse(NativeApprovalsFlag.isOn([NativeApprovalsFlag.infoKey: "NO"]))
        XCTAssertTrue(NativeApprovalsFlag.isOn([NativeApprovalsFlag.infoKey: "YES"]))

        XCTAssertEqual(PendingActionStore.parseActionID(from: URL(string: "https://app.ferni.ai/p/\(validID)")!), validID)
        XCTAssertEqual(PendingActionStore.parseActionID(from: URL(string: "ferniapp://approve/\(validID)")!), validID)
        XCTAssertNil(PendingActionStore.parseActionID(from: URL(string: "https://evil.example/p/\(validID)")!))
        XCTAssertNil(PendingActionStore.parseActionID(from: URL(string: "https://app.ferni.ai/p/too-short")!))
        XCTAssertNil(PendingActionStore.parseActionID(from: URL(string: "http://app.ferni.ai/p/\(validID)")!))
    }

    func testApprovalEnforcesArmingDelayBiometricConfirmationAndActionHashSubmission() async {
        let server = SpyServer()
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let expiresMs = (now.timeIntervalSince1970 + 300) * 1000
        let payloadJSON = """
        {"action":{"id":"\(validID)","kind":"send_text","payload":{"to":"Alex","message":"Running 5 mins late"},"actionHash":"hash-abc","moneyMoving":false,"expiresAt":\(expiresMs),"status":"pending"}}
        """
        server.set("/api/pending-actions/\(validID)", body: payloadJSON)
        server.set("/api/pending-actions/\(validID)/decision", status: 200, body: #"{"status":"approved"}"#)

        let api = FerniAPI(baseURL: URL(string: "https://app.ferni.ai")!, idToken: { _ in "t" }) { server.handle($0) }

        // 1. Refusing Face ID aborts approval without sending POST.
        let deniedStore = PendingActionStore(api: api, biometric: FakeBiometric(result: false))
        await deniedStore.load(actionID: validID, now: now)
        // Before 1.5s arming window: ignored.
        await deniedStore.decide(.approve, now: now.addingTimeInterval(0.5))
        XCTAssertFalse(server.recorded.contains { $0.method == "POST" })
        // After 1.5s arming window but biometric denied: still no POST.
        await deniedStore.decide(.approve, now: now.addingTimeInterval(2.0))
        XCTAssertFalse(server.recorded.contains { $0.method == "POST" })

        // 2. Armed + Face ID confirmed sends exact actionHash.
        let store = PendingActionStore(api: api, biometric: FakeBiometric(result: true))
        await store.load(actionID: validID, now: now)
        await store.decide(.approve, now: now.addingTimeInterval(2.0))
        XCTAssertEqual(store.state, .completed("Approved. Ferni will take it from here."))
        let post = server.recorded.first { $0.method == "POST" }
        XCTAssertEqual(post?.path, "/api/pending-actions/\(validID)/decision")
        XCTAssertTrue(post?.body.contains("\"actionHash\":\"hash-abc\"") == true)
        XCTAssertTrue(post?.body.contains("\"decision\":\"approve\"") == true)

        // 3. 409 conflict maps to changed-request error.
        server.set("/api/pending-actions/\(validID)/decision", status: 409, body: #"{"error":"changed"}"#)
        let conflictStore = PendingActionStore(api: api, biometric: FakeBiometric(result: true))
        await conflictStore.load(actionID: validID, now: now)
        await conflictStore.decide(.approve, now: now.addingTimeInterval(2.0))
        XCTAssertEqual(conflictStore.state, .failed("This request changed before you confirmed it."))
    }
}
