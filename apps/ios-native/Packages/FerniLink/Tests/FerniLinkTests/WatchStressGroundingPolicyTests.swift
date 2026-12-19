import Foundation
import XCTest
@testable import FerniLink

final class WatchStressGroundingPolicyTests: XCTestCase {
    func testTriggersPreEventAndPulsePromptsSeparately() {
        var policy = WatchStressGroundingPolicy()
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)

        let preEventSpike = WatchBiometricSnapshot(heartRateBpm: 92, baselineHeartRateBpm: 68, hrvMs: 22, minutesToNextEvent: 12)
        XCTAssertEqual(policy.evaluate(snapshot: preEventSpike, enabled: true, now: t0), .trigger(.preEventReset))
        XCTAssertEqual(WatchBreathGuide.preEventReset.totalSeconds, 30)
        XCTAssertTrue(WatchBreathGuide.preEventReset.prompt.contains("step in"))

        let lowHrvOnlySpike = WatchBiometricSnapshot(heartRateBpm: 92, baselineHeartRateBpm: 68, hrvMs: 22, minutesToNextEvent: nil)
        let second = policy.evaluate(snapshot: lowHrvOnlySpike, enabled: true, now: t0.addingTimeInterval(4 * 3600))
        XCTAssertEqual(second, .trigger(.pulseReset))
        XCTAssertFalse(WatchBreathGuide.pulseReset.prompt.contains("step in"))
        XCTAssertEqual(policy.dailyNudgeCount, 2)
    }

    func testSkipsCalmReadingsStandaloneHrRiseAndInvalidBiometricValues() {
        var policy = WatchStressGroundingPolicy()
        let now = Date(timeIntervalSince1970: 1_800_000_000)

        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 72, baselineHeartRateBpm: 68, hrvMs: 55), enabled: true, now: now),
            .skip(reason: "calm")
        )
        // High HR alone without low HRV or upcoming event (e.g. stairs) must NOT trigger.
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 110, baselineHeartRateBpm: 68, hrvMs: 45, minutesToNextEvent: 60), enabled: true, now: now),
            .skip(reason: "calm")
        )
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
        XCTAssertEqual(
            policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 88, baselineHeartRateBpm: 68, hrvMs: .nan), enabled: true, now: now),
            .skip(reason: "calm")
        )
    }

    func testRespectsCooldownDailyCapUtcRolloverAndIgnoresBackwardSamples() {
        var policy = WatchStressGroundingPolicy()
        let day1 = Date(timeIntervalSince1970: 1_800_000_000)
        let spike = WatchBiometricSnapshot(heartRateBpm: 96, baselineHeartRateBpm: 66, hrvMs: 20)

        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1), .trigger(.pulseReset))
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(3600)), .skip(reason: "cooldown"))
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(4 * 3600)), .trigger(.pulseReset))
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(8 * 3600)), .skip(reason: "daily_cap"))

        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(-24 * 3600)), .skip(reason: "stale_sample"))
        XCTAssertEqual(policy.dailyNudgeCount, 2)
        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(9 * 3600)), .skip(reason: "daily_cap"))

        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: day1.addingTimeInterval(25 * 3600)), .trigger(.pulseReset))
        XCTAssertEqual(policy.dailyNudgeCount, 1)
    }

    func testBlocksWhenDisabledDrivingSleepingExercisingInCallOrCrisis() {
        var policy = WatchStressGroundingPolicy()
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let spike = WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20)

        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: false, now: now), .skip(reason: "disabled"))
        XCTAssertEqual(policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, isDriving: true), enabled: true, now: now), .skip(reason: "driving"))
        XCTAssertEqual(policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, isSleeping: true), enabled: true, now: now), .skip(reason: "sleeping"))
        XCTAssertEqual(policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, isExercising: true), enabled: true, now: now), .skip(reason: "exercising"))
        XCTAssertEqual(policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, inCall: true), enabled: true, now: now), .skip(reason: "in_call"))

        XCTAssertEqual(policy.evaluate(snapshot: spike, enabled: true, now: now), .trigger(.pulseReset))
        XCTAssertEqual(policy.dailyNudgeCount, 1)
        let crisisRes = policy.evaluate(snapshot: WatchBiometricSnapshot(heartRateBpm: 98, baselineHeartRateBpm: 68, hrvMs: 20, hadCrisis: true), enabled: true, now: now)
        XCTAssertEqual(crisisRes, .skip(reason: "crisis"))
        XCTAssertEqual(policy.dailyNudgeCount, 0)
        XCTAssertNil(policy.lastNudgeAt)
    }
}
