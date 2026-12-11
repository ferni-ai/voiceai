import Foundation
import os
import XCTest
@testable import FerniKit

@MainActor
final class MinimumBuildTests: XCTestCase {
    private func check(answer status: Int, body: String, build: Int?) async -> MinimumBuild {
        let api = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            XCTAssertEqual(request.url?.path, "/api/app-config/ios")
            return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!)
        }
        let gate = MinimumBuild(api: api, currentBuild: build)
        await gate.check()
        return gate
    }

    func testAnOlderBuildThanTheMinimumMustUpdate() async {
        let gate = await check(answer: 200, body: #"{"minimumBuild":12,"message":"This version is out of date."}"#, build: 9)
        XCTAssertTrue(gate.updateRequired)
        XCTAssertEqual(gate.message, "This version is out of date.")
    }

    func testTheMinimumItselfAndNewerAreFine() async {
        let same = await check(answer: 200, body: #"{"minimumBuild":12}"#, build: 12)
        let newer = await check(answer: 200, body: #"{"minimumBuild":12}"#, build: 13)
        XCTAssertFalse(same.updateRequired)
        XCTAssertFalse(newer.updateRequired)
    }

    /// No route (today), an error, nonsense or an unknown build never blocks anyone.
    func testNothingButAnExplicitMinimumBlocks() async {
        for (status, body, build) in [(404, "", 1), (500, "", 1), (200, "nonsense", 1), (200, "{}", 1), (200, #"{"minimumBuild":12}"#, nil)] as [(Int, String, Int?)] {
            let gate = await check(answer: status, body: body, build: build)
            XCTAssertFalse(gate.updateRequired, "\(status) \(body) \(String(describing: build))")
        }
    }

    func testCrisisModeDefaultsToEnabledBeforeCheck() {
        let api = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            (Data("{}".utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        }
        let gate = MinimumBuild(api: api, currentBuild: 10)
        XCTAssertTrue(gate.crisisModeEnabled)
    }

    func testCrisisModeDisablesOnlyOnExplicitFalse() async {
        let off = await check(answer: 200, body: #"{"minimumBuild":null,"message":null,"crisisMode":false}"#, build: 10)
        XCTAssertFalse(off.crisisModeEnabled)

        let on = await check(answer: 200, body: #"{"minimumBuild":null,"message":null,"crisisMode":true}"#, build: 10)
        XCTAssertTrue(on.crisisModeEnabled)
    }

    func testCrisisModeFailsSafeWhenOmittedNullMalformedOrOnError() async {
        let cases: [(Int, String)] = [
            (200, #"{}"#),
            (200, #"{"minimumBuild":12}"#),
            (200, #"{"minimumBuild":12,"crisisMode":null}"#),
            (200, #"{"minimumBuild":12,"crisisMode":"off"}"#),
            (200, #"{"crisisMode":0}"#),
            (200, "nonsense"),
            (404, ""),
            (500, ""),
        ]
        for (status, body) in cases {
            let gate = await check(answer: status, body: body, build: 9)
            XCTAssertTrue(gate.crisisModeEnabled, "expected fail-safe true for \(status) \(body)")
        }

        // Non-boolean crisisMode must not discard a valid minimumBuild either.
        let malformedCrisis = await check(answer: 200, body: #"{"minimumBuild":12,"crisisMode":"off"}"#, build: 9)
        XCTAssertTrue(malformedCrisis.updateRequired)
        XCTAssertTrue(malformedCrisis.crisisModeEnabled)

        // Transport error keeps crisisModeEnabled true.
        struct NetworkFailure: Error {}
        let failingAPI = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { _ in
            throw NetworkFailure()
        }
        let gate = MinimumBuild(api: failingAPI, currentBuild: 10)
        await gate.check()
        XCTAssertTrue(gate.crisisModeEnabled)
    }

    func testCrisisModeCanTurnBackOnAfterBeingDisabled() async {
        let responses = OSAllocatedUnfairLock(initialState: [
            #"{"minimumBuild":null,"message":null,"crisisMode":false}"#,
            #"{"minimumBuild":null,"message":null,"crisisMode":true}"#,
            #"{"minimumBuild":null,"message":null}"#,
        ])
        let api = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            let body = responses.withLock { $0.removeFirst() }
            return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        }
        let gate = MinimumBuild(api: api, currentBuild: 10)
        await gate.check()
        XCTAssertFalse(gate.crisisModeEnabled)
        await gate.check()
        XCTAssertTrue(gate.crisisModeEnabled)
        await gate.check()
        XCTAssertTrue(gate.crisisModeEnabled)
    }
}
