import Foundation
import XCTest
@testable import FerniKit

/// Unit tests for Wave 2B–2D (#5380): Breathing Sanctuary patterns/haptics and native `/p/:id` Face ID approvals.
@MainActor
final class BreathingAndApprovalsTests: XCTestCase {
    private let validID = String(repeating: "x", count: 43)

    private final class MutableClock: @unchecked Sendable {
        private let lock = NSLock()
        private var current: Date
        init(_ initial: Date) { self.current = initial }
        var now: Date { lock.withLock { current } }
        func advance(by seconds: TimeInterval) { lock.withLock { current = current.addingTimeInterval(seconds) } }
    }

    private final class FakeOwnerCheck: DeviceOwnerCheck, @unchecked Sendable {
        private let lock = NSLock()
        private let handler: @Sendable (String) async -> Bool
        private var count = 0

        init(result: Bool) {
            self.handler = { _ in result }
        }

        init(_ handler: @escaping @Sendable (String) async -> Bool) {
            self.handler = handler
        }

        func method() -> String? { "Face ID" }
        var callCount: Int { lock.withLock { count } }

        func confirm(reason: String) async -> Bool {
            lock.withLock { count += 1 }
            return await handler(reason)
        }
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

    private func makePayload(expiresAtMs: Double) -> String {
        """
        {"action":{"id":"\(validID)","kind":"send_text","payload":{"to":"Alex","message":"Running 5 mins late"},"actionHash":"hash-abc","moneyMoving":false,"expiresAt":\(expiresAtMs),"status":"pending"}}
        """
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
        XCTAssertFalse(NativeApprovalsFlag.isOn([NativeApprovalsFlag.infoKey: "$(IOS_NATIVE_APPROVALS)"]))
        XCTAssertTrue(NativeApprovalsFlag.isOn([NativeApprovalsFlag.infoKey: "YES"]))

        XCTAssertEqual(PendingActionStore.parseActionID(from: URL(string: "https://app.ferni.ai/p/\(validID)")!), validID)
        XCTAssertEqual(PendingActionStore.parseActionID(from: URL(string: "ferniapp://approve/\(validID)")!), validID)
        XCTAssertNil(PendingActionStore.parseActionID(from: URL(string: "https://evil.example/p/\(validID)")!))
        XCTAssertNil(PendingActionStore.parseActionID(from: URL(string: "https://app.ferni.ai/p/too-short")!))
        XCTAssertNil(PendingActionStore.parseActionID(from: URL(string: "http://app.ferni.ai/p/\(validID)")!))
    }

    func testApprovalEnforcesArmingDelayBiometricConfirmationActionHashAndStatusErrors() async {
        let server = SpyServer()
        let start = Date(timeIntervalSince1970: 1_700_000_000)
        let expiresMs = (start.timeIntervalSince1970 + 300) * 1000
        server.set("/api/pending-actions/\(validID)", body: makePayload(expiresAtMs: expiresMs))
        server.set("/api/pending-actions/\(validID)/decision", status: 200, body: #"{"status":"approved"}"#)
        let api = FerniAPI(baseURL: URL(string: "https://app.ferni.ai")!, idToken: { _ in "t" }) { server.handle($0) }

        // 1. Refusing Face ID returns to .ready without sending POST.
        let clock1 = MutableClock(start)
        let deniedStore = PendingActionStore(api: api, ownerCheck: FakeOwnerCheck(result: false), now: { clock1.now })
        await deniedStore.load(actionID: validID)
        clock1.advance(by: 0.5)
        await deniedStore.decide(.approve)
        XCTAssertFalse(server.recorded.contains { $0.method == "POST" })
        clock1.advance(by: 1.5)
        await deniedStore.decide(.approve)
        XCTAssertFalse(server.recorded.contains { $0.method == "POST" })
        if case .ready = deniedStore.state {} else { XCTFail("Expected .ready after cancelled Face ID") }

        // 2. Armed + Face ID confirmed sends exact actionHash.
        let clock2 = MutableClock(start)
        let store = PendingActionStore(api: api, ownerCheck: FakeOwnerCheck(result: true), now: { clock2.now })
        await store.load(actionID: validID)
        clock2.advance(by: 2.0)
        await store.decide(.approve)
        XCTAssertEqual(store.state, .completed("Approved. Ferni will take it from here."))
        let post = server.recorded.first { $0.method == "POST" }
        XCTAssertEqual(post?.path, "/api/pending-actions/\(validID)/decision")
        XCTAssertTrue(post?.body.contains("\"actionHash\":\"hash-abc\"") == true)
        XCTAssertTrue(post?.body.contains("\"decision\":\"approve\"") == true)

        // 3. 409 conflict and 401 reauth map to clear user messages.
        server.set("/api/pending-actions/\(validID)/decision", status: 409, body: #"{"error":"changed"}"#)
        let clock3 = MutableClock(start)
        let conflictStore = PendingActionStore(api: api, ownerCheck: FakeOwnerCheck(result: true), now: { clock3.now })
        await conflictStore.load(actionID: validID)
        clock3.advance(by: 2.0)
        await conflictStore.decide(.approve)
        XCTAssertEqual(conflictStore.state, .failed("This request changed before you confirmed it."))

        server.set("/api/pending-actions/\(validID)/decision", status: 401, body: #"{"code":"REAUTH_REQUIRED"}"#)
        let clock4 = MutableClock(start)
        let reauthStore = PendingActionStore(api: api, ownerCheck: FakeOwnerCheck(result: true), now: { clock4.now })
        await reauthStore.load(actionID: validID)
        clock4.advance(by: 2.0)
        await reauthStore.decide(.approve)
        XCTAssertEqual(reauthStore.state, .failed("Please sign in again to confirm this action."))
    }

    func testPostBiometricExpiryReentrancyAndResetIsolation() async {
        let server = SpyServer()
        let start = Date(timeIntervalSince1970: 1_700_000_000)
        let expiresMs = (start.timeIntervalSince1970 + 10) * 1000
        server.set("/api/pending-actions/\(validID)", body: makePayload(expiresAtMs: expiresMs))
        server.set("/api/pending-actions/\(validID)/decision", status: 200, body: #"{"status":"approved"}"#)
        let api = FerniAPI(baseURL: URL(string: "https://app.ferni.ai")!, idToken: { _ in "t" }) { server.handle($0) }

        // 1. Action expires WHILE Face ID prompt is open: must fail without POST.
        let expClock = MutableClock(start)
        let expCheck = FakeOwnerCheck { _ in
            expClock.advance(by: 30)
            return true
        }
        let expStore = PendingActionStore(api: api, ownerCheck: expCheck, now: { expClock.now })
        await expStore.load(actionID: validID)
        expClock.advance(by: 2.0)
        await expStore.decide(.approve)
        XCTAssertEqual(expStore.state, .failed("This approval request has expired."))
        XCTAssertFalse(server.recorded.contains { $0.method == "POST" })

        // 2. Re-entrant approve/decline while confirming is rejected; reset() aborts stale completion.
        let raceClock = MutableClock(start)
        let (enteredStream, enteredCont) = AsyncStream<Void>.makeStream()
        let (releaseStream, releaseCont) = AsyncStream<Void>.makeStream()
        let raceCheck = FakeOwnerCheck { _ in
            enteredCont.yield(())
            for await _ in releaseStream { break }
            return true
        }
        let raceStore = PendingActionStore(api: api, ownerCheck: raceCheck, now: { raceClock.now })
        await raceStore.load(actionID: validID)
        raceClock.advance(by: 2.0)
        let t1 = Task { await raceStore.decide(.approve) }
        var enteredIter = enteredStream.makeAsyncIterator()
        _ = await enteredIter.next()
        await raceStore.decide(.approve)
        await raceStore.decide(.decline)
        XCTAssertEqual(raceCheck.callCount, 1)
        raceStore.reset()
        releaseCont.yield(())
        releaseCont.finish()
        await t1.value
        XCTAssertEqual(raceStore.state, .idle)
        XCTAssertFalse(server.recorded.contains { $0.method == "POST" })
    }
}
