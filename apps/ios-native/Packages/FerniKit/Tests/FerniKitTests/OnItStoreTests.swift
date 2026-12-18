import Foundation
import XCTest
@testable import FerniKit

@MainActor
final class OnItStoreTests: XCTestCase {
    private final class Server: @unchecked Sendable {
        var status = 200
        var body = ""
        var paths: [String] = []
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

    private func store(_ server: Server) -> OnItStore {
        OnItStore(api: FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            server.paths.append(request.url?.path ?? "")
            return (Data(server.body.utf8), HTTPURLResponse(url: request.url!, statusCode: server.status, httpVersion: nil, headerFields: nil)!)
        })
    }

    private func until(_ condition: @autoclosure () -> Bool) async {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition(), ContinuousClock.now < deadline { try? await Task.sleep(for: .milliseconds(5)) }
    }

    func testHomeCardsFlagDefaultsOffAndReadsInfoPlist() {
        XCTAssertFalse(HomeCardsFlag.isOn(nil))
        XCTAssertFalse(HomeCardsFlag.isOn([:]))
        XCTAssertFalse(HomeCardsFlag.isOn([HomeCardsFlag.infoKey: "NO"]))
        XCTAssertFalse(HomeCardsFlag.isOn([HomeCardsFlag.infoKey: "$(IOS_HOME_CARDS)"]))
        XCTAssertTrue(HomeCardsFlag.isOn([HomeCardsFlag.infoKey: "YES"]))
        XCTAssertTrue(HomeCardsFlag.isOn([HomeCardsFlag.infoKey: true]))
    }

    func testParsesOwnerReportsAndSectionsFromOnItRoute() async {
        let server = Server()
        server.body = """
        {
          "asOf": "2026-12-16T13:00:00Z",
          "sections": [
            {
              "id": "waitingOnYou",
              "title": "Waiting on you",
              "rows": [
                { "id": "follow-up:f1", "section": "waitingOnYou", "personaId": "alex", "line": "Confirm dentist slot", "detail": "Needs your ok" }
              ]
            }
          ],
          "ownerReports": {
            "doneToday": [
              { "key": "r1", "source": "errand", "headline": "Checked pharmacy hours for Maple St", "at": "2026-12-16T10:15:00Z", "told": null }
            ],
            "needsYou": [
              { "key": "r2", "source": "outreach", "headline": "Pick between Tuesday or Thursday at 3pm", "at": "2026-12-16T11:30:00Z", "told": "text" }
            ]
          }
        }
        """
        let onIt = store(server)
        await onIt.refresh()

        XCTAssertEqual(server.paths, ["/api/on-it"])
        XCTAssertEqual(onIt.ownerReports?.doneToday.map(\.headline), ["Checked pharmacy hours for Maple St"])
        XCTAssertEqual(onIt.ownerReports?.needsYou.map(\.headline), ["Pick between Tuesday or Thursday at 3pm"])
        XCTAssertEqual(onIt.sections.map(\.id), ["waitingOnYou"])
        XCTAssertEqual(onIt.sections.first?.rows.first?.line, "Confirm dentist slot")
    }

    func testHeadlineLengthMatchesServerReportLineMax() async {
        let valid300 = String(repeating: "a", count: 300)
        let tooLong301 = String(repeating: "b", count: 301)
        let server = Server()
        server.body = #"{"sections":[],"ownerReports":{"doneToday":[{"key":"k1","source":"errand","headline":"\#(valid300)","at":"2026-12-16T10:00:00Z","told":null},{"key":"k2","source":"errand","headline":"\#(tooLong301)","at":"2026-12-16T10:01:00Z","told":null}],"needsYou":[]}}"#
        let onIt = store(server)
        await onIt.refresh()
        XCTAssertEqual(onIt.ownerReports?.doneToday.map(\.key), ["k1"])
        XCTAssertEqual(onIt.ownerReports?.doneToday.first?.headline.count, 300)
    }

    func testNotFoundErrorOrEmptyClearsSnapshot() async {
        let server = Server()
        server.body = #"{"sections":[],"ownerReports":{"doneToday":[{"key":"k1","source":"errand","headline":"Booked it","at":"2026-12-16T10:00:00Z","told":null}],"needsYou":[]}}"#
        let onIt = store(server)
        await onIt.refresh()
        XCTAssertNotNil(onIt.ownerReports)

        for (status, body) in [(404, ""), (503, ""), (200, "nope"), (200, "{}"), (200, #"{"sections":[],"ownerReports":{"doneToday":[],"needsYou":[]}}"#)] {
            server.status = status
            server.body = body
            await onIt.refresh()
            XCTAssertNil(onIt.current, "expected nil for \(status) \(body)")
            XCTAssertNil(onIt.ownerReports)
        }
    }

    func testStaleResponseArrivingAfterResetIsDropped() async {
        let gate = Gate()
        let body = Data(#"{"sections":[],"ownerReports":{"doneToday":[{"key":"secret","source":"errand","headline":"Person A private report","at":"2026-12-16T10:00:00Z","told":null}],"needsYou":[]}}"#.utf8)
        let onIt = OnItStore(api: FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            await gate.wait()
            return (body, HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        })

        let asPersonA = Task { await onIt.refresh() }
        await until(gate.count == 1)
        onIt.reset() // Person B signed in or Memory Lock turned on
        gate.releaseAll()
        await asPersonA.value

        XCTAssertNil(onIt.current, "Person B must never see Person A's reports")
        XCTAssertNil(onIt.ownerReports)
    }
}
