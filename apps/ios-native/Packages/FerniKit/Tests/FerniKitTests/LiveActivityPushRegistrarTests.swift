import Foundation
import XCTest
@testable import FerniKit

@MainActor
final class LiveActivityPushRegistrarTests: XCTestCase {
    private final class MockServer: @unchecked Sendable {
        var requests: [(method: String, path: String, body: [String: String])] = []
        var status = 200

        func api() -> FerniAPI {
            FerniAPI(
                baseURL: URL(string: "https://app.ferni.ai")!,
                idToken: { _ in "test-bearer-token" },
                send: { request in
                    let body = (request.httpBody.flatMap { try? JSONDecoder().decode([String: String].self, from: $0) }) ?? [:]
                    self.requests.append((request.httpMethod ?? "GET", request.url?.path ?? "", body))
                    let response = HTTPURLResponse(
                        url: request.url!,
                        statusCode: self.status,
                        httpVersion: nil,
                        headerFields: nil
                    )!
                    return (Data("{\"success\":true}".utf8), response)
                }
            )
        }
    }

    private let tokenA = Data(repeating: 0xab, count: 32)
    private let tokenB = Data(repeating: 0xcd, count: 32)

    func testFlagOffNeverRegisters() async {
        let server = MockServer()
        let registrar = LiveActivityPushRegistrar(api: server.api(), enabled: false)

        let ok = await registrar.sync(tokenData: tokenA, uid: "alice", hadCrisis: false)
        XCTAssertFalse(ok)
        XCTAssertTrue(server.requests.isEmpty)
        XCTAssertNil(registrar.registeredToken)
    }

    func testRegistersLiveActivityStartTokenDeduplicatesRotatesAndUnregistersOnCrisisOrSignOut() async {
        let server = MockServer()
        let registrar = LiveActivityPushRegistrar(
            api: server.api(),
            enabled: true,
            bundleID: "com.sethdford.ferni",
            environment: "production",
            appVersion: "2.0.0"
        )

        // Short/invalid token is refused locally.
        let bad = await registrar.sync(tokenData: Data([0x01, 0x02]), uid: "alice", hadCrisis: false)
        XCTAssertFalse(bad)
        XCTAssertTrue(server.requests.isEmpty)

        // Valid 32-byte token registers with tokenKind = live_activity_start.
        let ok = await registrar.sync(tokenData: tokenA, uid: "alice", hadCrisis: false)
        XCTAssertTrue(ok)
        XCTAssertEqual(server.requests.count, 1)
        XCTAssertEqual(server.requests[0].method, "POST")
        XCTAssertEqual(server.requests[0].path, "/api/push/devices")
        XCTAssertEqual(server.requests[0].body["platform"], "ios")
        XCTAssertEqual(server.requests[0].body["tokenKind"], "live_activity_start")
        XCTAssertEqual(server.requests[0].body["token"], String(repeating: "ab", count: 32))

        // Identical (uid, token) deduplicates without hitting network.
        let dup = await registrar.sync(tokenData: tokenA, uid: "alice", hadCrisis: false)
        XCTAssertTrue(dup)
        XCTAssertEqual(server.requests.count, 1)

        // Rotating token unregisters old token then registers new token.
        let rotated = await registrar.sync(tokenData: tokenB, uid: "alice", hadCrisis: false)
        XCTAssertTrue(rotated)
        XCTAssertEqual(server.requests.count, 3)
        XCTAssertEqual(server.requests[1].method, "DELETE")
        XCTAssertEqual(server.requests[1].body["token"], String(repeating: "ab", count: 32))
        XCTAssertEqual(server.requests[2].method, "POST")
        XCTAssertEqual(server.requests[2].body["token"], String(repeating: "cd", count: 32))

        // Crisis immediately unregisters and blocks registration.
        let blocked = await registrar.sync(tokenData: tokenB, uid: "alice", hadCrisis: true)
        XCTAssertFalse(blocked)
        XCTAssertEqual(server.requests.count, 4)
        XCTAssertEqual(server.requests[3].method, "DELETE")
        XCTAssertNil(registrar.registeredToken)

        // Re-register then sign out unregisters cleanly.
        let restored = await registrar.sync(tokenData: tokenB, uid: "bob", hadCrisis: false)
        XCTAssertTrue(restored)
        let signedOut = await registrar.sync(tokenData: tokenB, uid: nil, hadCrisis: false)
        XCTAssertFalse(signedOut)
        XCTAssertEqual(server.requests.last?.method, "DELETE")
        XCTAssertNil(registrar.registeredUID)
    }
}
