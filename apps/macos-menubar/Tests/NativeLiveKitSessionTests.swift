import XCTest
@testable import FerniVoice
@testable import FerniAuth

// MARK: - Test Doubles

private final class SessionSecretStore: SecretStore, @unchecked Sendable {
    private var values: [String: String] = [:]
    private let lock = NSLock()

    func read(_ account: String) -> String? { lock.withLock { values[account] } }
    func write(_ value: String, for account: String) -> Bool {
        lock.withLock { values[account] = value }
        return true
    }
    func delete(_ account: String) -> Bool {
        lock.withLock { values[account] = nil }
        return true
    }
}

private final class SessionTransportStub: HTTPTransport, @unchecked Sendable {
    private var responses: [(status: Int, body: Data)]
    private(set) var requests: [URLRequest] = []
    private let lock = NSLock()

    init(responses: [(status: Int, body: Data)]) {
        self.responses = responses
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let next: (status: Int, body: Data) = lock.withLock {
            requests.append(request)
            if responses.isEmpty {
                return (500, Data())
            }
            return responses.removeFirst()
        }
        let response = HTTPURLResponse(
            url: request.url!,
            statusCode: next.status,
            httpVersion: nil,
            headerFields: nil
        )!
        return (next.body, response)
    }
}

private final class SessionRefresherCounter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    var rejects = false

    var calls: Int { lock.withLock { count } }

    func refresh(_ refreshToken: String) throws -> FirebaseSession {
        let currentCall = lock.withLock { () -> Int in
            count += 1
            return count
        }
        if rejects { throw AuthError.signInRequired }
        return FirebaseSession(
            uid: "uid-macos-test",
            idToken: "refreshed-token-\(currentCall)",
            refreshToken: refreshToken,
            expiresAt: Date().addingTimeInterval(3600)
        )
    }
}

private final class ContextPublishRecorder: @unchecked Sendable {
    private let lock = NSLock()
    private var payloads: [Data] = []

    var count: Int { lock.withLock { payloads.count } }
    var recorded: [Data] { lock.withLock { payloads } }

    func record(_ data: Data) {
        lock.withLock { payloads.append(data) }
    }
}

/// Stands in for the Accessibility read: there is always a selection.
private final class SelectionStubContextService: ContextAwarenessService {
    private(set) var selectionReads = 0

    override func getSelectedText() -> String? {
        selectionReads += 1
        return "Selected paragraph"
    }
}

private final class InvocationCounter: @unchecked Sendable {
    private let lock = NSLock()
    private var value = 0

    var count: Int { lock.withLock { value } }

    func increment() {
        lock.withLock { value += 1 }
    }
}

// MARK: - NativeLiveKitSession Tests

@MainActor
final class NativeLiveKitSessionTests: XCTestCase {

    private var suiteName: String!
    private var defaults: UserDefaults!

    override func setUp() async throws {
        try await super.setUp()
        suiteName = "com.ferni.voice.tests.session.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suiteName)!
    }

    override func tearDown() async throws {
        defaults.removePersistentDomain(forName: suiteName)
        defaults = nil
        suiteName = nil
        try await super.tearDown()
    }

    private func makeSignedInAuthSession(
        refresher: SessionRefresherCounter = SessionRefresherCounter(),
        idToken: String = "initial-id-token",
        uid: String = "uid-macos-test"
    ) async -> AuthSession {
        let session = AuthSession(store: SessionSecretStore()) { try refresher.refresh($0) }
        await session.adopt(
            FirebaseSession(
                uid: uid,
                idToken: idToken,
                refreshToken: "refresh-token-1",
                expiresAt: Date().addingTimeInterval(3600)
            )
        )
        return session
    }

    private func makeSignedOutAuthSession() -> AuthSession {
        AuthSession(store: SessionSecretStore()) { _ in throw AuthError.signInRequired }
    }

    // MARK: - Basic State Tests

    func testInitialStateIsDisconnected() {
        let session = NativeLiveKitSession(authSession: makeSignedOutAuthSession(), userDefaults: defaults)
        XCTAssertEqual(session.state, .disconnected)
    }

    func testInitialPersonaIsFerni() {
        let session = NativeLiveKitSession(authSession: makeSignedOutAuthSession(), userDefaults: defaults)
        XCTAssertEqual(session.currentPersonaId, "ferni")
    }

    func testAudioLevelsCount() {
        let session = NativeLiveKitSession(authSession: makeSignedOutAuthSession(), userDefaults: defaults)
        XCTAssertEqual(session.audioLevels.count, 8)
    }

    func testTranscriptionsInitiallyEmpty() {
        let session = NativeLiveKitSession(authSession: makeSignedOutAuthSession(), userDefaults: defaults)
        XCTAssertTrue(session.transcriptions.isEmpty)
    }

    // MARK: - CE-03: Token Server Port Tests (3002, never 3001)

    func testTokenServerCloudMode() {
        let session = NativeLiveKitSession(authSession: makeSignedOutAuthSession(), userDefaults: defaults)
        session.useCloudMode = true
        XCTAssertEqual(session.tokenServer, "https://app.ferni.ai")
    }

    func testTokenServerLocalModeUsesPort3002Never3001() {
        let session = NativeLiveKitSession(authSession: makeSignedOutAuthSession(), userDefaults: defaults)
        session.useCloudMode = false
        XCTAssertEqual(session.tokenServer, "http://localhost:3002")
        XCTAssertFalse(session.tokenServer.contains("3001"))
        XCTAssertEqual(NativeLiveKitSession.localTokenServerURL, "http://localhost:3002")
    }

    // MARK: - CE-03: VoiceTokenClient Authenticated Token Fetch Tests

    func testFetchTokenSendsBearerAuthorizationHeaderViaVoiceTokenClient() async throws {
        let tokenJSON = Data(#"{"token":"lk-jwt","url":"wss://livekit.example","room":"ferni-room-1","sessionId":"sess-1"}"#.utf8)
        let transport = SessionTransportStub(responses: [(200, tokenJSON)])
        let authSession = await makeSignedInAuthSession(idToken: "firebase-id-abc", uid: "uid-42")
        let session = NativeLiveKitSession(
            authSession: authSession,
            httpTransport: transport,
            userDefaults: defaults
        )
        session.useCloudMode = true
        session.currentPersonaId = "maya"

        let result = try await session.fetchToken(room: "ferni-room-1", username: "user-test")

        XCTAssertEqual(result.token, "lk-jwt")
        XCTAssertEqual(result.url, "wss://livekit.example")
        XCTAssertEqual(result.room, "ferni-room-1")
        XCTAssertEqual(result.sessionId, "sess-1")

        XCTAssertEqual(transport.requests.count, 1)
        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer firebase-id-abc")
        XCTAssertEqual(request.url?.host, "app.ferni.ai")
        XCTAssertEqual(request.url?.path, "/token")

        let queryItems = URLComponents(url: try XCTUnwrap(request.url), resolvingAgainstBaseURL: false)?.queryItems ?? []
        let query = Dictionary(uniqueKeysWithValues: queryItems.compactMap { item in
            item.value.map { (item.name, $0) }
        })
        XCTAssertEqual(query["room"], "ferni-room-1")
        XCTAssertEqual(query["username"], "user-test")
        XCTAssertEqual(query["persona_id"], "maya")
        XCTAssertEqual(query["firebase_uid"], "uid-42")
        XCTAssertNotNil(query["timezone"])
    }

    func testFetchTokenInLocalModeTargetsPort3002WithBearerHeader() async throws {
        let tokenJSON = Data(#"{"token":"local-jwt","url":"ws://localhost:7880","room":"local-room"}"#.utf8)
        let transport = SessionTransportStub(responses: [(200, tokenJSON)])
        let authSession = await makeSignedInAuthSession(idToken: "local-id-token")
        let session = NativeLiveKitSession(
            authSession: authSession,
            httpTransport: transport,
            userDefaults: defaults
        )
        session.useCloudMode = false

        let result = try await session.fetchToken(room: "local-room", username: "dev-user")

        XCTAssertEqual(result.token, "local-jwt")
        XCTAssertEqual(transport.requests.count, 1)
        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.url?.host, "localhost")
        XCTAssertEqual(request.url?.port, 3002)
        XCTAssertEqual(request.url?.path, "/token")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer local-id-token")
    }

    func testFetchTokenRetriesOnceWithRefreshedTokenOn401() async throws {
        let tokenJSON = Data(#"{"token":"lk-jwt-after-refresh","url":"wss://livekit.example","room":"ferni-retry"}"#.utf8)
        let transport = SessionTransportStub(responses: [
            (401, Data(#"{"error":"expired"}"#.utf8)),
            (200, tokenJSON),
        ])
        let refresher = SessionRefresherCounter()
        let authSession = await makeSignedInAuthSession(refresher: refresher, idToken: "stale-id-token")
        let session = NativeLiveKitSession(
            authSession: authSession,
            httpTransport: transport,
            userDefaults: defaults
        )

        let result = try await session.fetchToken(room: "ferni-retry", username: "u1")

        XCTAssertEqual(result.token, "lk-jwt-after-refresh")
        XCTAssertEqual(refresher.calls, 1)
        XCTAssertEqual(
            transport.requests.map { $0.value(forHTTPHeaderField: "Authorization") },
            ["Bearer stale-id-token", "Bearer refreshed-token-1"]
        )
    }

    func testFetchTokenFailsCleanlyOnRepeated401WithoutUnauthenticatedFallback() async {
        let transport = SessionTransportStub(responses: [
            (401, Data()),
            (401, Data()),
            (200, Data(#"{"token":"should-not-reach","url":"wss://x","room":"r"}"#.utf8)),
        ])
        let refresher = SessionRefresherCounter()
        let authSession = await makeSignedInAuthSession(refresher: refresher, idToken: "bad-token")
        let session = NativeLiveKitSession(
            authSession: authSession,
            httpTransport: transport,
            userDefaults: defaults
        )

        do {
            _ = try await session.fetchToken(room: "r", username: "u")
            XCTFail("Expected AuthError.signInRequired")
        } catch {
            XCTAssertEqual(error as? AuthError, .signInRequired)
        }

        XCTAssertEqual(transport.requests.count, 2)
        XCTAssertTrue(
            transport.requests.allSatisfy { ($0.value(forHTTPHeaderField: "Authorization") ?? "").hasPrefix("Bearer ") },
            "Every /token request must carry an Authorization Bearer header (no unauthenticated fallback)"
        )
        let authState = await authSession.state
        XCTAssertEqual(authState, .needsSignIn)
    }

    func testStartWhenSignedOutSetsErrorAndNeverSendsUnauthenticatedTokenRequest() async {
        let transport = SessionTransportStub(responses: [
            (200, Data(#"{"status":"ok"}"#.utf8)),
        ])
        let session = NativeLiveKitSession(
            authSession: makeSignedOutAuthSession(),
            httpTransport: transport,
            userDefaults: defaults
        )

        await session.start()

        XCTAssertEqual(session.state, .error("Sign in to talk to Ferni"))
        XCTAssertEqual(session.connectionProgress, "")
        // Only /health was called; /token was never called unauthenticated
        XCTAssertEqual(transport.requests.count, 1)
        XCTAssertEqual(transport.requests.first?.url?.path, "/health")
    }

    func testStartWhenTokenReturns401TwiceSetsSignInErrorWithoutUnauthenticatedFallback() async {
        let transport = SessionTransportStub(responses: [
            (200, Data(#"{"status":"ok"}"#.utf8)),
            (401, Data()),
            (401, Data()),
        ])
        let refresher = SessionRefresherCounter()
        let authSession = await makeSignedInAuthSession(refresher: refresher, idToken: "expired-token")
        let session = NativeLiveKitSession(
            authSession: authSession,
            httpTransport: transport,
            userDefaults: defaults
        )

        await session.start()

        XCTAssertEqual(session.state, .error("Sign in to talk to Ferni"))
        XCTAssertEqual(session.connectionProgress, "")
        let tokenRequests = transport.requests.filter { $0.url?.path == "/token" }
        XCTAssertEqual(tokenRequests.count, 2)
        XCTAssertTrue(
            tokenRequests.allSatisfy { ($0.value(forHTTPHeaderField: "Authorization") ?? "").hasPrefix("Bearer ") }
        )
        let authState = await authSession.state
        XCTAssertEqual(authState, .needsSignIn)
    }

    // MARK: - CE-05: sendContextToAgent Privacy Toggle Tests

    func testRegisterPrivacyDefaultsSetsSendContextToAgentTrue() {
        let freshSuite = "com.ferni.voice.tests.fresh.\(UUID().uuidString)"
        let freshDefaults = UserDefaults(suiteName: freshSuite)!
        defer { freshDefaults.removePersistentDomain(forName: freshSuite) }

        // Ensure no persisted value exists in this suite
        XCTAssertNil(freshDefaults.persistentDomain(forName: freshSuite)?[NativeLiveKitSession.sendContextToAgentKey])

        // Reset registration domain for deterministic check, then register privacy defaults
        freshDefaults.setVolatileDomain([:], forName: UserDefaults.registrationDomain)
        XCTAssertNil(
            freshDefaults.volatileDomain(forName: UserDefaults.registrationDomain)[NativeLiveKitSession.sendContextToAgentKey],
            "Registration domain must not contain sendContextToAgent before registerPrivacyDefaults"
        )

        NativeLiveKitSession.registerPrivacyDefaults(in: freshDefaults)

        XCTAssertEqual(
            freshDefaults.volatileDomain(forName: UserDefaults.registrationDomain)[NativeLiveKitSession.sendContextToAgentKey] as? Bool,
            true
        )
        XCTAssertTrue(freshDefaults.bool(forKey: NativeLiveKitSession.sendContextToAgentKey))

        let session = NativeLiveKitSession(authSession: makeSignedOutAuthSession(), userDefaults: freshDefaults)
        XCTAssertTrue(session.isContextSendingEnabled)
    }

    func testSendMacOSContextStreamsPayloadWhenEnabled() async throws {
        let recorder = ContextPublishRecorder()
        let captureCount = InvocationCounter()
        let session = NativeLiveKitSession(
            authSession: makeSignedOutAuthSession(),
            userDefaults: defaults,
            contextDataPublisher: { data in recorder.record(data) },
            contextPayloadProvider: {
                captureCount.increment()
                return ["activeApp": "Xcode", "windowTitle": "FerniVoice.swift"]
            }
        )
        defaults.set(true, forKey: NativeLiveKitSession.sendContextToAgentKey)
        session.setStateForTesting(.connected)

        await session.sendMacOSContext()

        XCTAssertEqual(captureCount.count, 1)
        XCTAssertEqual(recorder.count, 1)

        let rawData = try XCTUnwrap(recorder.recorded.first)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: rawData) as? [String: Any])
        XCTAssertEqual(json["type"] as? String, ClientMessageType.macosContext.rawValue)
        let payload = try XCTUnwrap(json["payload"] as? [String: Any])
        XCTAssertEqual(payload["activeApp"] as? String, "Xcode")
        XCTAssertEqual(payload["windowTitle"] as? String, "FerniVoice.swift")
    }

    func testPeriodicContextPayloadOmitsSelectedText() async throws {
        let recorder = ContextPublishRecorder()
        // No contextPayloadProvider: the real buildSystemContextPayload runs.
        let session = NativeLiveKitSession(
            authSession: makeSignedOutAuthSession(),
            userDefaults: defaults,
            contextDataPublisher: { data in recorder.record(data) }
        )
        defaults.set(true, forKey: NativeLiveKitSession.sendContextToAgentKey)
        session.setStateForTesting(.connected)
        let manager = SystemIntelligenceManager.shared
        defer { manager.setLastContextSnapshotForTesting(nil) }
        manager.setLastContextSnapshotForTesting(
            ContextSnapshot(
                activeApp: "Notes",
                activeAppBundleId: "com.apple.Notes",
                windowTitle: "Groceries",
                selectedText: "Selected paragraph",
                timestamp: Date()
            )
        )

        await session.sendMacOSContext()

        XCTAssertEqual(recorder.count, 1)
        let rawData = try XCTUnwrap(recorder.recorded.first)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: rawData) as? [String: Any])
        let payload = try XCTUnwrap(json["payload"] as? [String: Any])
        XCTAssertEqual(payload["activeApp"] as? String, "Notes")
        XCTAssertNil(payload["selectedText"], "The periodic payload must not carry the selected text")
    }

    func testPeriodicSnapshotSkipsSelectionWhileExplicitCaptureReadsIt() {
        let context = SelectionStubContextService()
        // Building the manager runs the app/window-change sink and the first periodic update.
        let manager = SystemIntelligenceManager(
            context: context,
            calendar: CalendarService(),
            focus: FocusModeService(),
            shortcuts: ShortcutsService()
        )

        XCTAssertNotNil(manager.lastContextSnapshot)
        XCTAssertNil(manager.lastContextSnapshot?.selectedText)
        XCTAssertNotNil(manager.aggregatedContext)
        XCTAssertNil(manager.aggregatedContext?.selectedText)
        XCTAssertEqual(context.selectionReads, 0, "Periodic captures must not read the selection")

        XCTAssertEqual(context.captureContextSnapshot(includeSelection: true).selectedText, "Selected paragraph")
        XCTAssertEqual(context.selectionReads, 1)
    }

    func testSendContextWithSelectedTextStreamsPayloadWhenEnabled() async throws {
        let recorder = ContextPublishRecorder()
        let session = NativeLiveKitSession(
            authSession: makeSignedOutAuthSession(),
            userDefaults: defaults,
            contextDataPublisher: { data in recorder.record(data) },
            contextPayloadProvider: { ["activeApp": "Notes", "windowTitle": "Journal"] }
        )
        defaults.set(true, forKey: NativeLiveKitSession.sendContextToAgentKey)
        session.setStateForTesting(.connected)

        await session.sendContextWithSelectedText("Help me summarize this paragraph")

        XCTAssertEqual(recorder.count, 1)
        let rawData = try XCTUnwrap(recorder.recorded.first)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: rawData) as? [String: Any])
        XCTAssertEqual(json["type"] as? String, ClientMessageType.macosContext.rawValue)
        XCTAssertEqual(json["helpMeWithThis"] as? Bool, true)
        let payload = try XCTUnwrap(json["payload"] as? [String: Any])
        XCTAssertEqual(payload["selectedText"] as? String, "Help me summarize this paragraph")
        XCTAssertEqual(payload["activeApp"] as? String, "Notes")
    }

    func testSendMacOSContextSuppressesCaptureAndTransmissionWhenDisabled() async {
        let recorder = ContextPublishRecorder()
        let captureCount = InvocationCounter()
        let session = NativeLiveKitSession(
            authSession: makeSignedOutAuthSession(),
            userDefaults: defaults,
            contextDataPublisher: { data in recorder.record(data) },
            contextPayloadProvider: {
                captureCount.increment()
                return ["activeApp": "1Password", "windowTitle": "Private Vault"]
            }
        )
        defaults.set(false, forKey: NativeLiveKitSession.sendContextToAgentKey)
        session.setStateForTesting(.connected)

        await session.sendMacOSContext()
        await session.sendContextWithSelectedText("Sensitive text")

        XCTAssertFalse(session.isContextSendingEnabled)
        XCTAssertEqual(captureCount.count, 0, "Context capture must not run when sendContextToAgent is false")
        XCTAssertEqual(recorder.count, 0, "No macos_context payloads may be transmitted when sendContextToAgent is false")
    }

    func testStartContextUpdateTimerDoesNotScheduleWhenDisabled() async {
        let recorder = ContextPublishRecorder()
        let captureCount = InvocationCounter()
        let session = NativeLiveKitSession(
            authSession: makeSignedOutAuthSession(),
            userDefaults: defaults,
            contextUpdateInterval: 0.03,
            contextDataPublisher: { data in recorder.record(data) },
            contextPayloadProvider: {
                captureCount.increment()
                return ["activeApp": "Safari"]
            }
        )
        defaults.set(false, forKey: NativeLiveKitSession.sendContextToAgentKey)
        session.setStateForTesting(.connected)

        session.startContextUpdateTimer()

        XCTAssertFalse(session.isContextUpdateTimerActive, "Timer must not start when sendContextToAgent is false")

        try? await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(captureCount.count, 0)
        XCTAssertEqual(recorder.count, 0)
    }

    func testTogglingSendContextToAgentOffMidSessionStopsStreamingAndSuppressesFutureTicks() async {
        let recorder = ContextPublishRecorder()
        let captureCount = InvocationCounter()
        let session = NativeLiveKitSession(
            authSession: makeSignedOutAuthSession(),
            userDefaults: defaults,
            contextUpdateInterval: 0.03,
            contextDataPublisher: { data in recorder.record(data) },
            contextPayloadProvider: {
                captureCount.increment()
                return ["activeApp": "Terminal"]
            }
        )
        defaults.set(true, forKey: NativeLiveKitSession.sendContextToAgentKey)
        session.setStateForTesting(.connected)

        session.startContextUpdateTimer()
        XCTAssertTrue(session.isContextUpdateTimerActive)

        // Wait for at least one periodic tick while enabled
        for _ in 0..<20 where recorder.count == 0 {
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
        XCTAssertGreaterThanOrEqual(recorder.count, 1, "Expected at least one context update while enabled")

        // Dynamically toggle off mid-session
        defaults.set(false, forKey: NativeLiveKitSession.sendContextToAgentKey)
        session.handleContextPreferenceChanged()

        XCTAssertFalse(session.isContextUpdateTimerActive, "Timer must stop immediately when toggled off mid-session")

        let countAtToggleOff = recorder.count
        let capturesAtToggleOff = captureCount.count

        // Wait multiple intervals and also invoke sendMacOSContext directly
        try? await Task.sleep(nanoseconds: 120_000_000)
        await session.sendMacOSContext()

        XCTAssertEqual(recorder.count, countAtToggleOff, "No further macos_context payloads may be sent after toggling off")
        XCTAssertEqual(captureCount.count, capturesAtToggleOff, "No further context captures may run after toggling off")

        session.stopContextUpdateTimer()
    }

    func testDynamicUserDefaultsToggleOffStopsTimerAutomatically() async {
        let recorder = ContextPublishRecorder()
        let session = NativeLiveKitSession(
            authSession: makeSignedOutAuthSession(),
            userDefaults: defaults,
            contextUpdateInterval: 0.03,
            contextDataPublisher: { data in recorder.record(data) },
            contextPayloadProvider: { ["activeApp": "Mail"] }
        )
        defaults.set(true, forKey: NativeLiveKitSession.sendContextToAgentKey)
        session.setStateForTesting(.connected)

        session.startContextUpdateTimer()
        XCTAssertTrue(session.isContextUpdateTimerActive)

        for _ in 0..<20 where recorder.count == 0 {
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
        XCTAssertGreaterThanOrEqual(recorder.count, 1)

        // Toggle off via UserDefaults only (no manual handleContextPreferenceChanged call)
        defaults.set(false, forKey: NativeLiveKitSession.sendContextToAgentKey)

        for _ in 0..<20 where session.isContextUpdateTimerActive {
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
        XCTAssertFalse(session.isContextUpdateTimerActive, "Timer must stop automatically on UserDefaults change or next tick")

        let countAfterStop = recorder.count
        try? await Task.sleep(nanoseconds: 120_000_000)
        XCTAssertEqual(recorder.count, countAfterStop)
    }
}
