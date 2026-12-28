import Foundation
import XCTest
@testable import FerniKit

/// Verifies `FerniAPI` parity for `/api/capabilities`, `/api/milestones`, and `/api/reminders`
/// using a real `URLSession` backed by a mock `URLProtocol`.
final class FerniAPIClosedLoopsTests: XCTestCase {

    private struct CapturedRequest: Sendable {
        let method: String
        let url: URL
        let headers: [String: String]
        let body: Data?
    }

    private final class StubStore: @unchecked Sendable {
        private let lock = NSLock()
        private var responses: [(Int, Data)] = []
        private var captured: [CapturedRequest] = []

        func reset(responses: [(Int, String)]) {
            lock.withLock {
                self.responses = responses.map { ($0.0, Data($0.1.utf8)) }
                self.captured = []
            }
        }

        func recordAndRespond(_ request: CapturedRequest) -> (Int, Data) {
            lock.withLock {
                captured.append(request)
                if responses.isEmpty { return (200, Data("{}".utf8)) }
                return responses.removeFirst()
            }
        }

        var requests: [CapturedRequest] {
            lock.withLock { captured }
        }
    }

    private final class MockURLProtocol: URLProtocol {
        static let store = StubStore()

        override class func canInit(with request: URLRequest) -> Bool { true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

        override func startLoading() {
            guard let url = request.url else {
                client?.urlProtocol(self, didFailWithError: URLError(.badURL))
                return
            }
            let body = request.httpBody ?? Self.readStream(request.httpBodyStream)
            let captured = CapturedRequest(
                method: request.httpMethod ?? "GET",
                url: url,
                headers: request.allHTTPHeaderFields ?? [:],
                body: body
            )
            let (status, data) = Self.store.recordAndRespond(captured)
            let response = HTTPURLResponse(
                url: url,
                statusCode: status,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "application/json"]
            )!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        }

        override func stopLoading() {}

        private static func readStream(_ stream: InputStream?) -> Data? {
            guard let stream else { return nil }
            stream.open()
            defer { stream.close() }
            var data = Data()
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let count = stream.read(&buffer, maxLength: buffer.count)
                if count > 0 { data.append(buffer, count: count) } else { break }
            }
            return data.isEmpty ? nil : data
        }
    }

    private func makeAPI(
        responses: [(Int, String)],
        token: String? = "firebase-token-1",
        refreshedToken: String? = "firebase-token-2"
    ) -> FerniAPI {
        MockURLProtocol.store.reset(responses: responses)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [MockURLProtocol.self]
        let session = URLSession(configuration: config)
        return FerniAPI(
            baseURL: URL(string: "https://app.example.test")!,
            idToken: { force in force ? refreshedToken : token },
            send: { try await session.data(for: $0) }
        )
    }

    // MARK: - Capabilities

    func testFetchCapabilitiesDecodesFlagsAndWorksSignedOut() async throws {
        let json = #"{"success":true,"promisesPanel":true,"memoryView":true,"reminders":true,"milestones":true}"#
        let api = makeAPI(responses: [(200, json)], token: nil)

        let caps = try await api.fetchCapabilities()
        XCTAssertEqual(
            caps,
            ServerCapabilities(promisesPanel: true, memoryView: true, reminders: true, milestones: true)
        )

        let req = try XCTUnwrap(MockURLProtocol.store.requests.first)
        XCTAssertEqual(req.method, "GET")
        XCTAssertEqual(req.url.path, "/api/capabilities")
        XCTAssertNil(req.headers["Authorization"])
    }

    func testServerCapabilitiesDefaultsMissingFlagsToFalse() throws {
        let decoded = try JSONDecoder().decode(ServerCapabilities.self, from: Data(#"{"success":true,"reminders":true}"#.utf8))
        XCTAssertEqual(
            decoded,
            ServerCapabilities(promisesPanel: false, memoryView: false, reminders: true, milestones: false)
        )
    }

    // MARK: - Durable Milestones

    func testMilestonesListUpsertAndSyncClosedLoop() async throws {
        let listJSON = #"{"success":true,"milestones":[{"id":"first_call","unlockedAt":"2026-01-10T12:00:00.000Z","celebrated":true,"progress":3,"metadata":{"source":"ios","streak":2,"verified":true},"updatedAt":"2026-01-10T12:00:00.000Z"}],"count":1}"#
        let upsertJSON = #"{"success":true,"milestone":{"id":"first_call","unlockedAt":"2026-01-10T12:00:00.000Z","celebrated":true,"progress":5,"metadata":{"source":"ios"},"updatedAt":"2026-01-11T08:00:00.000Z"}}"#
        let syncJSON = #"{"success":true,"milestones":[{"id":"first_call","unlockedAt":"2026-01-10T12:00:00.000Z","celebrated":true,"progress":5,"updatedAt":"2026-01-11T08:00:00.000Z"}],"synced":1,"count":1}"#

        let api = makeAPI(responses: [(200, listJSON), (200, upsertJSON), (200, syncJSON)])

        let listed = try await api.fetchMilestones()
        XCTAssertTrue(listed.success)
        XCTAssertEqual(listed.count, 1)
        XCTAssertEqual(listed.milestones.first?.id, "first_call")
        XCTAssertEqual(listed.milestones.first?.metadata?["source"], .string("ios"))
        XCTAssertEqual(listed.milestones.first?.metadata?["streak"], .number(2))
        XCTAssertEqual(listed.milestones.first?.metadata?["verified"], .bool(true))

        let milestone = DurableMilestone(
            id: "first_call",
            unlockedAt: "2026-01-10T12:00:00.000Z",
            celebrated: true,
            progress: 5,
            metadata: ["source": .string("ios")]
        )
        let saved = try await api.upsertMilestone(milestone)
        XCTAssertEqual(saved.progress, 5)

        let synced = try await api.syncMilestones(MilestoneSyncPayload(milestones: [milestone]))
        XCTAssertEqual(synced.synced, 1)
        XCTAssertEqual(synced.count, 1)

        let requests = MockURLProtocol.store.requests
        XCTAssertEqual(requests.count, 3)

        XCTAssertEqual(requests[0].method, "GET")
        XCTAssertEqual(requests[0].url.path, "/api/milestones")
        XCTAssertEqual(requests[0].headers["Authorization"], "Bearer firebase-token-1")

        XCTAssertEqual(requests[1].method, "PUT")
        XCTAssertEqual(requests[1].url.path, "/api/milestones/first_call")
        XCTAssertEqual(requests[1].headers["Authorization"], "Bearer firebase-token-1")
        XCTAssertEqual(requests[1].headers["Content-Type"], "application/json")
        let upsertBody = try JSONDecoder().decode(DurableMilestone.self, from: try XCTUnwrap(requests[1].body))
        XCTAssertEqual(upsertBody, milestone)

        XCTAssertEqual(requests[2].method, "POST")
        XCTAssertEqual(requests[2].url.path, "/api/milestones/sync")
        XCTAssertEqual(requests[2].headers["Authorization"], "Bearer firebase-token-1")
        let syncBody = try JSONDecoder().decode(MilestoneSyncPayload.self, from: try XCTUnwrap(requests[2].body))
        XCTAssertEqual(syncBody, MilestoneSyncPayload(milestones: [milestone]))
    }

    func testInvalidMilestoneIDsAreRejectedBeforeSending() async {
        let api = makeAPI(responses: [])
        for badID in ["__proto__", "constructor", "prototype", "sync", "../escape", ""] {
            let bad = DurableMilestone(id: badID, unlockedAt: "2026-01-10T12:00:00.000Z")
            do {
                _ = try await api.upsertMilestone(bad)
                XCTFail("Expected 400 for bad milestone id \(badID)")
            } catch {
                XCTAssertEqual(error as? FerniAPIError, .status(400), "badID=\(badID)")
            }
        }
        XCTAssertTrue(MockURLProtocol.store.requests.isEmpty)
    }

    // MARK: - In-App Reminders

    func testRemindersCreateListAndPatchClosedLoop() async throws {
        let createJSON = #"{"success":true,"reminder":{"id":"reminder_1","userId":"u1","message":"Stretch and breathe","scheduledFor":"2026-06-15T18:00:00.000Z","timezone":"America/New_York","deliveryMethod":"in_app","deliveryAddress":"","status":"pending","attempts":0,"createdAt":"2026-06-15T12:00:00.000Z","createdBy":"web"}}"#
        let listJSON = #"{"success":true,"reminders":[{"id":"reminder_1","userId":"u1","message":"Stretch and breathe","scheduledFor":"2026-06-15T18:00:00.000Z","timezone":"America/New_York","deliveryMethod":"in_app","deliveryAddress":"","status":"pending","attempts":0,"createdAt":"2026-06-15T12:00:00.000Z","createdBy":"web"}],"count":1}"#
        let patchJSON = #"{"success":true,"reminder":{"id":"reminder_1","userId":"u1","message":"Stretch and breathe","scheduledFor":"2026-06-15T18:00:00.000Z","timezone":"America/New_York","deliveryMethod":"in_app","deliveryAddress":"","status":"completed","attempts":0,"createdAt":"2026-06-15T12:00:00.000Z","createdBy":"web"}}"#

        let api = makeAPI(responses: [(201, createJSON), (200, listJSON), (200, patchJSON)])

        let createPayload = CreateInAppReminderRequest(
            message: "Stretch and breathe",
            scheduledFor: "2026-06-15T18:00:00.000Z",
            timezone: "America/New_York"
        )
        let created = try await api.createReminder(createPayload)
        XCTAssertEqual(created.id, "reminder_1")
        XCTAssertEqual(created.deliveryMethod, "in_app")
        XCTAssertEqual(created.deliveryAddress, "")
        XCTAssertEqual(created.status, "pending")

        let listed = try await api.fetchReminders(status: "pending", limit: 10)
        XCTAssertTrue(listed.success)
        XCTAssertEqual(listed.count, 1)
        XCTAssertEqual(listed.reminders.first, created)

        let updated = try await api.updateReminder(id: "reminder_1", UpdateInAppReminderRequest(status: "completed"))
        XCTAssertEqual(updated.status, "completed")

        let requests = MockURLProtocol.store.requests
        XCTAssertEqual(requests.count, 3)

        XCTAssertEqual(requests[0].method, "POST")
        XCTAssertEqual(requests[0].url.path, "/api/reminders")
        XCTAssertEqual(requests[0].headers["Authorization"], "Bearer firebase-token-1")
        let createObj = try JSONSerialization.jsonObject(with: try XCTUnwrap(requests[0].body)) as? [String: Any]
        XCTAssertEqual(createObj?["deliveryMethod"] as? String, "in_app")
        XCTAssertNil(createObj?["deliveryAddress"])

        XCTAssertEqual(requests[1].method, "GET")
        XCTAssertEqual(requests[1].url.path, "/api/reminders")
        XCTAssertEqual(requests[1].url.query, "status=pending&limit=10")

        XCTAssertEqual(requests[2].method, "PATCH")
        XCTAssertEqual(requests[2].url.path, "/api/reminders/reminder_1")
        let patchObj = try JSONSerialization.jsonObject(with: try XCTUnwrap(requests[2].body)) as? [String: String]
        XCTAssertEqual(patchObj, ["status": "completed"])
    }

    func testRemindersRetryOnceOn401AndRejectReservedIDs() async throws {
        let listJSON = #"{"success":true,"reminders":[],"count":0}"#
        let api = makeAPI(responses: [(401, #"{"error":"expired"}"#), (200, listJSON)])

        let res = try await api.fetchReminders()
        XCTAssertEqual(res.count, 0)
        XCTAssertEqual(
            MockURLProtocol.store.requests.map { $0.headers["Authorization"] },
            ["Bearer firebase-token-1", "Bearer firebase-token-2"]
        )

        do {
            _ = try await api.updateReminder(id: "__reserved__", UpdateInAppReminderRequest(status: "completed"))
            XCTFail("Expected 400 for reserved reminder id")
        } catch {
            XCTAssertEqual(error as? FerniAPIError, .status(400))
        }
        XCTAssertEqual(MockURLProtocol.store.requests.count, 2)
    }

    func testAuthenticatedEndpointsRequireSignIn() async {
        let api = makeAPI(responses: [], token: nil)
        do {
            _ = try await api.fetchMilestones()
            XCTFail("Expected notSignedIn")
        } catch {
            XCTAssertEqual(error as? FerniAPIError, .notSignedIn)
        }
        do {
            _ = try await api.fetchReminders()
            XCTFail("Expected notSignedIn")
        } catch {
            XCTAssertEqual(error as? FerniAPIError, .notSignedIn)
        }
        XCTAssertTrue(MockURLProtocol.store.requests.isEmpty)
    }
}
