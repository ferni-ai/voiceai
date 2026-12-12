import FerniDesign
import FerniKit
import Foundation
import os
import XCTest
@testable import FerniVoice

@MainActor
final class ClientTimingReporterTests: XCTestCase {

    final class TopicFakeRoom: VoiceRoom, @unchecked Sendable {
        struct SentMessage: Sendable {
            let topic: String
            let data: Data
        }

        let events: AsyncStream<RoomEvent>
        private let continuation: AsyncStream<RoomEvent>.Continuation
        private let sentLock = OSAllocatedUnfairLock(initialState: [SentMessage]())
        var sentMessages: [SentMessage] { sentLock.withLock { $0 } }

        init() {
            (events, continuation) = AsyncStream.makeStream(of: RoomEvent.self)
        }

        func connect(url: String, token: String) async throws {
            continuation.yield(.agentJoined(attributes: ["lk.agent.state": "listening"]))
        }

        func setMicrophone(enabled: Bool) async throws {}
        func send(_ data: Data) async throws {
            sentLock.withLock { $0.append(SentMessage(topic: "", data: data)) }
        }
        func send(_ data: Data, topic: String) async throws {
            sentLock.withLock { $0.append(SentMessage(topic: topic, data: data)) }
        }
        func disconnect() async { continuation.finish() }
        func emit(_ event: RoomEvent) { continuation.yield(event) }
    }

    final class FakeAudio: CallAudio, @unchecked Sendable {
        let interruptions = AsyncStream<AudioInterruption> { _ in }
        func requestMicrophone() async -> Bool { true }
        func activate(systemOwned: Bool) throws {}
        func deactivate(systemOwned: Bool) {}
        func systemAudio(active: Bool) {}
        func callEnded() {}
    }

    private func waitUntil(
        timeout: Duration = .seconds(1),
        _ condition: @MainActor () -> Bool
    ) async -> Bool {
        let deadline = ContinuousClock.now + timeout
        while !condition(), ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(10))
        }
        return condition()
    }

    func testFlagOffEmitsZeroMessages() async {
        let room = TopicFakeRoom()
        let reporter = ClientTimingReporter(enabled: false)
        reporter.attach(room: room)
        reporter.recordTap()
        reporter.recordRoomConnected()
        reporter.recordAgentAudioTrack()
        XCTAssertNil(reporter.recordFirstAudioHeard())
        reporter.recordMicRelease(traceId: "11111111111111111111111111111111")
        XCTAssertNil(reporter.recordTurnFirstAudioHeard(jitterBufferMs: 14, audioUnderrunCount: 0))
        XCTAssertNil(reporter.flushCallStartIfPending())
        try? await Task.sleep(for: .milliseconds(30))
        XCTAssertTrue(room.sentMessages.isEmpty)
    }

    func testCallStartAndPerTurnPayloadsAreImmuneTo90sWallClockSkew() async throws {
        nonisolated(unsafe) var monoNanos: UInt64 = 10_000_000_000
        nonisolated(unsafe) var wallMs: Int = 1_700_000_000_000

        let room = TopicFakeRoom()
        let reporter = ClientTimingReporter(
            enabled: true,
            uptimeNanos: { monoNanos },
            wallEpochMs: { wallMs }
        )
        reporter.attach(room: room)

        reporter.recordTap()
        // Simulate +90s wall-clock skew mid-call; monotonic uptime advances by exact deltas.
        wallMs += 90_000
        monoNanos += 180_000_000
        reporter.recordRoomConnected()
        monoNanos += 240_000_000
        reporter.recordAgentAudioTrack()
        monoNanos += 90_000_000
        let callStartData = try XCTUnwrap(reporter.recordFirstAudioHeard())
        XCTAssertLessThanOrEqual(callStartData.count, ClientTimingReporter.turnTraceMaxBytes)

        let start = try JSONDecoder().decode(ClientTimingReporter.CallStartPayload.self, from: callStartData)
        XCTAssertEqual(start.platform, "ios")
        XCTAssertEqual(start.tapAt, 1_700_000_000_000)
        XCTAssertEqual(start.roomConnectedAt, 1_700_000_000_180)
        XCTAssertEqual(start.agentAudioTrackAt, 1_700_000_000_420)
        XCTAssertEqual(start.firstAudioHeardAt, 1_700_000_000_510)

        // Per-turn trace with another +90s wall-clock jump
        reporter.recordMicRelease(traceId: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")
        wallMs += 90_000
        monoNanos += 410_000_000
        reporter.recordAgentAudioTrack()
        monoNanos += 35_000_000
        let turnData = try XCTUnwrap(
            reporter.recordTurnFirstAudioHeard(jitterBufferMs: 18, audioUnderrunCount: 1)
        )
        XCTAssertLessThanOrEqual(turnData.count, ClientTimingReporter.turnTraceMaxBytes)

        let turn = try JSONDecoder().decode(ClientTimingReporter.TurnTracePayload.self, from: turnData)
        XCTAssertEqual(turn.v, 1)
        XCTAssertEqual(turn.turnSeq, 1)
        XCTAssertEqual(turn.traceId, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        XCTAssertEqual(turn.platform, "ios")
        XCTAssertEqual(turn.micReleaseToAudioHeardMs, 445)
        XCTAssertEqual(turn.agentTrackToFirstFrameMs, 35)
        XCTAssertEqual(turn.jitterBufferMs, 18)
        XCTAssertEqual(turn.audioUnderrunCount, 1)

        let delivered = await waitUntil { room.sentMessages.count == 2 }
        XCTAssertTrue(delivered)
        XCTAssertEqual(room.sentMessages[0].topic, ClientTimingReporter.clientTimingTopic)
        XCTAssertEqual(room.sentMessages[1].topic, ClientTimingReporter.turnTraceTopic)
    }

    func testRejectsNegativeAndOversizedOffsetsAndContainsZeroPII() {
        XCTAssertNil(ClientTimingReporter.encodeTurnTrace(turnSeq: 0, micReleaseToAudioHeardMs: 200))
        XCTAssertNil(ClientTimingReporter.encodeTurnTrace(turnSeq: 1, micReleaseToAudioHeardMs: -1))
        XCTAssertNil(ClientTimingReporter.encodeTurnTrace(turnSeq: 1, micReleaseToAudioHeardMs: 99_999))

        let data = ClientTimingReporter.encodeTurnTrace(
            turnSeq: 2,
            traceId: "not-a-valid-trace-with-pii@example.com",
            micReleaseToAudioHeardMs: 310,
            agentTrackToFirstFrameMs: -5,
            jitterBufferMs: -2,
            audioUnderrunCount: -1
        )
        XCTAssertNotNil(data)
        let text = String(data: data!, encoding: .utf8) ?? ""
        XCTAssertLessThanOrEqual(data!.count, ClientTimingReporter.turnTraceMaxBytes)
        XCTAssertFalse(text.contains("pii@example.com"))
        XCTAssertFalse(text.contains("agentTrackToFirstFrameMs"))
        XCTAssertFalse(text.contains("jitterBufferMs"))
        XCTAssertFalse(text.contains("audioUnderrunCount"))
    }

    func testCallSessionHooksEmitOnlyWhenGlassToGlassTracingEnabled() async throws {
        // Enabled: emits both ferni.client_timing (with agentAudioTrackAt) and ferni.turn_trace
        let roomOn = TopicFakeRoom()
        let sessionOn = CallSession(
            fetchToken: { _ in CallToken(token: "tok", url: "wss://lk.test", room: "room-pii-secret", agentDispatched: nil) },
            makeRoom: { roomOn },
            audio: FakeAudio(),
            glassToGlassTracing: true
        )
        sessionOn.start()
        let liveOn = await waitUntil { sessionOn.phase == .live }
        XCTAssertTrue(liveOn)

        roomOn.emit(.agentAudioTrack)
        roomOn.emit(.agentAttributes(["lk.agent.state": "speaking"]))
        let gotStart = await waitUntil {
            roomOn.sentMessages.contains { $0.topic == ClientTimingReporter.clientTimingTopic }
        }
        XCTAssertTrue(gotStart)

        let speechEnded = Data(#"{"type":"speech_state","innerType":"speech_end"}"#.utf8)
        roomOn.emit(.data(speechEnded))
        roomOn.emit(.agentAttributes(["lk.agent.state": "speaking"]))
        let gotTurn = await waitUntil {
            roomOn.sentMessages.contains { $0.topic == ClientTimingReporter.turnTraceTopic }
        }
        XCTAssertTrue(gotTurn)

        let startMsg = try XCTUnwrap(
            roomOn.sentMessages.first { $0.topic == ClientTimingReporter.clientTimingTopic }
        )
        let startDecoded = try JSONDecoder().decode(
            ClientTimingReporter.CallStartPayload.self,
            from: startMsg.data
        )
        XCTAssertNotNil(startDecoded.agentAudioTrackAt)
        XCTAssertNotNil(startDecoded.firstAudioHeardAt)
        XCTAssertEqual(startDecoded.platform, "ios")
        XCTAssertFalse((String(data: startMsg.data, encoding: .utf8) ?? "").contains("room-pii-secret"))

        await sessionOn.end()

        // Disabled (default): emits zero timing messages
        let roomOff = TopicFakeRoom()
        let sessionOff = CallSession(
            fetchToken: { _ in CallToken(token: "tok", url: "wss://lk.test", room: "room-off", agentDispatched: nil) },
            makeRoom: { roomOff },
            audio: FakeAudio()
        )
        sessionOff.start()
        let liveOff = await waitUntil { sessionOff.phase == .live }
        XCTAssertTrue(liveOff)
        roomOff.emit(.agentAudioTrack)
        roomOff.emit(.agentAttributes(["lk.agent.state": "speaking"]))
        roomOff.emit(.data(speechEnded))
        roomOff.emit(.agentAttributes(["lk.agent.state": "speaking"]))
        try? await Task.sleep(for: .milliseconds(50))
        XCTAssertTrue(roomOff.sentMessages.isEmpty)
        await sessionOff.end()
    }
}
