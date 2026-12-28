import Foundation
import XCTest
@testable import FerniKit

private struct DriverError: Error {}

private actor SpyAlarmDriver: CoachingAlarmDriver {
    var scheduledIds: [String] = []
    var cancelledIds: [String] = []
    var cancelAllCount = 0
    var shouldThrow = false
    private var gateEnteredCount = 0
    private var gated = false
    private var enterWaiters: [(Int, CheckedContinuation<Void, Never>)] = []
    private var releaseWaiters: [CheckedContinuation<Void, Never>] = []

    func enableGate() { gated = true }
    func setShouldThrow(_ value: Bool) { shouldThrow = value }

    func waitUntilEntered(count: Int) async {
        if gateEnteredCount >= count { return }
        await withCheckedContinuation { enterWaiters.append((count, $0)) }
    }

    func releaseGate() {
        gated = false
        let waiters = releaseWaiters; releaseWaiters.removeAll()
        waiters.forEach { $0.resume() }
    }

    func schedule(_ alarm: CoachingAlarmSpec) async throws {
        if gated {
            gateEnteredCount += 1
            var remaining: [(Int, CheckedContinuation<Void, Never>)] = []
            for (target, cont) in enterWaiters {
                if gateEnteredCount >= target { cont.resume() } else { remaining.append((target, cont)) }
            }
            enterWaiters = remaining
            await withCheckedContinuation { releaseWaiters.append($0) }
        }
        if shouldThrow { throw DriverError() }
        scheduledIds.append(alarm.id)
    }

    func cancel(id: String) async { cancelledIds.append(id) }
    func cancelAll() async { cancelAllCount += 1 }
}

@MainActor
final class AmbientTransitionsPolicyTests: XCTestCase {
    func testCarPlayCommuteBriefIsFlagSignedInAndCrisisGated() {
        XCTAssertNil(CarPlayCommuteCoordinator.makeBrief(playDelightEnabled: false, isSignedIn: true, hadCrisis: false))
        XCTAssertNil(CarPlayCommuteCoordinator.makeBrief(playDelightEnabled: true, isSignedIn: false, hadCrisis: false))
        XCTAssertNil(CarPlayCommuteCoordinator.makeBrief(playDelightEnabled: true, isSignedIn: true, hadCrisis: true))

        let eventBrief = CarPlayCommuteCoordinator.makeBrief(
            playDelightEnabled: true, isSignedIn: true, hadCrisis: false,
            nextEventTitle: "Quarterly Product Strategy Alignment Review With Leadership", openPromisesCount: 2
        )
        XCTAssertNotNil(eventBrief)
        XCTAssertLessThanOrEqual(eventBrief?.title.count ?? 999, CarPlayCommuteBrief.maxTitleChars)
        XCTAssertLessThanOrEqual(eventBrief?.spokenIntro.count ?? 999, CarPlayCommuteBrief.maxSpokenChars)
        XCTAssertEqual(eventBrief?.actions.count, 2)

        let promiseBrief = CarPlayCommuteCoordinator.makeBrief(playDelightEnabled: true, isSignedIn: true, hadCrisis: false, openPromisesCount: 1)
        XCTAssertEqual(promiseBrief?.title, "Commute brief · 1 promise")
    }

    func testAlarmSpecValidatesIdTitleAndDefaultsFocusNonPiercing() {
        let future = Date(timeIntervalSince1970: 2_000_000_000)
        XCTAssertNil(CoachingAlarmSpec(id: "../bad", kind: .morningRitual, title: "Morning", fireDate: future))
        XCTAssertNil(CoachingAlarmSpec(id: "ok-1", kind: .morningRitual, title: "   ", fireDate: future))
        let spec = CoachingAlarmSpec(id: "ritual-1", kind: .morningRitual, title: "Morning stillness", fireDate: future)
        XCTAssertNotNil(spec)
        XCTAssertEqual(spec?.piercesFocus, false)
    }

    func testAlarmSchedulerCapUpdateCancelAndDriverFailure() async throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let driver = SpyAlarmDriver()
        let scheduler = CoachingAlarmScheduler(driver: driver, now: { now })

        let a1 = try XCTUnwrap(CoachingAlarmSpec(id: "a1", kind: .morningRitual, title: "Morning check-in", fireDate: now.addingTimeInterval(600)))
        let a1Updated = try XCTUnwrap(CoachingAlarmSpec(id: "a1", kind: .morningRitual, title: "Morning stillness", fireDate: now.addingTimeInterval(900)))
        let a2 = try XCTUnwrap(CoachingAlarmSpec(id: "a2", kind: .preEventGrounding, title: "Pre-call breath", fireDate: now.addingTimeInterval(1200)))
        let a3 = try XCTUnwrap(CoachingAlarmSpec(id: "a3", kind: .eveningWindDown, title: "Evening wind-down", fireDate: now.addingTimeInterval(1800)))
        let a4 = try XCTUnwrap(CoachingAlarmSpec(id: "a4", kind: .morningRitual, title: "Extra alarm", fireDate: now.addingTimeInterval(2400)))
        let past = try XCTUnwrap(CoachingAlarmSpec(id: "past", kind: .morningRitual, title: "Past", fireDate: now.addingTimeInterval(-60)))

        let flagOff = await scheduler.schedule(a1, playDelightEnabled: false, hadCrisis: false)
        XCTAssertEqual(flagOff, .blockedFlagOff)
        let signedOut = await scheduler.schedule(a1, playDelightEnabled: true, hadCrisis: false)
        XCTAssertEqual(signedOut, .blockedSignedOut)

        await scheduler.useAccount("user-1")
        let pastRes = await scheduler.schedule(past, playDelightEnabled: true, hadCrisis: false)
        XCTAssertEqual(pastRes, .blockedPastDate)

        let r1 = await scheduler.schedule(a1, playDelightEnabled: true, hadCrisis: false)
        let r2 = await scheduler.schedule(a2, playDelightEnabled: true, hadCrisis: false)
        let r3 = await scheduler.schedule(a3, playDelightEnabled: true, hadCrisis: false)
        let r4 = await scheduler.schedule(a4, playDelightEnabled: true, hadCrisis: false)
        XCTAssertEqual(r1, .scheduled(a1))
        XCTAssertEqual(r2, .scheduled(a2))
        XCTAssertEqual(r3, .scheduled(a3))
        XCTAssertEqual(r4, .blockedLimitReached)

        // Updating an existing alarm at 3/3 cap succeeds without exceeding cap.
        let r1Upd = await scheduler.schedule(a1Updated, playDelightEnabled: true, hadCrisis: false)
        XCTAssertEqual(r1Upd, .scheduled(a1Updated))
        XCTAssertEqual(scheduler.scheduledAlarms.count, 3)
        XCTAssertEqual(scheduler.scheduledAlarms.first { $0.id == "a1" }?.title, "Morning stillness")

        // Individual cancel removes only that alarm and notifies driver.
        await scheduler.cancel(id: "a2")
        XCTAssertEqual(scheduler.scheduledAlarms.map(\.id), ["a1", "a3"])
        let cancelled = await driver.cancelledIds
        XCTAssertEqual(cancelled, ["a2"])

        // Throwing driver surfaces `.failed` without mutating state.
        await driver.setShouldThrow(true)
        let failedRes = await scheduler.schedule(a4, playDelightEnabled: true, hadCrisis: false)
        XCTAssertEqual(failedRes, .failed)
        XCTAssertEqual(scheduler.scheduledAlarms.count, 2)
    }

    func testConcurrentSchedulesEnforceCapAndNeverResurrectAfterCrisisOrCancelMidAwait() async throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let driver = SpyAlarmDriver()
        let scheduler = CoachingAlarmScheduler(driver: driver, now: { now })
        await scheduler.useAccount("user-1")

        let a1 = try XCTUnwrap(CoachingAlarmSpec(id: "a1", kind: .morningRitual, title: "One", fireDate: now.addingTimeInterval(600)))
        let a2 = try XCTUnwrap(CoachingAlarmSpec(id: "a2", kind: .preEventGrounding, title: "Two", fireDate: now.addingTimeInterval(1200)))
        let a3 = try XCTUnwrap(CoachingAlarmSpec(id: "a3", kind: .eveningWindDown, title: "Three", fireDate: now.addingTimeInterval(1800)))
        let a4 = try XCTUnwrap(CoachingAlarmSpec(id: "a4", kind: .morningRitual, title: "Four", fireDate: now.addingTimeInterval(2400)))

        // 1. Concurrent schedules racing the 3-alarm cap: 4th must be blocked synchronously before await.
        await driver.enableGate()
        let t1 = Task { await scheduler.schedule(a1, playDelightEnabled: true, hadCrisis: false) }
        let t2 = Task { await scheduler.schedule(a2, playDelightEnabled: true, hadCrisis: false) }
        let t3 = Task { await scheduler.schedule(a3, playDelightEnabled: true, hadCrisis: false) }
        await driver.waitUntilEntered(count: 3)
        let r4 = await scheduler.schedule(a4, playDelightEnabled: true, hadCrisis: false)
        XCTAssertEqual(r4, .blockedLimitReached)
        await driver.releaseGate()
        _ = await (t1.value, t2.value, t3.value)
        XCTAssertEqual(scheduler.scheduledAlarms.count, 3)

        // 2. Updating a2 while cancel(id: "a1") runs mid-await: a1 is removed, a2's update succeeds cleanly without OS/app mismatch.
        await driver.enableGate()
        let a2Update = try XCTUnwrap(CoachingAlarmSpec(id: "a2", kind: .preEventGrounding, title: "Two updated", fireDate: now.addingTimeInterval(1500)))
        let updateTask = Task { await scheduler.schedule(a2Update, playDelightEnabled: true, hadCrisis: false) }
        await driver.waitUntilEntered(count: 4)
        await scheduler.cancel(id: "a1")
        await driver.releaseGate()
        let updateRes = await updateTask.value
        XCTAssertEqual(updateRes, .scheduled(a2Update))
        XCTAssertEqual(scheduler.scheduledAlarms.first { $0.id == "a2" }?.title, "Two updated")
        XCTAssertFalse(scheduler.scheduledAlarms.contains { $0.id == "a1" })

        // 2b. Cancelling a2 while a2's own update is in flight cancels it and notifies the OS driver.
        await driver.enableGate()
        let a2SecondUpdate = try XCTUnwrap(CoachingAlarmSpec(id: "a2", kind: .preEventGrounding, title: "Two stale", fireDate: now.addingTimeInterval(1600)))
        let selfCancelTask = Task { await scheduler.schedule(a2SecondUpdate, playDelightEnabled: true, hadCrisis: false) }
        await driver.waitUntilEntered(count: 5)
        await scheduler.cancel(id: "a2")
        await driver.releaseGate()
        let selfCancelRes = await selfCancelTask.value
        XCTAssertEqual(selfCancelRes, .cancelled)
        XCTAssertFalse(scheduler.scheduledAlarms.contains { $0.id == "a2" })
        let cancelledIds = await driver.cancelledIds
        XCTAssertTrue(cancelledIds.contains("a2"))

        // 3. Crisis mid-await cancels all and prevents resurrection.
        await driver.enableGate()
        let crisisRace = Task { await scheduler.schedule(a4, playDelightEnabled: true, hadCrisis: false) }
        await driver.waitUntilEntered(count: 6)
        let crisisOutcome = await scheduler.schedule(a1, playDelightEnabled: true, hadCrisis: true)
        XCTAssertEqual(crisisOutcome, .blockedCrisis)
        await driver.releaseGate()
        let crisisRaceOutcome = await crisisRace.value
        XCTAssertEqual(crisisRaceOutcome, .cancelled)
        XCTAssertTrue(scheduler.scheduledAlarms.isEmpty)

        // 4. Account switch mid-await does not resurrect user-1's alarm.
        await driver.enableGate()
        let user1Task = Task { await scheduler.schedule(a1, playDelightEnabled: true, hadCrisis: false) }
        await driver.waitUntilEntered(count: 7)
        await scheduler.useAccount("user-2")
        await driver.releaseGate()
        let user1Outcome = await user1Task.value
        XCTAssertEqual(user1Outcome, .cancelled)
        XCTAssertTrue(scheduler.scheduledAlarms.isEmpty)
    }
}
