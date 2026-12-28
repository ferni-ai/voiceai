import FerniDesign
import FerniKit
import Foundation
import XCTest
@testable import FerniVoice

/// Tests for `conversation_end`, `conversation_hold`, and `conversation_continue` (#2463).
@MainActor
final class ConversationEndControllerTests: XCTestCase {

    // MARK: - Pure signal parsing & clocked state machine

    func testParsesPlannedGoodbyesAndIgnoresNonPlannedEndReasons() {
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_end", "reason": "goodbye_complete"]),
            .end(reason: "goodbye_complete", disconnectDelay: .seconds(2))
        )
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_end", "reason": "agent_exit"]),
            .end(reason: "agent_exit", disconnectDelay: .milliseconds(1500))
        )
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_end", "reason": "user_request", "disconnectDelay": 400]),
            .end(reason: "user_request", disconnectDelay: .milliseconds(400))
        )
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": 99_000]),
            .end(reason: "goodbye_complete", disconnectDelay: .seconds(8))
        )
        XCTAssertNil(ConversationEndSignal.parse(["type": "conversation_end", "reason": "idle_timeout"]))
        XCTAssertNil(ConversationEndSignal.parse(["type": "conversation_end", "reason": "graceful_exit_failures"]))
        XCTAssertNil(ConversationEndSignal.parse(["type": "conversation_end"]))
        XCTAssertNil(ConversationEndSignal.parse(["type": "conversation_end", "reason": NSNull()]))
        XCTAssertNil(ConversationEndSignal.parse(["type": "conversation_end", "reason": 42]))
        // Boolean, negative, and string delays fall back to default; 0 ms is valid.
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": true]),
            .end(reason: "goodbye_complete", disconnectDelay: .seconds(2))
        )
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": -50]),
            .end(reason: "goodbye_complete", disconnectDelay: .seconds(2))
        )
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": "100"]),
            .end(reason: "goodbye_complete", disconnectDelay: .seconds(2))
        )
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": 0]),
            .end(reason: "goodbye_complete", disconnectDelay: .zero)
        )
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_hold", "reason": "caller_speaking"]),
            .hold(reason: "caller_speaking")
        )
        XCTAssertEqual(
            ConversationEndSignal.parse(["type": "conversation_continue", "reason": "crisis_hold"]),
            .continue(reason: "crisis_hold")
        )
    }

    func testHoldExtendsDeadlineUpToMaxEndHoldCapAndNeverStartsOne() {
        var controller = ConversationEndController()
        let t0 = ContinuousClock.now
        XCTAssertNil(controller.hold(now: t0), "hold without pending end is a no-op")

        let first = controller.schedule(reason: "goodbye_complete", delay: .seconds(2), now: t0)
        XCTAssertEqual(first, t0 + .seconds(2))

        let held1 = controller.hold(now: t0 + .seconds(1))
        XCTAssertEqual(held1, t0 + .seconds(3))

        // At t0 + 7s, adding 2s would exceed the 8s cap -> clamped to t0 + 8s.
        let capped = controller.hold(now: t0 + .seconds(7))
        XCTAssertEqual(capped, t0 + .seconds(8))

        XCTAssertTrue(controller.cancel())
        XCTAssertFalse(controller.isEnding)
        XCTAssertFalse(controller.cancel())
    }

    // MARK: - End-to-end CallSession lifecycle (#2463 acceptance)

    final class Room: VoiceRoom, @unchecked Sendable {
        let events: AsyncStream<RoomEvent>
        let c: AsyncStream<RoomEvent>.Continuation
        init() { (events, c) = AsyncStream.makeStream(of: RoomEvent.self) }
        func connect(url: String, token: String) async throws {
            c.yield(.agentJoined(attributes: ["lk.agent.state": "listening"]))
        }
        func setMicrophone(enabled: Bool) async throws {}
        func send(_ data: Data) async throws {}
        func disconnect() async { c.finish() }
    }

    final class Audio: CallAudio, @unchecked Sendable {
        let interruptions = AsyncStream<AudioInterruption> { _ in }
        func requestMicrophone() async -> Bool { true }
        func activate(systemOwned: Bool) throws {}
        func deactivate(systemOwned: Bool) {}
        func systemAudio(active: Bool) {}
    }

    final class Box: @unchecked Sendable { var room: Room? }

    override func setUp() async throws { CrisisMarker.reset() }
    override func tearDown() async throws { CrisisMarker.reset() }

    private func makeSession(box: Box) -> CallSession {
        CallSession(
            fetchToken: { _ in CallToken(token: "t", url: "wss://x.test", room: "r", agentDispatched: true) },
            makeRoom: { let r = Room(); box.room = r; return r },
            audio: Audio(),
            defaults: UserDefaults(suiteName: "conversation-end-\(UUID().uuidString)")!
        )
    }

    private func until(_ condition: @autoclosure () -> Bool) async {
        let deadline = ContinuousClock.now + .seconds(10)
        while !condition(), ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertTrue(condition(), "timed out")
    }

    private func json(_ dict: [String: Any]) throws -> Data {
        try JSONSerialization.data(withJSONObject: dict)
    }

    /// #2463 acceptance: `conversation_continue` arrives during the disconnect delay;
    /// the disconnect is cancelled, the call stays `.live`, and the avatar returns to `.listening`.
    func testConversationContinueCancelsScheduledDisconnectAndReturnsToListening() async throws {
        let box = Box()
        let session = makeSession(box: box)
        session.start()
        await until(session.phase == .live)
        let room = try XCTUnwrap(box.room)

        room.c.yield(.data(try json([
            "type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": 400,
        ])))
        await until(session.avatar.pose == .departing)
        XCTAssertTrue(session.conversationEnd.isEnding)

        // Server reopens the call before the 400 ms disconnect delay fires.
        room.c.yield(.data(try json([
            "type": "conversation_continue", "reason": "caller_spoke", "timestamp": 1.0,
        ])))
        await until(!session.conversationEnd.isEnding && session.avatar.pose == .listening)

        // Wait past the original 400 ms delay to prove the call stays connected.
        try? await Task.sleep(for: .milliseconds(500))
        XCTAssertEqual(session.phase, .live, "call must remain connected after conversation_continue")
        XCTAssertEqual(session.avatar.pose, .listening)
        XCTAssertEqual(session.avatar.expression, .listening)
        await session.end()
    }

    func testPlannedConversationEndDisconnectsAfterDelay() async throws {
        let box = Box()
        let session = makeSession(box: box)
        session.start()
        await until(session.phase == .live)
        let room = try XCTUnwrap(box.room)

        room.c.yield(.data(try json([
            "type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": 80,
        ])))
        await until(session.phase == .ended)
        XCTAssertFalse(session.lastCallWasGood, "agent-ended goodbye is not person-ended")
    }

    func testCrisisSignalDuringDisconnectDelayCancelsGoodbyeAndKeepsCallLive() async throws {
        let box = Box()
        let session = makeSession(box: box)
        session.start()
        await until(session.phase == .live)
        let room = try XCTUnwrap(box.room)

        room.c.yield(.data(try json([
            "type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": 400,
        ])))
        await until(session.avatar.pose == .departing)

        // Even before a separate conversation_continue arrives, a crisis signal cancels goodbye.
        room.c.yield(.data(try json([
            "type": "humanization_signal", "signalType": "concern_detected", "concernLevel": "crisis",
        ])))
        await until(CrisisMarker.thisCall && !session.conversationEnd.isEnding)

        try? await Task.sleep(for: .milliseconds(500))
        XCTAssertEqual(session.phase, .live, "a crisis call must never auto-disconnect on goodbye")
        XCTAssertEqual(session.avatar.pose, .listening, "avatar must leave departing state")
        XCTAssertEqual(session.avatar.expression, .comforting)
        await session.end()

        // Next call on the same CallSession starts fresh and honors planned goodbye again.
        session.start()
        await until(session.phase == .live)
        let secondRoom = try XCTUnwrap(box.room)
        secondRoom.c.yield(.data(try json([
            "type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": 80,
        ])))
        await until(session.phase == .ended)
    }

    func testCrisisBeforeGoodbyeAndNonPlannedReasonsNeverAutoDisconnect() async throws {
        let box = Box()
        let session = makeSession(box: box)
        session.start()
        await until(session.phase == .live)
        let room = try XCTUnwrap(box.room)

        // Non-planned end reason stays live.
        room.c.yield(.data(try json([
            "type": "conversation_end", "reason": "idle_timeout", "disconnectDelay": 50,
        ])))
        try? await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(session.phase, .live)

        // Crisis marked before conversation_end suppresses planned goodbye too.
        room.c.yield(.data(try json([
            "type": "humanization_signal", "signalType": "concern_detected", "concernLevel": "crisis",
        ])))
        await until(CrisisMarker.thisCall)
        room.c.yield(.data(try json([
            "type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": 50,
        ])))
        try? await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(session.phase, .live)
        await session.end()
    }

    func testReconnectingCancelsPendingGoodbyeAndAgentExitClearsPriorExpression() async throws {
        let box = Box()
        let session = makeSession(box: box)
        session.start()
        await until(session.phase == .live)
        let room = try XCTUnwrap(box.room)

        // Prior cheerful expression must clear to .neutral on agent_exit.
        room.c.yield(.data(try json(["type": "expression_update", "expression": "happy", "hold": 2500])))
        await until(session.avatar.expression == .happy)
        room.c.yield(.data(try json([
            "type": "conversation_end", "reason": "agent_exit", "disconnectDelay": 400,
        ])))
        await until(session.avatar.pose == .departing)
        XCTAssertEqual(session.avatar.expression, .neutral, "agent_exit must clear prior cheerful expression")

        // Reconnecting cancels pending goodbye so a subsequent hold after reconnected does not disconnect.
        room.c.yield(.reconnecting)
        await until(session.phase == .reconnecting && !session.conversationEnd.isEnding)
        room.c.yield(.reconnected)
        await until(session.phase == .live)
        room.c.yield(.data(try json(["type": "conversation_hold", "reason": "caller_speaking"])))
        try? await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(session.phase, .live)
        XCTAssertFalse(session.conversationEnd.isEnding)
        await session.end()
    }

    func testConversationHoldExtendsPendingGoodbyeUntilCallerFinishes() async throws {
        let box = Box()
        let session = makeSession(box: box)
        session.start()
        await until(session.phase == .live)
        let room = try XCTUnwrap(box.room)

        room.c.yield(.data(try json([
            "type": "conversation_end", "reason": "goodbye_complete", "disconnectDelay": 400,
        ])))
        await until(session.conversationEnd.isEnding)
        let initialDeadline = try XCTUnwrap(session.conversationEnd.pending?.deadline)

        try? await Task.sleep(for: .milliseconds(150))
        room.c.yield(.data(try json(["type": "conversation_hold", "reason": "caller_speaking"])))
        await until((session.conversationEnd.pending?.deadline ?? initialDeadline) > initialDeadline)
        XCTAssertEqual(session.phase, .live, "hold should extend the pending disconnect")

        // Eventually disconnects once the held deadline passes.
        await until(session.phase == .ended)
    }
}
