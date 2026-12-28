import Foundation
import XCTest
@testable import FerniKit

final class CheckInAskTests: XCTestCase {
    private let ask = CheckInAsk(defaults: UserDefaults(suiteName: "checkin-\(UUID().uuidString)")!)

    func testNeverBeforeAGoodCall() {
        XCTAssertFalse(ask.shouldAsk(uid: "a"))
        ask.recordGoodCall(uid: "a")
        XCTAssertTrue(ask.shouldAsk(uid: "a"))
    }

    func testNotNowWaitsThreeGoodCallsThenAsksOnceMoreThenNever() {
        ask.recordGoodCall(uid: "a")
        ask.declined(uid: "a")
        for _ in 0..<2 { ask.recordGoodCall(uid: "a"); XCTAssertFalse(ask.shouldAsk(uid: "a")) }
        ask.recordGoodCall(uid: "a")
        XCTAssertTrue(ask.shouldAsk(uid: "a"), "three more good calls: once more")
        ask.declined(uid: "a")
        for _ in 0..<10 { ask.recordGoodCall(uid: "a") }
        XCTAssertFalse(ask.shouldAsk(uid: "a"), "then never again")
    }

    func testEachPersonIsAskedForThemselves() {
        ask.recordGoodCall(uid: "a")
        XCTAssertFalse(ask.shouldAsk(uid: "b"))
    }

    /// #2868 item 38d: the crisis mark is memory-only, so a relaunch forgets it.
    /// An ask that was already due must then wait for a good call in this launch,
    /// not show after the next call of any length.
    func testAfterARelaunchTheAskWaitsForAFreshGoodCall() {
        ask.recordGoodCall(uid: "a")
        XCTAssertTrue(ask.shouldAsk(uid: "a"), "precondition: the ask is due")
        CheckInAsk.forgetThisLaunch() // the app relaunched; the good call is still on disk
        XCTAssertEqual(ask.record("a").good, 1)
        XCTAssertFalse(ask.shouldAsk(uid: "a"), "not on the strength of an earlier launch")
        ask.recordGoodCall(uid: "a")
        XCTAssertTrue(ask.shouldAsk(uid: "a"), "a good call in this launch brings it back")
    }

    func testForgettingAPersonForgetsTheirGoodCallThisLaunch() {
        ask.recordGoodCall(uid: "a")
        ask.forget(uid: "a")
        XCTAssertFalse(CheckInAsk.goodCallThisLaunch.withLock { $0.contains("a") })
    }
}
