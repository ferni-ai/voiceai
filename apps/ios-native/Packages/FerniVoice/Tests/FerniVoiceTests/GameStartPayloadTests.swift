import FerniKit
import Foundation
import XCTest
@testable import FerniVoice

/// Unit tests for LiveKit `CallSession.startGame` wire payloads and fail-closed guards (#5383).
@MainActor
final class GameStartPayloadTests: XCTestCase {
    private var defaultsSuite = ""

    override func setUp() async throws {
        CrisisMarker.reset()
        defaultsSuite = "ferni.test.games.\(UUID().uuidString)"
    }

    override func tearDown() async throws {
        CrisisMarker.reset()
        if !defaultsSuite.isEmpty {
            UserDefaults(suiteName: defaultsSuite)?.removePersistentDomain(forName: defaultsSuite)
        }
    }

    private func makeLiveSession() async -> (CallSession, CallSessionTests.FakeRoom) {
        let room = CallSessionTests.FakeRoom(agentOnConnect: ["lk.agent.state": "listening"])
        let audio = CallSessionTests.FakeAudio()
        let defaults = UserDefaults(suiteName: defaultsSuite) ?? .standard
        let session = CallSession(
            fetchToken: { _ in CallToken(token: "tok", url: "wss://example.test", room: "r1", agentDispatched: true) },
            makeRoom: { room },
            audio: audio,
            defaults: defaults
        )
        session.start(personaID: "ferni")
        for _ in 0..<40 where session.phase != .live {
            try? await Task.sleep(for: .milliseconds(10))
        }
        return (session, room)
    }

    func testMusicGameSendsGameStartRequestAndReflectionSendsTextGameStartRequest() async throws {
        let (session, room) = await makeLiveSession()
        XCTAssertEqual(session.phase, .live)

        let musicGame = PlayGame(id: "name-that-tune", name: "Name That Tune", description: "Guess songs.", category: .music)
        let fixedDate = Date(timeIntervalSince1970: 1_765_000_000)
        let sentMusic = await session.startGame(musicGame, enabled: true, requestID: "req-1", now: fixedDate)
        XCTAssertTrue(sentMusic)

        let reflectionGame = PlayGame(id: "one-word-checkin", name: "One-Word Check-In", description: "One word.", category: .reflection)
        let sentReflection = await session.startGame(reflectionGame, enabled: true, requestID: "req-2", now: fixedDate)
        XCTAssertTrue(sentReflection)

        XCTAssertEqual(room.sent.count, 2)
        let p1 = try JSONDecoder().decode(VoiceGameStartPayload.self, from: room.sent[0])
        XCTAssertEqual(p1, VoiceGameStartPayload(gameID: "name-that-tune", category: .music, isTextGame: false, requestID: "req-1", timestampMs: 1_765_000_000_000))
        XCTAssertEqual(p1.type, "game_start_request")

        let p2 = try JSONDecoder().decode(VoiceGameStartPayload.self, from: room.sent[1])
        XCTAssertEqual(p2, VoiceGameStartPayload(gameID: "one-word-checkin", category: .reflection, isTextGame: true, requestID: "req-2", timestampMs: 1_765_000_000_000))
        XCTAssertEqual(p2.type, "text_game_start_request")

        await session.end()
    }

    func testStartGameFailsClosedWhenFlagOffInCrisisOrNotLive() async {
        let (session, room) = await makeLiveSession()
        let game = PlayGame(id: "20-questions", name: "20 Questions", description: "Guess.", category: .text)

        let flagOff = await session.startGame(game, enabled: false)
        XCTAssertFalse(flagOff)
        XCTAssertTrue(room.sent.isEmpty)

        let blank = await session.startGame(PlayGame(id: "   ", name: "", description: "", category: .text), enabled: true)
        XCTAssertFalse(blank)
        XCTAssertTrue(room.sent.isEmpty)

        CrisisMarker.mark()
        let duringCrisis = await session.startGame(game, enabled: true)
        XCTAssertFalse(duringCrisis)
        XCTAssertTrue(room.sent.isEmpty)

        await session.end()
        CrisisMarker.reset()
        let afterEnd = await session.startGame(game, enabled: true)
        XCTAssertFalse(afterEnd)
    }
}
