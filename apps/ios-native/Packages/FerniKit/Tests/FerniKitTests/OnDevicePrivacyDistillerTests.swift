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
        let store = OfflineMemoTriageStore(nowMs: { 1_700_000_000_000 })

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

        // Crisis during capture wipes populated queue.
        XCTAssertNotNil(store.capture(rawText: "Calm walk after work", hadCrisis: false))
        XCTAssertEqual(store.items.count, 1)
        XCTAssertNil(store.capture(rawText: "Another note", hadCrisis: true))
        XCTAssertTrue(store.items.isEmpty)

        // Crisis during drain wipes populated queue and returns empty.
        XCTAssertNotNil(store.capture(rawText: "Morning reflection", hadCrisis: false))
        XCTAssertEqual(store.items.count, 1)
        XCTAssertTrue(store.drainForSync(forUid: "user-b", hadCrisis: true).isEmpty)
        XCTAssertTrue(store.items.isEmpty)
    }
}
