import Foundation
import LocalAuthentication
import XCTest
@testable import FerniKit

@MainActor
final class MemoryLockTests: XCTestCase {
    final class Owner: DeviceOwnerCheck, @unchecked Sendable {
        var answer = true
        var availableMethod: String? = "Face ID"
        var asked: [String] = []
        func method() -> String? { availableMethod }
        func confirm(reason: String) async -> Bool { asked.append(reason); return answer }
    }

    private let defaults = UserDefaults(suiteName: "memory-lock-\(UUID().uuidString)")!

    func testOffByDefault() {
        let lock = MemoryLock(defaults: defaults, check: Owner())
        XCTAssertFalse(lock.isEnabled)
        XCTAssertFalse(lock.isLocked)
    }

    func testTurningItOnNeedsTheOwnerAndLastsAcrossLaunches() async {
        let owner = Owner()
        owner.answer = false
        let lock = MemoryLock(defaults: defaults, check: owner)
        let refused = await lock.setEnabled(true)
        XCTAssertFalse(refused)
        XCTAssertFalse(lock.isEnabled, "not without the owner")

        owner.answer = true
        let accepted = await lock.setEnabled(true)
        XCTAssertTrue(accepted)
        XCTAssertFalse(lock.isLocked, "open right after you proved it's you")

        let relaunched = MemoryLock(defaults: defaults, check: owner)
        XCTAssertTrue(relaunched.isLocked, "locked on the next launch")
    }

    func testItLocksAgainWhenTheAppLeaves() async {
        let owner = Owner()
        let lock = MemoryLock(defaults: defaults, check: owner)
        await lock.setEnabled(true)
        lock.lock()
        XCTAssertTrue(lock.isLocked)
        owner.answer = false
        let failed = await lock.unlock()
        XCTAssertFalse(failed)
        XCTAssertTrue(lock.isLocked)
        owner.answer = true
        let opened = await lock.unlock()
        XCTAssertTrue(opened)
        XCTAssertFalse(lock.isLocked)
    }

    func testTurningItOffNeedsTheOwnerToo() async {
        let owner = Owner()
        let lock = MemoryLock(defaults: defaults, check: owner)
        await lock.setEnabled(true)
        owner.answer = false
        let refused = await lock.setEnabled(false)
        XCTAssertFalse(refused)
        XCTAssertTrue(lock.isEnabled, "someone holding the unlocked phone can't just switch it off")
        XCTAssertEqual(owner.asked.count, 2)
    }

    func testANewPersonStartsWithoutTheLock() async {
        let lock = MemoryLock(defaults: defaults, check: Owner())
        await lock.setEnabled(true)
        lock.reset()
        XCTAssertFalse(MemoryLock(defaults: defaults, check: Owner()).isEnabled)
    }

    /// #2868 item 29: removing the phone's passcode must never lock the person out of their memories.
    func testRemovingDevicePasscodeFallsBackUnlockedAndAllowsDisabling() async {
        let owner = Owner()
        let lock = MemoryLock(defaults: defaults, check: owner)
        await lock.setEnabled(true)
        lock.lock()
        XCTAssertTrue(lock.isLocked)

        owner.availableMethod = nil
        owner.answer = false
        XCTAssertFalse(lock.isLocked, "must not lock out when device passcode was removed")

        let turnedOff = await lock.setEnabled(false)
        XCTAssertTrue(turnedOff)
        XCTAssertFalse(lock.isEnabled)
    }

    /// #2868 item 29 (#5693 F1): opening memories while device passcode is removed must not
    /// permanently turn the lock off — restoring a passcode re-engages the lock.
    func testUnlockWithoutPasscodePreservesEnabledWhenPasscodeIsRestored() async {
        let owner = Owner()
        let lock = MemoryLock(defaults: defaults, check: owner)
        await lock.setEnabled(true)
        lock.lock()
        XCTAssertTrue(lock.isLocked)

        owner.availableMethod = nil
        owner.answer = false
        let opened = await lock.unlock()
        XCTAssertTrue(opened)
        XCTAssertTrue(lock.isEnabled, "unlock() must not disable the lock permanently")

        owner.availableMethod = "Face ID"
        lock.lock()
        XCTAssertTrue(lock.isLocked, "restoring a passcode must re-engage the lock")
    }

    /// #2868 item 32: pin `.deviceOwnerAuthentication` so biometrics-only regression fails CI.
    func testLocalOwnerCheckPinsDeviceOwnerAuthenticationWithPasscodeFallback() {
        XCTAssertEqual(LocalOwnerCheck.policy, .deviceOwnerAuthentication)
    }
}
