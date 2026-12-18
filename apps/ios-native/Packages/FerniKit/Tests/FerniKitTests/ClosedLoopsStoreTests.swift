import Foundation
import XCTest
@testable import FerniKit

@MainActor
final class ClosedLoopsStoreTests: XCTestCase {
    private final class Gate: @unchecked Sendable {
        private let lock = NSLock()
        private var waiting: [CheckedContinuation<Void, Never>] = []
        var count: Int { lock.withLock { waiting.count } }
        func wait() async { await withCheckedContinuation { c in lock.withLock { waiting.append(c) } } }
        func releaseAll() {
            let list = lock.withLock { defer { waiting = [] }; return waiting }
            list.forEach { $0.resume() }
        }
    }

    private final class MockClient: ClosedLoopsClient, @unchecked Sendable {
        private let lock = NSLock()
        var capabilitiesResult: Result<ServerCapabilities, Error> = .success(ServerCapabilities())
        var remindersResult: Result<RemindersResponse, Error> = .success(RemindersResponse(reminders: []))
        var milestonesResult: Result<MilestonesResponse, Error> = .success(MilestonesResponse(milestones: []))
        var createResult: Result<InAppReminder, Error>?
        var updateResult: Result<InAppReminder, Error>?
        var remindersGate: Gate?
        var updateGate: Gate?

        private var _capabilitiesCalls = 0
        private var _remindersCalls: [(status: String?, limit: Int?)] = []
        private var _milestonesCalls = 0
        private var _createdRequests: [CreateInAppReminderRequest] = []
        private var _updatedPatches: [(id: String, patch: UpdateInAppReminderRequest)] = []

        var capabilitiesCalls: Int { lock.withLock { _capabilitiesCalls } }
        var remindersCalls: [(status: String?, limit: Int?)] { lock.withLock { _remindersCalls } }
        var milestonesCalls: Int { lock.withLock { _milestonesCalls } }
        var createdRequests: [CreateInAppReminderRequest] { lock.withLock { _createdRequests } }
        var updatedPatches: [(id: String, patch: UpdateInAppReminderRequest)] { lock.withLock { _updatedPatches } }

        func fetchCapabilities() async throws -> ServerCapabilities {
            lock.withLock { _capabilitiesCalls += 1 }
            return try lock.withLock { capabilitiesResult }.get()
        }

        func fetchReminders(status: String?, limit: Int?) async throws -> RemindersResponse {
            lock.withLock { _remindersCalls.append((status, limit)) }
            if let gate = remindersGate { await gate.wait() }
            return try lock.withLock { remindersResult }.get()
        }

        func createReminder(_ request: CreateInAppReminderRequest) async throws -> InAppReminder {
            lock.withLock { _createdRequests.append(request) }
            if let result = lock.withLock({ createResult }) { return try result.get() }
            return InAppReminder(
                id: "rem_created", message: request.message, scheduledFor: request.scheduledFor,
                timezone: request.timezone, deliveryMethod: request.deliveryMethod, status: "pending"
            )
        }

        func updateReminder(id: String, _ patch: UpdateInAppReminderRequest) async throws -> InAppReminder {
            lock.withLock { _updatedPatches.append((id, patch)) }
            if let gate = updateGate { await gate.wait() }
            if let result = lock.withLock({ updateResult }) { return try result.get() }
            return InAppReminder(id: id, message: "Updated", scheduledFor: "2026-12-20T15:00:00Z", status: patch.status ?? "completed")
        }

        func fetchMilestones() async throws -> MilestonesResponse {
            lock.withLock { _milestonesCalls += 1 }
            return try lock.withLock { milestonesResult }.get()
        }
    }

    private func until(_ condition: @autoclosure () -> Bool) async {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition(), ContinuousClock.now < deadline { try? await Task.sleep(for: .milliseconds(5)) }
    }

    func testCapabilityGatingSkipsEndpointsWhenDisabled() async {
        let client = MockClient()
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        XCTAssertEqual(client.capabilitiesCalls, 1)
        XCTAssertTrue(client.remindersCalls.isEmpty)
        XCTAssertEqual(client.milestonesCalls, 0)
        XCTAssertFalse(store.hasActiveCapabilities)
        XCTAssertTrue(store.isEmpty)
        XCTAssertNil(store.lastError)
    }

    func testCapabilityGatingFetchesOnlyAdvertisedEndpoints() async {
        let client = MockClient()
        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: false))
        client.remindersResult = .success(RemindersResponse(reminders: [
            InAppReminder(id: "r1", message: "Drink water", scheduledFor: "2026-12-20T14:00:00Z"),
        ]))
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        XCTAssertEqual(client.remindersCalls.first?.status, "pending")
        XCTAssertEqual(client.milestonesCalls, 0)
        XCTAssertEqual(store.reminders.map(\.id), ["r1"])

        client.capabilitiesResult = .success(ServerCapabilities(reminders: false, milestones: true))
        client.milestonesResult = .success(MilestonesResponse(milestones: [
            DurableMilestone(id: "first_call", unlockedAt: "2026-12-18T10:00:00Z"),
        ]))
        await store.refresh()

        XCTAssertEqual(client.remindersCalls.count, 1)
        XCTAssertEqual(client.milestonesCalls, 1)
        XCTAssertTrue(store.reminders.isEmpty)
        XCTAssertEqual(store.milestones.map(\.id), ["first_call"])
    }

    func testCapabilities404ClearsStateQuietlyWithoutCallingClosedLoopEndpoints() async {
        let client = MockClient()
        client.capabilitiesResult = .failure(FerniAPIError.status(404))
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        XCTAssertTrue(client.remindersCalls.isEmpty)
        XCTAssertEqual(client.milestonesCalls, 0)
        XCTAssertTrue(store.isEmpty)
        XCTAssertNil(store.lastError)
    }

    func testRefreshLoadsInAppPendingRemindersAndMilestonesSorted() async {
        let client = MockClient()
        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: true))
        client.remindersResult = .success(RemindersResponse(reminders: [
            InAppReminder(id: "r-later", message: "Evening walk", scheduledFor: "2026-12-20T20:00:00Z", deliveryMethod: "in_app", status: "pending"),
            InAppReminder(id: "r-sms", message: "SMS ignored", scheduledFor: "2026-12-20T12:00:00Z", deliveryMethod: "sms", status: "pending"),
            InAppReminder(id: "r-done", message: "Already done", scheduledFor: "2026-12-20T11:00:00Z", deliveryMethod: "in_app", status: "completed"),
            InAppReminder(id: "r-soon", message: "Call mom", scheduledFor: "2026-12-20T15:00:00Z", deliveryMethod: "in_app", status: "pending"),
            InAppReminder(id: "r-blank", message: "   ", scheduledFor: "2026-12-20T13:00:00Z", deliveryMethod: "in_app", status: "pending"),
        ]))
        client.milestonesResult = .success(MilestonesResponse(milestones: [
            DurableMilestone(id: "first_call", unlockedAt: "2026-12-01T10:00:00Z"),
            DurableMilestone(id: "__proto__", unlockedAt: "2026-12-19T10:00:00Z"),
            DurableMilestone(id: "week-together", unlockedAt: "2026-12-15T10:00:00Z"),
        ]))
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        XCTAssertEqual(store.reminders.map(\.id), ["r-soon", "r-later"])
        XCTAssertEqual(store.milestones.map(\.id), ["week-together", "first_call"])
        XCTAssertTrue(store.hasContent)
        XCTAssertFalse(store.isLoading)
    }

    func testCompleteReminderOptimisticallyRemovesAndConfirmsWithServer() async {
        let client = MockClient()
        let gate = Gate()
        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: false))
        client.remindersResult = .success(RemindersResponse(reminders: [
            InAppReminder(id: "r1", message: "Stretch", scheduledFor: "2026-12-20T15:00:00Z"),
            InAppReminder(id: "r2", message: "Journal", scheduledFor: "2026-12-20T18:00:00Z"),
        ]))
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        client.updateGate = gate
        let task = Task { await store.completeReminder(id: "r1") }
        await until(gate.count == 1)
        XCTAssertEqual(store.reminders.map(\.id), ["r2"])

        gate.releaseAll()
        let ok = await task.value
        XCTAssertTrue(ok)
        XCTAssertEqual(client.updatedPatches.first?.patch.status, "completed")
        XCTAssertEqual(store.reminders.map(\.id), ["r2"])
    }

    func testCompleteReminderRollsBackAndRecoversOnFailure() async {
        let client = MockClient()
        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: false))
        client.remindersResult = .success(RemindersResponse(reminders: [
            InAppReminder(id: "r1", message: "Stretch", scheduledFor: "2026-12-20T15:00:00Z"),
            InAppReminder(id: "r2", message: "Journal", scheduledFor: "2026-12-20T18:00:00Z"),
        ]))
        client.updateResult = .failure(FerniAPIError.unreachable)
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        let ok = await store.completeReminder(id: "r1")
        XCTAssertFalse(ok)
        XCTAssertEqual(store.reminders.map(\.id), ["r1", "r2"])
        XCTAssertNotNil(store.lastError)

        client.updateResult = nil
        let recovered = await store.completeReminder(id: "r1")
        XCTAssertTrue(recovered)
        XCTAssertEqual(store.reminders.map(\.id), ["r2"])
        XCTAssertNil(store.lastError)
    }

    func testDismissReminderSendsCancelledAndRollsBackOnError() async {
        let client = MockClient()
        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: false))
        client.remindersResult = .success(RemindersResponse(reminders: [
            InAppReminder(id: "r1", message: "Pick up groceries", scheduledFor: "2026-12-20T15:00:00Z"),
        ]))
        client.updateResult = .failure(FerniAPIError.status(503))
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        let failed = await store.dismissReminder(id: "r1")
        XCTAssertFalse(failed)
        XCTAssertEqual(store.reminders.map(\.id), ["r1"])
        XCTAssertEqual(client.updatedPatches.first?.patch.status, "cancelled")

        client.updateResult = nil
        let dismissed = await store.dismissReminder(id: "r1")
        XCTAssertTrue(dismissed)
        XCTAssertTrue(store.reminders.isEmpty)
        XCTAssertNil(store.lastError)
    }

    func testCreateReminderValidatesAndInsertsServerConfirmedReminder() async {
        let client = MockClient()
        let store = ClosedLoopsStore(client: client)
        await store.refresh()
        let due = Date(timeIntervalSince1970: 1_797_780_000)

        let blocked = await store.createReminder(title: "Water plants", dueAt: due)
        XCTAssertNil(blocked)
        XCTAssertTrue(client.createdRequests.isEmpty)

        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: false))
        await store.refresh()

        let blank = await store.createReminder(title: "   ", dueAt: due)
        XCTAssertNil(blank)
        XCTAssertTrue(client.createdRequests.isEmpty)

        let tz = TimeZone(identifier: "America/New_York")!
        let created = await store.createReminder(title: "  Water plants  ", dueAt: due, timeZone: tz)
        XCTAssertEqual(created?.id, "rem_created")
        XCTAssertEqual(client.createdRequests.first?.deliveryMethod, "in_app")
        XCTAssertEqual(client.createdRequests.first?.timezone, "America/New_York")
        XCTAssertEqual(store.reminders.map(\.id), ["rem_created"])
    }

    func testSignedOutStateClearsDataWithoutError() async {
        let client = MockClient()
        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: true))
        client.remindersResult = .failure(FerniAPIError.notSignedIn)
        client.milestonesResult = .failure(FerniAPIError.notSignedIn)
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        XCTAssertTrue(store.reminders.isEmpty)
        XCTAssertTrue(store.milestones.isEmpty)
        XCTAssertNil(store.lastError)
    }

    func testOfflineRefreshPreservesLoadedItemsAndRecovers() async {
        let client = MockClient()
        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: true))
        client.remindersResult = .success(RemindersResponse(reminders: [
            InAppReminder(id: "r1", message: "Check in with Sam", scheduledFor: "2026-12-20T15:00:00Z"),
        ]))
        client.milestonesResult = .success(MilestonesResponse(milestones: [
            DurableMilestone(id: "first_call", unlockedAt: "2026-12-18T10:00:00Z"),
        ]))
        let store = ClosedLoopsStore(client: client)
        await store.refresh()

        client.capabilitiesResult = .failure(FerniAPIError.unreachable)
        await store.refresh()
        XCTAssertEqual(store.reminders.map(\.id), ["r1"])
        XCTAssertEqual(store.milestones.map(\.id), ["first_call"])
        XCTAssertNotNil(store.lastError)

        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: true))
        await store.refresh()
        XCTAssertNil(store.lastError)
    }

    func testStaleResponseArrivingAfterResetIsDropped() async {
        let client = MockClient()
        let gate = Gate()
        client.capabilitiesResult = .success(ServerCapabilities(reminders: true, milestones: false))
        client.remindersResult = .success(RemindersResponse(reminders: [
            InAppReminder(id: "secret", message: "Person A reminder", scheduledFor: "2026-12-20T15:00:00Z"),
        ]))
        client.remindersGate = gate
        let store = ClosedLoopsStore(client: client)

        let task = Task { await store.refresh() }
        await until(gate.count == 1)
        store.reset()
        gate.releaseAll()
        await task.value

        XCTAssertTrue(store.reminders.isEmpty)
        XCTAssertFalse(store.hasActiveCapabilities)
    }

    func testMilestonePresentationFormatsKnownMetadataAndFallbackTitles() {
        XCTAssertEqual(MilestonePresentation.title(for: DurableMilestone(id: "first_call", unlockedAt: "2026-12-18T10:00:00Z")), "Your first talk")
        XCTAssertEqual(
            MilestonePresentation.title(for: DurableMilestone(id: "custom_moment", unlockedAt: "2026-12-18T10:00:00Z", metadata: ["title": .string("Morning walk ritual")])),
            "Morning walk ritual"
        )
        XCTAssertEqual(MilestonePresentation.title(for: DurableMilestone(id: "first_callback_landed", unlockedAt: "2026-12-18T10:00:00Z")), "First callback landed")
    }
}
