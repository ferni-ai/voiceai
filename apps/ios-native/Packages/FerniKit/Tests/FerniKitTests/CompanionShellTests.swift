import Foundation
import XCTest
@testable import FerniKit

/// Tests for the Wave 2A 3-surface companion shell flag, policy, and stores (#5380).
@MainActor
final class CompanionShellTests: XCTestCase {
    private final class SpyServer: @unchecked Sendable {
        private let lock = NSLock()
        private var responses: [String: (Int, String)] = [:]
        private var recorded: [(method: String, path: String)] = []

        func set(_ path: String, status: Int = 200, body: String) {
            lock.withLock { responses[path] = (status, body) }
        }
        func handle(_ request: URLRequest) -> (Data, HTTPURLResponse) {
            let path = request.url?.path ?? ""
            let method = request.httpMethod ?? "GET"
            let (status, body) = lock.withLock {
                recorded.append((method, path))
                return responses[path] ?? (404, "")
            }
            return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!)
        }
        var calls: [(method: String, path: String)] { lock.withLock { recorded } }
    }

    private final class Gate: @unchecked Sendable {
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

    func testFlagDefaultsOffAndPolicyHidesShellDuringCallOrCrisis() {
        XCTAssertFalse(CompanionShellFlag.isOn(nil))
        XCTAssertFalse(CompanionShellFlag.isOn([:]))
        XCTAssertFalse(CompanionShellFlag.isOn([CompanionShellFlag.infoKey: "NO"]))
        XCTAssertFalse(CompanionShellFlag.isOn([CompanionShellFlag.infoKey: "$(IOS_COMPANION_SHELL)"]))
        XCTAssertTrue(CompanionShellFlag.isOn([CompanionShellFlag.infoKey: "YES"]))
        XCTAssertTrue(CompanionShellFlag.isOn([CompanionShellFlag.infoKey: true]))

        XCTAssertFalse(CompanionShellPolicy.showsNavigation(shellEnabled: false, inCall: false, hadCrisis: false))
        XCTAssertFalse(CompanionShellPolicy.showsNavigation(shellEnabled: true, inCall: true, hadCrisis: false))
        XCTAssertFalse(CompanionShellPolicy.showsNavigation(shellEnabled: true, inCall: false, hadCrisis: true))
        XCTAssertTrue(CompanionShellPolicy.showsNavigation(shellEnabled: true, inCall: false, hadCrisis: false))

        XCTAssertEqual(
            CompanionShellPolicy.effectiveSurface(selected: .ourStory, shellEnabled: true, inCall: true, hadCrisis: false),
            .theRoom
        )
        XCTAssertEqual(
            CompanionShellPolicy.effectiveSurface(selected: .yourWorld, shellEnabled: true, inCall: false, hadCrisis: true),
            .theRoom
        )
        XCTAssertEqual(
            CompanionShellPolicy.effectiveSurface(selected: .yourWorld, shellEnabled: true, inCall: false, hadCrisis: false),
            .yourWorld
        )

        // Standing decisions D2 & D8: zero "AI" and plain subtitles.
        for surface in CompanionSurface.allCases {
            XCTAssertFalse(surface.title.localizedCaseInsensitiveContains(" ai "))
            XCTAssertFalse(surface.subtitle.localizedCaseInsensitiveContains(" ai "))
            XCTAssertFalse(surface.subtitle.localizedCaseInsensitiveContains("chronicle"))
        }
    }

    func testWorldStoreFetchesOptimisticallyPrependsSkyCheckHandlesErrorsAndDropsStale() async {
        let server = SpyServer()
        server.set("/api/promises", body: #"{"open":[{"id":"p1","kind":"check-in","text":"Follow up on Maple dentist","status":"open","dueAt":"2026-12-17T10:00:00Z","waitingOnYou":true}],"recent":[{"id":"p2","kind":"reminder","text":"Sent hours","status":"done","dueAt":null,"waitingOnYou":false}]}"#)
        server.set("/api/sky-check/history", body: #"{"history":[{"date":"2026-12-16T10:00:00Z","weather":{"primary":"sunny","energy":"high"}}]}"#)
        server.set("/api/sky-check", status: 201, body: #"{"success":true}"#)

        let api = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { server.handle($0) }
        let store = CompanionWorldStore(api: api)
        await store.refresh()

        XCTAssertEqual(store.promisesState, .loaded)
        XCTAssertEqual(store.skyHistoryState, .loaded)
        XCTAssertEqual(store.openPromises.map(\.text), ["Follow up on Maple dentist"])
        XCTAssertEqual(store.openPromises.first?.waitingOnYou, true)
        XCTAssertEqual(store.recentPromises.map(\.id), ["p2"])
        XCTAssertEqual(store.skyHistory.first?.primary, "sunny")

        // Saving a Sky Check optimistically prepends immediately without relying on a cached GET.
        let saved = await store.recordSkyCheck(primary: .partlyCloudy, energy: "medium")
        XCTAssertTrue(saved)
        XCTAssertNil(store.skyCheckError)
        XCTAssertEqual(store.skyHistory.first?.primary, "partly-cloudy")
        XCTAssertEqual(store.skyHistory.first?.energy, "medium")
        XCTAssertTrue(server.calls.contains(where: { $0.method == "POST" && $0.path == "/api/sky-check" }))

        // Failed POST sets inline skyCheckError instead of swallowing silently.
        server.set("/api/sky-check", status: 500, body: #"{"error":"unavailable"}"#)
        let failedSave = await store.recordSkyCheck(primary: .rainy, energy: "low")
        XCTAssertFalse(failedSave)
        XCTAssertNotNil(store.skyCheckError)

        // 404 from /api/promises (PROMISES_PANEL off on server) must NOT show an error state.
        server.set("/api/promises", status: 404, body: #"{"error":"not found"}"#)
        await store.refresh()
        XCTAssertEqual(store.promisesState, .unavailable)
        XCTAssertTrue(store.openPromises.isEmpty)

        // Failed GET (500) sets .failed state rather than pretending empty.
        server.set("/api/promises", status: 500, body: #"{"error":"unavailable"}"#)
        server.set("/api/sky-check/history", status: 500, body: #"{"error":"unavailable"}"#)
        await store.refresh()
        XCTAssertEqual(store.promisesState, .failed)
        XCTAssertEqual(store.skyHistoryState, .failed)

        // Stale-answer race: reset mid-flight drops previous person's world data.
        server.set("/api/promises", body: #"{"open":[{"id":"p9","kind":"check-in","text":"Private note","status":"open","dueAt":null,"waitingOnYou":false}],"recent":[]}"#)
        server.set("/api/sky-check/history", body: #"{"history":[{"date":"2026-12-16T10:00:00Z","weather":{"primary":"sunny","energy":"high"}}]}"#)
        let gate = Gate()
        let gatedAPI = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            await gate.wait()
            return server.handle(request)
        }
        let gatedStore = CompanionWorldStore(api: gatedAPI)
        let pending = Task { await gatedStore.refresh() }
        await until(gate.count == 2)
        gatedStore.reset()
        gate.releaseAll()
        await pending.value
        XCTAssertTrue(gatedStore.openPromises.isEmpty, "Stale promises must be dropped after reset")
        XCTAssertTrue(gatedStore.skyHistory.isEmpty, "Stale sky check history must be dropped after reset")
        XCTAssertEqual(gatedStore.promisesState, .idle)
    }

    func testStoryStoreFetchesHandlesErrorsAndDropsStaleAfterReset() async {
        let server = SpyServer()
        server.set("/api/relationship/progress", body: #"{"stage":"building-trust","progress":64,"requirement":"Keep showing up","metrics":{"totalConversations":18,"currentStreak":4}}"#)
        server.set("/api/conversations", body: #"{"sessions":[{"id":"c1","date":"2026-12-16T09:00:00Z","personaId":"ferni","personaName":"Ferni","duration":12.4,"summary":"Talked through the morning plan","topicsDiscussed":["morning routine","rest"]}]}"#)
        server.set("/api/journal/growth", body: #"{"entries":[{"id":"g1","date":"2026-12-16T09:05:00Z","title":"Showing up more consistently","content":"Checked in four mornings running.","type":"milestone"}]}"#)

        let api = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { server.handle($0) }
        let store = CompanionStoryStore(api: api)
        await store.refresh()

        XCTAssertEqual(store.relationshipState, .loaded)
        XCTAssertEqual(store.conversationsState, .loaded)
        XCTAssertEqual(store.growthState, .loaded)
        XCTAssertEqual(store.chapter?.stageLabel, "Building trust")
        XCTAssertEqual(store.chapter?.progress, 64)
        XCTAssertEqual(store.chapter?.totalConversations, 18)
        XCTAssertEqual(store.conversations.first?.durationMinutes, 12)
        XCTAssertEqual(store.conversations.first?.topics, ["morning routine", "rest"])
        XCTAssertEqual(store.growthEntries.first?.title, "Showing up more consistently")

        // 500/offline must mark failed rather than pretending empty history.
        server.set("/api/conversations", status: 500, body: #"{"error":"unavailable"}"#)
        await store.refresh()
        XCTAssertEqual(store.conversationsState, .failed)

        // Stale-answer race: reset mid-flight drops previous person's story data.
        server.set("/api/conversations", body: #"{"sessions":[{"id":"c1","date":"2026-12-16T09:00:00Z","personaId":"ferni","personaName":"Ferni","duration":12.4,"summary":"Private","topicsDiscussed":[]}]}"#)
        let gate = Gate()
        let gatedAPI = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            await gate.wait()
            return server.handle(request)
        }
        let gatedStore = CompanionStoryStore(api: gatedAPI)
        let pending = Task { await gatedStore.refresh() }
        await until(gate.count == 3)
        gatedStore.reset()
        gate.releaseAll()
        await pending.value

        XCTAssertNil(gatedStore.chapter, "Stale relationship progress must be dropped after reset")
        XCTAssertTrue(gatedStore.conversations.isEmpty, "Stale conversations must be dropped after reset")
        XCTAssertTrue(gatedStore.growthEntries.isEmpty, "Stale growth entries must be dropped after reset")
        XCTAssertEqual(gatedStore.conversationsState, .idle)
    }
}
