import Foundation
import XCTest
@testable import FerniLink

final class WatchStressGroundingPolicyTests: XCTestCase {
    func testTriggers30SecondResetOnStressSpikeWithLowHrvOrPreEvent() {
        var policy = WatchStressGroundingPolicy()
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)

        let spike = WatchBiometricSnapshot(heartRateBpm: 92, baselineHeartRateBpm: 68, hrvMs: 22, minutesToNextEvent: 12)
        let decision = policy.evaluate(snapshot: spike, enabled: true, now: t0)
        XCTAssertEqual(decision, .trigger(.thirtySecondReset))
        XCTAssertEqual(WatchBreathGuide.thirtySecondReset.totalSeconds, 30)
        XCTAssertEqual(policy.dailyNudgeCount, 1)
    }

    func testSkipsCalmReadingsAndInvalidBiometricValues() {
        var policy = WatchStressGroundingPolicy()
        let now = Date(timeIntervalSince1970: 1_800_000_000)

        // Calm heart rate -> skip("calm").
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 72, baselineHeartRateBpm: 68, hrvMs: 55), enabled: true, now: now),
            .skip(reason: "calm")
        )
        // Moderate HR spike without low HRV or upcoming event -> skip("calm").
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 88, baselineHeartRateBpm: 68, hrvMs: 45, minutesToNextEvent: 60), enabled: true, now: now),
            .skip(reason: "calm")
        )
        // Invalid HR values (NaN, infinity, zero, negative) -> skip("invalid_hr").
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: .nan, baselineHeartRateBpm: 68), enabled: true, now: now),
            .skip(reason: "invalid_hr")
        )
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: .infinity, baselineHeartRateBpm: 68), enabled: true, now: now),
            .skip(reason: "invalid_hr")
        )
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 0, baselineHeartRateBpm: 68), enabled: true, now: now),
            .skip(reason: "invalid_hr")
        )
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 90, baselineHeartRateBpm: -5), enabled: true, now: now),
            .skip(reason: "invalid_hr")
        )
        // NaN HRV is ignored rather than falsely treated as low HRV.
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 88, baselineHeartRateBpm: 68, hrvMs: .nan), enabled: true, now: now),
            .skip(reason: "calm")
        )
    }

    func testRespectsCooldownDailyCapUtcRolloverAndIgnoresBackwardSamples() {
        var policy = WatchStressGroundingPolicy()
        let day1 = Date(timeIntervalSince1970: 1_800_000_000)
        let spike = WatchBiometricSnapshot(heartRateBpm: 96, baselineHeartRateBpm: 66, hrvMs: 20)

        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1), .trigger(.thirtySecondReset))
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(3600)), .skip(reason: "cooldown"))
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(4 * 3600)), .trigger(.thirtySecondReset))
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(8 * 3600)), .skip(reason: "daily_cap"))

        // Out-of-order sample from yesterday must NOT reset today's daily cap.
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(-24 * 3600)), .skip(reason: "stale_sample"))
        XCTAssertEqual(policy.dailyNudgeCount, 2)
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(9 * 3600)), .skip(reason: "daily_cap"))

        // Next UTC day -> counter resets cleanly.
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(25 * 3600)), .trigger(.thirtySecondReset))
        XCTAssertEqual(policy.dailyNudgeCount, 1)
    }

    func testBlocksWhenDisabledDrivingSleepingInCallOrCrisis() {
        var policy = WatchStressGroundingPolicy()
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let spike = WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20)

        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: false, now: now), .skip(reason: "disabled"))
        XCTAssertEqual(policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, isDriving: true), enabled: true, now: now), .skip(reason: "driving"))
        XCTAssertEqual(policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, isSleeping: true), enabled: true, now: now), .skip(reason: "sleeping"))
        XCTAssertEqual(policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, inCall: true), enabled: true, now: now), .skip(reason: "in_call"))

        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: now), .trigger(.thirtySecondReset))
        XCTAssertEqual(policy.dailyNudgeCount, 1)
        let crisisRes = policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, hadCrisis: true), enabled: true, now: now)
        XCTAssertEqual(crisisRes, .skip(reason: "crisis"))
        XCTAssertEqual(policy.dailyNudgeCount, 0)
        XCTAssertNil(policy.lastNudgeAt)
    }
}
