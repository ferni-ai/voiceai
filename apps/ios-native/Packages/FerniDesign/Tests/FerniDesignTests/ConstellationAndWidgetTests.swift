import FerniDesign
import Foundation
import XCTest

final class ConstellationAndWidgetTests: XCTestCase {

    func testConstellationCatalogHasSafeCoordinatesAndZeroAiCopy() {
        XCTAssertEqual(ConstellationPattern.catalog.count, 5)
        let aiPattern = try! NSRegularExpression(pattern: "\\bAI\\b", options: [.caseInsensitive])
        for pattern in ConstellationPattern.catalog {
            XCTAssertGreaterThanOrEqual(pattern.stars.count, 4, "\(pattern.id) needs at least 4 stars")
            let text = "\(pattern.name) \(pattern.subtitle)"
            let range = NSRange(text.startIndex..<text.endIndex, in: text)
            XCTAssertNil(aiPattern.firstMatch(in: text, range: range), "D2 violation in \(pattern.id)")
            for star in pattern.stars {
                XCTAssertTrue((0.08...0.92).contains(star.x))
                XCTAssertTrue((0.10...0.90).contains(star.y))
            }
        }
    }

    func testConstellationEngineTracesSequentiallyAndHintsWithoutResettingProgress() {
        var engine = ConstellationEngine(startingIndex: 0, bestCompleted: 0)
        XCTAssertEqual(engine.currentPattern.id, "sprout")

        XCTAssertEqual(engine.tap(starIndex: 0), .connected(star: 1, total: 4))
        // Out-of-order tap hints star #1 (index 1) without resetting star #0.
        XCTAssertEqual(engine.tap(starIndex: 3), .gentleHint(expectedStar: 1))
        XCTAssertEqual(engine.connectedCount, 1)

        XCTAssertEqual(engine.tap(starIndex: 1), .connected(star: 2, total: 4))
        XCTAssertEqual(engine.tap(starIndex: 2), .connected(star: 3, total: 4))
        let completed = engine.tap(starIndex: 3)
        XCTAssertEqual(
            completed,
            .constellationComplete(
                completedName: "Sprout",
                nextPattern: ConstellationPattern.catalog[1],
                completedCount: 1,
                bestCompleted: 1
            )
        )
        XCTAssertEqual(engine.currentPattern.id, "lantern")
        XCTAssertEqual(engine.connectedCount, 0)
        XCTAssertEqual(engine.bestCompleted, 1)
    }

    func testConstellationProgressStorePersistsHighWaterMarkAndForgetsPerAccount() {
        let suite = "ferni.test.constellation.\(UUID().uuidString)"
        let store = ConstellationProgressStore(suiteName: suite)
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        XCTAssertEqual(store.bestCompleted(for: "u1"), 0)
        store.recordBest(3, for: "u1")
        store.recordBest(1, for: "u1") // never lowers high-water mark
        XCTAssertEqual(store.bestCompleted(for: "u1"), 3)
        XCTAssertEqual(store.bestCompleted(for: "u2"), 0)

        store.forget(uid: "u1")
        XCTAssertEqual(store.bestCompleted(for: "u1"), 0)
    }

    func testRitualStreakSnapshotClampsRollsOverAtMidnightAndFailsClosedInCrisis() {
        let suite = "ferni.test.widget.\(UUID().uuidString)"
        let store = RitualStreakSnapshotStore(suiteName: suite)
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        let clamped = RitualStreakSnapshot(completedTodayCount: 99, totalRituals: 4, bestStreak: -5, dayISO: "2026-12-18")
        XCTAssertEqual(clamped.completedTodayCount, 4)
        XCTAssertEqual(clamped.bestStreak, 0)

        let saved = RitualStreakSnapshot(completedTodayCount: 2, totalRituals: 4, bestStreak: 6, dayISO: "2026-12-18")
        store.save(saved, isCrisis: false)
        let loaded = store.load(todayISO: "2026-12-18")
        XCTAssertEqual(loaded.effectiveCompletedToday(on: "2026-12-18"), 2)
        XCTAssertEqual(loaded.fractionCompleted(on: "2026-12-18"), 0.5, accuracy: 0.001)
        XCTAssertEqual(loaded.bestStreak, 6)

        // Next UTC day automatically resets today's check-in count to 0 while keeping bestStreak.
        XCTAssertEqual(loaded.effectiveCompletedToday(on: "2026-12-19"), 0)
        XCTAssertEqual(loaded.bestStreak, 6)

        // Saving in crisis fails closed and clears stored snapshot.
        store.save(saved, isCrisis: true)
        let afterCrisis = store.load(todayISO: "2026-12-18")
        XCTAssertEqual(afterCrisis.completedTodayCount, 0)
        XCTAssertEqual(afterCrisis.bestStreak, 0)

        let midnight = RitualStreakSnapshot.nextUTCMidnight(after: Date(timeIntervalSince1970: 1_700_000_000))
        XCTAssertEqual(midnight.timeIntervalSince1970, 1_700_006_400, accuracy: 0.001)
        XCTAssertEqual(RitualStreakSnapshot.utcDayString(midnight), "2023-11-15")
    }

    func testConstellationEngineEdgeCasesWrapAroundSkipResetAndOutOfBounds() {
        var engine = ConstellationEngine(startingIndex: ConstellationPattern.catalog.count - 1)
        XCTAssertEqual(engine.currentPattern.id, "harbor")
        XCTAssertEqual(engine.tap(starIndex: -1), .gentleHint(expectedStar: 0))
        XCTAssertEqual(engine.tap(starIndex: 99), .gentleHint(expectedStar: 0))

        XCTAssertEqual(engine.tap(starIndex: 0), .connected(star: 1, total: 7))
        engine.resetCurrent()
        XCTAssertEqual(engine.connectedCount, 0)

        engine.skipToNext()
        XCTAssertEqual(engine.currentPattern.id, "sprout")
    }
}
