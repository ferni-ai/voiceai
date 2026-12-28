import Foundation
import XCTest
@testable import FerniKit

/// Unit tests for `EchoDotsEngine`, `EchoDotsProgressStore`, `PlayArcadeFlag`, and `PlayArcadeStore` (#5383).
@MainActor
final class PlayArcadeTests: XCTestCase {
    private final class MultiGate: @unchecked Sendable {
        private var waiting: [CheckedContinuation<Void, Never>] = []
        private let lock = NSLock()
        var count: Int { lock.withLock { waiting.count } }
        func wait() async {
            await withCheckedContinuation { c in lock.withLock { waiting.append(c) } }
        }
        func releaseAll() {
            let all = lock.withLock { defer { waiting = [] }; return waiting }
            all.forEach { $0.resume() }
        }
    }

    private func until(_ condition: @autoclosure () -> Bool) async {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition(), ContinuousClock.now < deadline { try? await Task.sleep(for: .milliseconds(5)) }
    }

    func testPlayArcadeFlagDefaultsOffAndRejectsPlaceholder() {
        XCTAssertFalse(PlayArcadeFlag.isOn(nil))
        XCTAssertFalse(PlayArcadeFlag.isOn([PlayArcadeFlag.infoKey: "NO"]))
        XCTAssertFalse(PlayArcadeFlag.isOn([PlayArcadeFlag.infoKey: "$(IOS_PLAY_DELIGHT)"]))
        XCTAssertTrue(PlayArcadeFlag.isOn([PlayArcadeFlag.infoKey: "YES"]))
        XCTAssertTrue(PlayArcadeFlag.isOn([PlayArcadeFlag.infoKey: true]))
    }

    func testEchoDotsEngineGrowsOnClearAndRecoversGentlyOnMiss() {
        var engine = EchoDotsEngine(seed: 42)
        XCTAssertEqual(engine.round, 1)
        XCTAssertEqual(engine.sequence.count, EchoDotsEngine.initialLength)

        let firstSeq = engine.sequence
        for idx in 0..<(firstSeq.count - 1) {
            XCTAssertEqual(engine.tap(firstSeq[idx]), .matched(step: idx + 1, total: firstSeq.count))
        }
        XCTAssertEqual(
            engine.tap(firstSeq[firstSeq.count - 1]),
            .roundCleared(nextRound: 2, streak: 1, bestStreak: 1)
        )
        XCTAssertEqual(engine.round, 2)
        XCTAssertEqual(engine.sequence.count, EchoDotsEngine.initialLength + 1)

        let round2Seq = engine.sequence
        let wrong = EchoDotColor.allCases.first { $0 != round2Seq[0] }!
        XCTAssertEqual(engine.tap(wrong), .tryAgain(round: 2))
        XCTAssertEqual(engine.round, 2)
        XCTAssertEqual(engine.streak, 0)
        XCTAssertEqual(engine.bestStreak, 1)
        XCTAssertEqual(engine.sequence, round2Seq)

        engine.startFresh()
        XCTAssertEqual(engine.round, 1)
        XCTAssertEqual(engine.bestStreak, 1)
    }

    func testEchoDotsProgressStorePersistsPerUIDAndForgetsOnSignOut() {
        let suite = "ferni.test.echoDots.\(UUID().uuidString)"
        let store = EchoDotsProgressStore(suiteName: suite)
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        XCTAssertEqual(store.bestStreak(for: "u1"), 0)
        store.recordBest(4, for: "u1")
        store.recordBest(2, for: "u1")
        XCTAssertEqual(store.bestStreak(for: "u1"), 4)
        XCTAssertEqual(store.bestStreak(for: "u2"), 0)

        store.forget(uid: "u1")
        XCTAssertEqual(store.bestStreak(for: "u1"), 0)
    }

    func testPlayArcadeStoreLoadsEndpointsHandlesDuplicatesAndTimestampStats() async {
        final class FakeServer: @unchecked Sendable {
            private let lock = NSLock()
            private var recordedPaths: [String] = []
            var paths: [String] { lock.withLock { recordedPaths } }

            func handle(_ req: URLRequest) -> (Data, URLResponse) {
                let path = req.url?.path ?? ""
                lock.withLock { recordedPaths.append(path) }
                let body: String
                switch path {
                case "/api/games":
                    body = #"{"success":true,"games":[{"id":"name-that-tune","name":"Name That Tune","description":"Guess songs.","category":"music","difficulty":"Medium","duration":"5 min"}]}"#
                case "/api/games/stats":
                    // Firestore serializes playedAt as a Timestamp object; decoding must succeed.
                    body = #"{"success":true,"stats":{"gamesPlayed":7,"totalScore":420,"currentStreak":3,"bestStreak":5,"favoriteGame":"20-questions","lastPlayed":{"_seconds":1765000000,"_nanoseconds":0}}}"#
                case "/api/rituals":
                    // Duplicate ritualId must not crash; latest entry wins.
                    body = #"{"activeRituals":["ferni-sky-check"],"streaks":[{"ritualId":"ferni-sky-check","currentStreak":2,"lastCompletedAt":"2026-12-16T08:00:00Z"},{"ritualId":"ferni-sky-check","currentStreak":4,"lastCompletedAt":"2026-12-17T08:00:00Z"}],"stats":{"totalRitualDays":12,"longestOverallStreak":6}}"#
                case "/api/milestones":
                    body = #"{"success":true,"milestones":[{"id":"first-game","unlockedAt":"2026-12-15T10:00:00Z","celebrated":true}]}"#
                case "/api/rituals/nayan-morning-stillness/complete":
                    body = #"{"success":true,"streak":2}"#
                default:
                    body = "{}"
                }
                let resp = HTTPURLResponse(url: req.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
                return (Data(body.utf8), resp)
            }
        }

        let server = FakeServer()
        let api = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "tok" }) { req in
            server.handle(req)
        }
        let store = PlayArcadeStore(api: api, todayISO: { "2026-12-17" })
        await store.refresh()

        XCTAssertGreaterThanOrEqual(store.games.count, PlayGame.curatedCatalog.count)
        XCTAssertEqual(store.stats.gamesPlayed, 7)
        XCTAssertEqual(store.stats.bestStreak, 5)
        XCTAssertEqual(store.milestones.map(\.id), ["first-game"])
        XCTAssertEqual(store.totalRitualDays, 12)
        XCTAssertEqual(store.longestRitualStreak, 6)

        let sky = store.rituals.first { $0.id == "ferni-sky-check" }
        XCTAssertEqual(sky?.currentStreak, 4)
        XCTAssertEqual(sky?.completedToday, true)

        let invalid = await store.completeRitual(id: "../bad/path")
        XCTAssertFalse(invalid)

        let ok = await store.completeRitual(id: "nayan-morning-stillness")
        XCTAssertTrue(ok)
        let stillness = store.rituals.first { $0.id == "nayan-morning-stillness" }
        XCTAssertEqual(stillness?.completedToday, true)
        XCTAssertEqual(stillness?.currentStreak, 2)
        XCTAssertTrue(server.paths.contains("/api/rituals/nayan-morning-stillness/complete"))

        store.reset()
        XCTAssertEqual(store.stats.gamesPlayed, 0)
        XCTAssertTrue(store.milestones.isEmpty)
        XCTAssertEqual(store.totalRitualDays, 0)
        XCTAssertEqual(store.rituals.first { $0.id == "ferni-sky-check" }?.completedToday, false)
    }

    func testPlayArcadeStoreResetDropsStaleInFlightRefresh() async {
        let gate = MultiGate()
        let api = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "tok" }) { req in
            await gate.wait()
            let body = #"{"success":true,"stats":{"gamesPlayed":99,"totalScore":999,"currentStreak":9,"bestStreak":9}}"#
            let resp = HTTPURLResponse(url: req.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (Data(body.utf8), resp)
        }
        let store = PlayArcadeStore(api: api)
        let task = Task { await store.refresh() }
        await until(gate.count == 4)
        XCTAssertEqual(gate.count, 4, "All four concurrent fetches should be in flight before reset")
        store.reset()
        gate.releaseAll()
        await task.value
        XCTAssertEqual(store.stats.gamesPlayed, 0, "Stale refresh after reset must not repopulate stats")
    }
}
