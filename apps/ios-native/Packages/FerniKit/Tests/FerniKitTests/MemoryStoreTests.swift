import Foundation
import XCTest
@testable import FerniKit

/// What Ferni remembers (src/api/routes/memories.ts & learned-facts.ts), seen and forgotten.
@MainActor
final class MemoryStoreTests: XCTestCase {
    private let body = #"""
    {"memories":[
      {"id":"r1","type":"fact","content":"Three morning walks a week","learnedAt":"2026-10-18T15:00:00.000Z","sourceType":"remembered"},
      {"id":"m2","type":"preference","content":" Prefers mornings ","learnedAt":"2026-10-18T14:00:00Z","sourceType":"persona_memory"},
      {"id":"p1","type":"fact","content":"Talks most on weekdays","learnedAt":null,"sourceType":"profile"},
      {"id":"u1","type":"fact","content":"Unattributed note","learnedAt":null},
      {"id":"x1","type":"fact","content":"Derived summary","learnedAt":null,"sourceType":"inferred"},
      {"id":"","type":"fact","content":"no id"},
      {"id":"m3","type":"fact","content":"   "}
    ],"patterns":[],"totalInteractions":4}
    """#

    private final class Server: @unchecked Sendable {
        var deleteStatus = 200
        var requests: [URLRequest] = []
    }

    private func store(_ server: Server) -> MemoryStore {
        let body = Data(body.utf8)
        return MemoryStore(api: FerniAPI(
            baseURL: URL(string: "https://app.example.test")!,
            idToken: { _ in "t" },
            send: { request in
                server.requests.append(request)
                let status = request.httpMethod == "DELETE" ? server.deleteStatus : 200
                return (request.httpMethod == "DELETE" ? Data("{}".utf8) : body,
                        HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!)
            }
        ))
    }

    func testOnlyRealNotesAreShownTrimmedAndForgettableFlagsMatchSourceType() async {
        let memory = store(Server())
        await memory.refresh()
        XCTAssertEqual(memory.load, .loaded)
        XCTAssertEqual(memory.notes.map(\.content), [
            "Three morning walks a week",
            "Prefers mornings",
            "Talks most on weekdays",
            "Unattributed note",
            "Derived summary",
        ])
        XCTAssertEqual(memory.notes.map(\.canForget), [true, true, false, false, false])
    }

    func testTheCardShowsWhatThisCallTaught() async {
        let memory = store(Server())
        await memory.refresh()
        let callStart = ISO8601DateFormatter().date(from: "2026-10-18T14:30:00Z")!
        XCTAssertEqual(memory.learned(since: callStart).map(\.id), ["r1"])
    }

    func testForgettingRememberedNoteRemovesItAndTellsTheServer() async throws {
        let server = Server()
        let memory = store(server)
        await memory.refresh()
        let note = try XCTUnwrap(memory.notes.first { $0.id == "r1" })
        XCTAssertTrue(note.canForget)
        let forgotten = await memory.forget(note)
        XCTAssertTrue(forgotten)
        XCTAssertFalse(memory.notes.contains(note))
        XCTAssertEqual(server.requests.last?.httpMethod, "DELETE")
        XCTAssertEqual(server.requests.last?.url?.path, "/api/cognitive/memories/r1")
    }

    func testForgettingLegacyPersonaMemoryContinuesToWork() async throws {
        let server = Server()
        let memory = store(server)
        await memory.refresh()
        let note = try XCTUnwrap(memory.notes.first { $0.id == "m2" })
        XCTAssertTrue(note.canForget)
        let forgotten = await memory.forget(note)
        XCTAssertTrue(forgotten)
        XCTAssertFalse(memory.notes.contains(note))
        XCTAssertEqual(server.requests.last?.httpMethod, "DELETE")
        XCTAssertEqual(server.requests.last?.url?.path, "/api/cognitive/memories/m2")
    }

    func testIfTheServerRefusesTheNoteComesBack() async throws {
        let server = Server()
        server.deleteStatus = 404
        let memory = store(server)
        await memory.refresh()
        let note = try XCTUnwrap(memory.notes.first { $0.id == "r1" })
        let forgotten = await memory.forget(note)
        XCTAssertFalse(forgotten)
        XCTAssertEqual(memory.notes.first, note)
    }

    func testNonForgettableSourceTypesCantBeForgotten() async throws {
        let server = Server()
        let memory = store(server)
        await memory.refresh()
        for id in ["p1", "u1", "x1"] {
            let note = try XCTUnwrap(memory.notes.first { $0.id == id })
            XCTAssertFalse(note.canForget, "expected \(id) to remain non-forgettable")
            let forgotten = await memory.forget(note)
            XCTAssertFalse(forgotten, "expected forget(\(id)) to be blocked")
            XCTAssertTrue(memory.notes.contains(note))
        }
        XCTAssertFalse(server.requests.contains { $0.httpMethod == "DELETE" })
    }

    /// Security review: A's notes never show for B.
    func testANewPersonSeesNoneOfTheLastOnesNotes() async {
        let memory = store(Server())
        await memory.refresh()
        XCTAssertFalse(memory.notes.isEmpty)
        memory.reset()
        XCTAssertTrue(memory.notes.isEmpty)
        XCTAssertEqual(memory.load, .idle)
    }

    func testSignedOutClearsWhatWasShown() async {
        final class Gate: @unchecked Sendable { var signedIn = true }
        let gate = Gate()
        let body = Data(body.utf8)
        let memory = MemoryStore(api: FerniAPI(
            baseURL: URL(string: "https://app.example.test")!,
            idToken: { _ in gate.signedIn ? "t" : nil },
            send: { request in (body, HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!) }
        ))
        await memory.refresh()
        XCTAssertFalse(memory.notes.isEmpty)
        gate.signedIn = false
        await memory.refresh()
        XCTAssertTrue(memory.notes.isEmpty)
    }
}
