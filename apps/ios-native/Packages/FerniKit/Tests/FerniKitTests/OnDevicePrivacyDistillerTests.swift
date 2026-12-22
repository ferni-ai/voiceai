import Foundation
import XCTest
@testable import FerniKit

@MainActor
final class OnDevicePrivacyDistillerTests: XCTestCase {
    func testRedactsEmailsPhonesExtensionsUrlsAndCurrencyOrdering() {
        let distiller = DeterministicOnDeviceDistiller()
        let raw = "Email maya.lin@example.com or call (555) 014-8821 x123, +44 20 7946 0958 ext. 402, or 5550199 about Https://example.com/offer and WWW.EXAMPLE.COM/x for $123456.78 and USD 15,000."
        let envelope = distiller.distill(rawText: raw, id: "e1", nowMs: 1_700_000_000_000)

        XCTAssertNotNil(envelope)
        let fullRedacted = DeterministicOnDeviceDistiller.redactPII(raw)
        XCTAssertFalse(fullRedacted.contains("maya.lin@example.com"))
        XCTAssertFalse(fullRedacted.contains("014-8821"))
        XCTAssertFalse(fullRedacted.contains("x123"))
        XCTAssertFalse(fullRedacted.contains("ext. 402"))
        XCTAssertFalse(fullRedacted.contains("5550199"))
        XCTAssertFalse(fullRedacted.contains("([number]"))
        XCTAssertFalse(fullRedacted.lowercased().contains("example.com"))
        XCTAssertFalse(fullRedacted.contains("123456.78"))
        XCTAssertFalse(fullRedacted.contains("15,000"))
        XCTAssertFalse(fullRedacted.contains("$[number]"))
        XCTAssertTrue(fullRedacted.contains("[email]"))
        XCTAssertTrue(fullRedacted.contains("[number]"))
        XCTAssertTrue(fullRedacted.contains("[link]"))
        XCTAssertTrue(fullRedacted.contains("[amount]"))
    }

    func testWholeWordClassificationNeverMatchesSubstrings() {
        let distiller = DeterministicOnDeviceDistiller()
        // "orchard" contains "hard", "caller" contains "call", "forest" contains "rest": none should match whole-word triggers.
        let benign = distiller.distill(rawText: "Walking past the quiet orchard and forest path.", id: "e2", nowMs: 1)
        XCTAssertEqual(benign?.kind, .reflection)

        let rehearsal = distiller.distill(rawText: "Need to rehearse a boundary conversation before Friday.", id: "e3", nowMs: 2)
        XCTAssertEqual(rehearsal?.kind, .rehearsal)
        XCTAssertTrue(rehearsal?.topicTags.contains("relationships") == true)

        let promise = distiller.distill(rawText: "I promise to send the project deadline update tomorrow.", id: "e4", nowMs: 3)
        XCTAssertEqual(promise?.kind, .promise)
        XCTAssertTrue(promise?.topicTags.contains("work") == true)

        let energy = distiller.distill(rawText: "Exhausted after poor sleep and feeling stressed today.", id: "e5", nowMs: 4)
        XCTAssertEqual(energy?.kind, .energy)
        XCTAssertEqual(energy?.valence, .stretched)
        XCTAssertTrue(energy?.topicTags.contains("health") == true)
    }

    func testBlankInputReturnsNil() {
        let distiller = DeterministicOnDeviceDistiller()
        XCTAssertNil(distiller.distill(rawText: "   \n\t  ", id: "blank", nowMs: 0))
    }

    func testFocusPostureSuppressesPlayfulCuesInWorkSleepQuietAndPersistsQuietOnCrisis() {
        XCTAssertTrue(FerniFocusPosture.personal.allowsPlayfulCues)
        XCTAssertFalse(FerniFocusPosture.work.allowsPlayfulCues)
        XCTAssertFalse(FerniFocusPosture.sleep.allowsPlayfulCues)
        XCTAssertFalse(FerniFocusPosture.quiet.allowsPlayfulCues)
        XCTAssertEqual(FerniFocusPosture.personal.effective(hadCrisis: true), .quiet)

        let suite = "ferni.test.focus.\(UUID().uuidString)"
        let store = FocusFilterPostureStore(suiteName: suite)
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        store.save(.work, hadCrisis: false)
        XCTAssertEqual(store.load(hadCrisis: false), .work)
        XCTAssertEqual(store.load(hadCrisis: true), .quiet)

        store.save(.work, hadCrisis: true)
        XCTAssertEqual(store.load(hadCrisis: false), .quiet)

        store.clear()
        XCTAssertEqual(store.load(hadCrisis: false), .personal)
    }

    func testOfflineTriageQueueEnforcesUidIsolationDrainAndCrisisWipe() {
        let suite = "ferni.test.triage.\(UUID().uuidString)"
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }
        let store = OfflineMemoTriageStore(nowMs: { 1_700_000_000_000 }, suiteName: suite)

        // Signed out (uid == nil): must fail closed.
        XCTAssertNil(store.capture(rawText: "Signed out thought", hadCrisis: false))
        XCTAssertTrue(store.items.isEmpty)
        XCTAssertTrue(store.drainForSync(forUid: nil, hadCrisis: false).isEmpty)

        // Bounded queue for user-a.
        store.useAccount("user-a")
        for i in 1...30 {
            store.capture(rawText: "Promise to follow up on item \(i) tomorrow", hadCrisis: false)
        }
        XCTAssertEqual(store.items.count, OfflineMemoTriageStore.maxQueuedItems)
        XCTAssertTrue(store.items.last?.redactedSnippet.contains("30") == true)

        // Mismatched uid cannot drain user-a's items.
        XCTAssertTrue(store.drainForSync(forUid: "user-b", hadCrisis: false).isEmpty)
        XCTAssertEqual(store.items.count, OfflineMemoTriageStore.maxQueuedItems)

        // Matching uid drains and empties queue.
        let drained = store.drainForSync(forUid: "user-a", hadCrisis: false)
        XCTAssertEqual(drained.count, OfflineMemoTriageStore.maxQueuedItems)
        XCTAssertTrue(store.items.isEmpty)

        // Account switch wipes queue cleanly.
        XCTAssertNotNil(store.capture(rawText: "Note for user-a", hadCrisis: false))
        store.useAccount("user-b")
        XCTAssertTrue(store.items.isEmpty)

        // Crisis during capture wipes populated queue and clears active account binding.
        XCTAssertNotNil(store.capture(rawText: "Calm walk after work", hadCrisis: false))
        XCTAssertEqual(store.items.count, 1)
        XCTAssertNil(store.capture(rawText: "Another note", hadCrisis: true))
        XCTAssertTrue(store.items.isEmpty)
        XCTAssertNil(store.activeUid)

        // Crisis during drain wipes populated queue and returns empty.
        store.useAccount("user-b")
        XCTAssertNotNil(store.capture(rawText: "Morning reflection", hadCrisis: false))
        XCTAssertEqual(store.items.count, 1)
        XCTAssertTrue(store.drainForSync(forUid: "user-b", hadCrisis: true).isEmpty)
        XCTAssertTrue(store.items.isEmpty)
        XCTAssertNil(store.activeUid)
    }

    func testFocusPostureChangesRuntimePlayfulCueGateAndReplyStyle() {
        let suite = "ferni.test.focus.runtime.\(UUID().uuidString)"
        let store = FocusFilterPostureStore(suiteName: suite)
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        // Personal posture allows playful cues and uses warm full replies.
        store.save(.personal, hadCrisis: false)
        XCTAssertTrue(store.playfulCuesAllowed(playDelightEnabled: true, hadCrisis: false))
        XCTAssertFalse(store.playfulCuesAllowed(playDelightEnabled: false, hadCrisis: false))
        let personalRitual = PlayRitualIntentRouter.ritualCompletedDialog(title: "Sky Check", streak: 5, posture: store.load(hadCrisis: false))
        let personalGame = PlayRitualIntentRouter.gameReadyDialog(name: "20 Questions", alreadyLive: false, posture: store.load(hadCrisis: false))
        let personalCapture = PlayRitualIntentRouter.capturedThoughtDialog(kind: .promise, posture: store.load(hadCrisis: false))
        XCTAssertEqual(personalRitual, "Sky Check is logged. That's 5 days in a row.")
        XCTAssertEqual(personalGame, "Opening Ferni so you can play 20 Questions together.")
        XCTAssertEqual(personalCapture, "Saved locally as a private promise.")

        // Work / Sleep / Quiet postures suppress playful cues and switch to brief replies.
        for briefPosture in [FerniFocusPosture.work, .sleep, .quiet] {
            store.save(briefPosture, hadCrisis: false)
            XCTAssertFalse(store.playfulCuesAllowed(playDelightEnabled: true, hadCrisis: false))
            let loaded = store.load(hadCrisis: false)
            XCTAssertTrue(loaded.prefersBriefReplies)
            let briefRitual = PlayRitualIntentRouter.ritualCompletedDialog(title: "Sky Check", streak: 5, posture: loaded)
            let briefGame = PlayRitualIntentRouter.gameReadyDialog(name: "20 Questions", alreadyLive: false, posture: loaded)
            let briefCapture = PlayRitualIntentRouter.capturedThoughtDialog(kind: .promise, posture: loaded)
            XCTAssertNotEqual(briefRitual, personalRitual)
            XCTAssertLessThan(briefRitual.count, personalRitual.count)
            XCTAssertNotEqual(briefGame, personalGame)
            XCTAssertLessThan(briefGame.count, personalGame.count)
            XCTAssertNotEqual(briefCapture, personalCapture)
            XCTAssertLessThan(briefCapture.count, personalCapture.count)
        }

        // Crisis overrides personal posture to suppress playful cues and stay brief.
        store.save(.personal, hadCrisis: false)
        XCTAssertFalse(store.playfulCuesAllowed(playDelightEnabled: true, hadCrisis: true))
        XCTAssertEqual(store.load(hadCrisis: true), .quiet)
    }

    func testOfflineTriagePersistsPerAccountAcrossRestartAndWipesOnDrainForgetAndCrisis() {
        let suite = "ferni.test.triage.persist.\(UUID().uuidString)"
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        let first = OfflineMemoTriageStore(nowMs: { 1_700_000_000_000 }, suiteName: suite)
        first.useAccount("user-a")
        XCTAssertNotNil(first.capture(rawText: "Promise to email boss@example.com tomorrow", hadCrisis: false))
        first.useAccount("user-b")
        XCTAssertTrue(first.items.isEmpty)
        XCTAssertNotNil(first.capture(rawText: "Calm walk after work", hadCrisis: false))

        // Simulate process restart with brand-new store pointing at the same UserDefaults suite.
        let restarted = OfflineMemoTriageStore(nowMs: { 1_700_000_000_000 }, suiteName: suite)
        restarted.useAccount("user-a")
        XCTAssertEqual(restarted.items.count, 1)
        XCTAssertEqual(restarted.items.first?.kind, .promise)
        XCTAssertFalse(restarted.items.first?.redactedSnippet.contains("boss@example.com") ?? true)

        // Drain consumes items and clears persisted storage for user-a.
        let drained = restarted.drainForSync(forUid: "user-a", hadCrisis: false)
        XCTAssertEqual(drained.count, 1)
        let afterDrain = OfflineMemoTriageStore(suiteName: suite)
        afterDrain.useAccount("user-a")
        XCTAssertTrue(afterDrain.items.isEmpty)

        // user-b's persisted item remained isolated until forget (sign-out) wipes it.
        afterDrain.useAccount("user-b")
        XCTAssertEqual(afterDrain.items.count, 1)
        afterDrain.forget(uid: "user-b")
        let afterForget = OfflineMemoTriageStore(suiteName: suite)
        afterForget.useAccount("user-b")
        XCTAssertTrue(afterForget.items.isEmpty)

        // Crisis wipes persisted items too.
        afterForget.useAccount("user-c")
        XCTAssertNotNil(afterForget.capture(rawText: "Evening reflection", hadCrisis: false))
        XCTAssertNil(afterForget.capture(rawText: "Blocked", hadCrisis: true))
        let afterCrisis = OfflineMemoTriageStore(suiteName: suite)
        afterCrisis.useAccount("user-c")
        XCTAssertTrue(afterCrisis.items.isEmpty)
    }

    func testCrisisWipeAfterColdRestartClearsPersistedDataEvenWhenActiveUidIsNil() {
        let suite = "ferni.test.triage.coldcrisis.\(UUID().uuidString)"
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        // Capture thoughts for two accounts before cold restart.
        let beforeRestart = OfflineMemoTriageStore(nowMs: { 1_700_000_000_000 }, suiteName: suite)
        beforeRestart.useAccount("user-c")
        XCTAssertNotNil(beforeRestart.capture(rawText: "Evening reflection for user-c", hadCrisis: false))
        beforeRestart.useAccount("user-d")
        XCTAssertNotNil(beforeRestart.capture(rawText: "Promise to follow up for user-d", hadCrisis: false))

        // Cold restart: fresh store with activeUid == nil receives crisis capture.
        let coldStore = OfflineMemoTriageStore(suiteName: suite)
        XCTAssertNil(coldStore.activeUid)
        XCTAssertNil(coldStore.capture(rawText: "Should wipe all persisted", hadCrisis: true))
        XCTAssertNil(coldStore.activeUid)
        XCTAssertTrue(coldStore.items.isEmpty)

        // Third store checks both accounts: persisted data must be completely gone.
        let verifyAfterCapture = OfflineMemoTriageStore(suiteName: suite)
        verifyAfterCapture.useAccount("user-c")
        XCTAssertTrue(verifyAfterCapture.items.isEmpty)
        verifyAfterCapture.useAccount("user-d")
        XCTAssertTrue(verifyAfterCapture.items.isEmpty)

        // Also verify direct wipeAllPersisted() after cold restart with activeUid == nil.
        verifyAfterCapture.useAccount("user-c")
        XCTAssertNotNil(verifyAfterCapture.capture(rawText: "Another private thought", hadCrisis: false))

        let coldStoreForWipe = OfflineMemoTriageStore(suiteName: suite)
        XCTAssertNil(coldStoreForWipe.activeUid)
        coldStoreForWipe.wipeAllPersisted()

        let verifyAfterWipe = OfflineMemoTriageStore(suiteName: suite)
        verifyAfterWipe.useAccount("user-c")
        XCTAssertTrue(verifyAfterWipe.items.isEmpty)
    }
}
