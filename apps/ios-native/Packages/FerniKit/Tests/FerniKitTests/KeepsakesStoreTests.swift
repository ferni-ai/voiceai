import Foundation
import XCTest
@testable import FerniKit

@MainActor
final class KeepsakesStoreTests: XCTestCase {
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

    private func store(_ server: Server) -> KeepsakesStore {
        KeepsakesStore(api: FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            server.paths.append(request.url?.path ?? "")
            return (Data(server.body.utf8), HTTPURLResponse(url: request.url!, statusCode: server.status, httpVersion: nil, headerFields: nil)!)
        })
    }

    private func until(_ condition: @autoclosure () -> Bool) async {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition(), ContinuousClock.now < deadline { try? await Task.sleep(for: .milliseconds(5)) }
    }

    func testParsesShiftedCardsAndBecomingLetters() async {
        let server = Server()
        server.body = """
        {
          "cards": [
            {
              "sessionId": "sess-01",
              "dateIso": "2026-12-16",
              "title": "Quiet mornings",
              "whatWeNamed": "The rush before 9am",
              "whatShifted": "Leaving fifteen minutes open before opening mail",
              "oneTinyStep": "Put the kettle on before touching the phone"
            }
          ],
          "letters": [
            {
              "userId": "u-demo",
              "monthLabel": "December 2026",
              "title": "Who you are becoming",
              "paragraphs": ["You stopped apologizing for taking a breath."],
              "evidenceCount": 4
            }
          ]
        }
        """
        let keepsakes = store(server)
        await keepsakes.refresh()

        XCTAssertEqual(server.paths, ["/api/keepsakes"])
        XCTAssertEqual(keepsakes.payload?.cards.count, 1)
        XCTAssertEqual(keepsakes.payload?.cards.first?.title, "Quiet mornings")
        XCTAssertEqual(keepsakes.payload?.cards.first?.oneTinyStep, "Put the kettle on before touching the phone")
        XCTAssertEqual(keepsakes.payload?.letters.count, 1)
        XCTAssertEqual(keepsakes.payload?.letters.first?.monthLabel, "December 2026")
    }

    func testNotFoundMalformedOrEmptyClearsPayload() async {
        let server = Server()
        server.body = #"{"cards":[{"sessionId":"s1","dateIso":"2026-12-16","title":"T","whatWeNamed":"N","whatShifted":"S","oneTinyStep":null}],"letters":[]}"#
        let keepsakes = store(server)
        await keepsakes.refresh()
        XCTAssertNotNil(keepsakes.payload)

        for (status, body) in [(404, ""), (500, ""), (200, "bad"), (200, "{}"), (200, #"{"cards":[],"letters":[]}"#)] {
            server.status = status
            server.body = body
            await keepsakes.refresh()
            XCTAssertNil(keepsakes.payload, "expected nil for \(status) \(body)")
        }
    }

    func testStaleResponseArrivingAfterResetIsDropped() async {
        let gate = Gate()
        let body = Data(#"{"cards":[{"sessionId":"priv","dateIso":"2026-12-16","title":"Private","whatWeNamed":"A","whatShifted":"B","oneTinyStep":null}],"letters":[]}"#.utf8)
        let keepsakes = KeepsakesStore(api: FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            await gate.wait()
            return (body, HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        })

        let asPersonA = Task { await keepsakes.refresh() }
        await until(gate.count == 1)
        keepsakes.reset()
        gate.releaseAll()
        await asPersonA.value

        XCTAssertNil(keepsakes.payload, "Person B must never see Person A's keepsakes")
    }
}
