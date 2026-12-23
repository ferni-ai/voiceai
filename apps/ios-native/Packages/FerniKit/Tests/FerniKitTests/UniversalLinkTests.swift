import Foundation
import XCTest
@testable import FerniKit

@MainActor
final class UniversalLinkTests: XCTestCase {
    private var suiteName: String!
    private var defaults: UserDefaults!

    override func setUp() {
        super.setUp()
        suiteName = "UniversalLinkTests.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suiteName)!
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suiteName)
        defaults = nil
        super.tearDown()
    }

    private final class MockServer: @unchecked Sendable {
        var requests: [(method: String, path: String, body: [String: String])] = []
        var status = 200
        var responseBody = #"{"success":true}"#
        var shouldFailTransport = false

        func api() -> FerniAPI {
            FerniAPI(
                baseURL: URL(string: "https://app.ferni.ai")!,
                idToken: { _ in "test-bearer-token" },
                send: { request in
                    if self.shouldFailTransport { throw URLError(.notConnectedToInternet) }
                    let body = (request.httpBody.flatMap { try? JSONDecoder().decode([String: String].self, from: $0) }) ?? [:]
                    self.requests.append((request.httpMethod ?? "GET", request.url?.path ?? "", body))
                    let response = HTTPURLResponse(
                        url: request.url!,
                        statusCode: self.status,
                        httpVersion: nil,
                        headerFields: nil
                    )!
                    return (Data(self.responseBody.utf8), response)
                }
            )
        }
    }

    func testParsesReferralLinksAndPersistsAcrossRestartUntilRedeemed() async {
        let store = UniversalLinkStore(defaults: defaults)
        let server = MockServer()

        let grow = store.handle(URL(string: "https://app.ferni.ai/grow/k3j9x2-meadow")!)
        XCTAssertEqual(
            grow,
            .referral(code: "k3j9x2-meadow", canonicalURL: URL(string: "https://app.ferni.ai/grow/k3j9x2-meadow")!)
        )
        XCTAssertEqual(store.pendingReferralCode, "k3j9x2-meadow")

        // Before sign-in, redemption defers and keeps code persisted.
        let deferred = await store.redeemPendingReferral(api: server.api(), uid: nil)
        XCTAssertEqual(deferred, .deferred)
        XCTAssertTrue(server.requests.isEmpty)

        // Simulate app restart reading the same UserDefaults; once signed in, it posts POST /api/seeds/referral.
        let restarted = UniversalLinkStore(defaults: defaults)
        XCTAssertEqual(restarted.pendingReferralCode, "k3j9x2-meadow")
        let redeemed = await restarted.redeemPendingReferral(api: server.api(), uid: "user-123")
        XCTAssertEqual(redeemed, .redeemed)
        XCTAssertEqual(server.requests.count, 1)
        XCTAssertEqual(server.requests[0].method, "POST")
        XCTAssertEqual(server.requests[0].path, "/api/seeds/referral")
        XCTAssertEqual(server.requests[0].body, ["referralCode": "k3j9x2-meadow"])
        XCTAssertNil(restarted.pendingReferralCode)
    }

    /// #5704 F1: seeds-routes.ts returns HTTP 200 {"success":false,"error":"Already referred by someone"}.
    /// Treat success != true as .alreadyHandled so no false "Invite applied" banner shows.
    func testAlreadyReferred200SuccessFalseReturnsAlreadyHandled() async {
        let store = UniversalLinkStore(defaults: defaults)
        let server = MockServer()
        server.status = 200
        server.responseBody = #"{"success":false,"error":"Already referred by someone"}"#

        _ = store.handle(URL(string: "https://app.ferni.ai/grow/k3j9x2-meadow")!)
        let outcome = await store.redeemPendingReferral(api: server.api(), uid: "user-123")
        XCTAssertEqual(outcome, .alreadyHandled)
        XCTAssertNil(store.pendingReferralCode)
    }

    func testPermanentRejectionClearsCodeWhileTransientFailureRetainsForRetry() async {
        let store = UniversalLinkStore(defaults: defaults)
        let server = MockServer()

        _ = store.handle(URL(string: "https://app.ferni.ai/?ref=pine_42&utm_source=sms")!)
        server.shouldFailTransport = true
        let failed = await store.redeemPendingReferral(api: server.api(), uid: "user-123")
        XCTAssertEqual(failed, .failed)
        XCTAssertEqual(store.pendingReferralCode, "pine_42", "transient network errors must retain the code for retry")

        // Permanent 404 (invalid code) or 400 (self-referral) clears it.
        server.shouldFailTransport = false
        server.status = 404
        let handled = await store.redeemPendingReferral(api: server.api(), uid: "user-123")
        XCTAssertEqual(handled, .alreadyHandled)
        XCTAssertNil(store.pendingReferralCode)
    }

    func testRejectsApprovalPathsAuthCallbacksAndInvalidURLs() {
        let queryReferral = UniversalLink.parse(URL(string: "https://app.ferni.ai/?referral=oak-7")!)
        XCTAssertEqual(
            queryReferral,
            .referral(code: "oak-7", canonicalURL: URL(string: "https://app.ferni.ai/grow/oak-7")!)
        )

        let rejected = [
            "http://app.ferni.ai/grow/k3j9x2-meadow",
            "https://evil.example/grow/k3j9x2-meadow",
            "https://app.ferni.ai/",
            "https://app.ferni.ai/?ref=",
            "https://app.ferni.ai/grow/",
            "https://app.ferni.ai/p/pending_42",
            "https://app.ferni.ai/auth/google/callback?code=x&ref=y",
            "https://app.ferni.ai/__/auth/handler",
            "https://app.ferni.ai/privacy",
        ]
        for raw in rejected {
            XCTAssertNil(UniversalLink.parse(URL(string: raw)!), "expected nil for \(raw)")
        }
    }
}
