import FerniKit
import Foundation
import XCTest
@testable import FerniVoice

/// Unit tests for ephemeral "Show Ferni" live vision Byte Stream delivery (`ferni.vision`),
/// throttling, size caps, agent-only fail-closed routing, flag-off inertness, and crisis cutoff (#5383).
@MainActor
final class LiveVisionSenderTests: XCTestCase {
    private final class FakeByteStreamRoom: VoiceRoom, @unchecked Sendable {
        struct SentStream: Equatable {
            let data: Data
            let topic: String
            let mimeType: String
            let attributes: [String: String]
        }

        let events: AsyncStream<RoomEvent>
        private let continuation: AsyncStream<RoomEvent>.Continuation
        var hasAgent = true
        private(set) var sent: [Data] = []
        private(set) var byteStreams: [SentStream] = []

        init() {
            (events, continuation) = AsyncStream.makeStream(of: RoomEvent.self)
        }

        func connect(url: String, token: String) async throws {
            continuation.yield(.agentJoined(attributes: ["lk.agent.state": "listening"]))
        }
        func setMicrophone(enabled: Bool) async throws {}
        func send(_ data: Data) async throws { sent.append(data) }
        func sendByteStream(
            _ data: Data,
            topic: String,
            mimeType: String,
            attributes: [String: String]
        ) async throws -> Bool {
            guard hasAgent else { return false }
            byteStreams.append(SentStream(data: data, topic: topic, mimeType: mimeType, attributes: attributes))
            return true
        }
        func disconnect() async { continuation.finish() }
    }

    private var defaultsSuite = ""

    override func setUp() async throws {
        CrisisMarker.reset()
        defaultsSuite = "ferni.test.vision.\(UUID().uuidString)"
    }

    override func tearDown() async throws {
        CrisisMarker.reset()
        if !defaultsSuite.isEmpty {
            UserDefaults(suiteName: defaultsSuite)?.removePersistentDomain(forName: defaultsSuite)
        }
    }

    private func makeLiveSession() async -> (CallSession, FakeByteStreamRoom) {
        let room = FakeByteStreamRoom()
        let audio = CallSessionTests.FakeAudio()
        let defaults = UserDefaults(suiteName: defaultsSuite) ?? .standard
        let session = CallSession(
            fetchToken: { _ in CallToken(token: "tok", url: "wss://example.test", room: "r-vision", agentDispatched: true) },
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

    func testFlagOffStaysCompletelyInert() async {
        let (session, room) = await makeLiveSession()
        XCTAssertEqual(session.phase, .live)

        let sent = await session.sendLiveVisionFrame(
            data: Data([0xFF, 0xD8, 0xFF, 0xE0, 0x01, 0x02]),
            enabled: false,
            nowSec: 100.0
        )
        XCTAssertFalse(sent)
        XCTAssertTrue(room.byteStreams.isEmpty)
        XCTAssertTrue(room.sent.isEmpty)

        await session.end()
    }

    func testFullSizeFrameStreamsOverFerniVisionByteStreamWithPhotoSourceAndCappedHint() async {
        let (session, room) = await makeLiveSession()
        // 100 KB frame — well past LiveKit's 15 KiB reliable data-packet cap.
        let jpegBytes = Data(repeating: 0xD8, count: 100_000)
        let longHint = "  " + String(repeating: "a", count: 150) + "  "

        let sent = await session.sendLiveVisionFrame(
            data: jpegBytes,
            mimeType: "IMAGE/JPEG",
            source: .photo,
            captionHint: longHint,
            enabled: true,
            nowSec: 200.0
        )
        XCTAssertTrue(sent)
        XCTAssertTrue(room.sent.isEmpty)
        XCTAssertEqual(room.byteStreams.count, 1)

        let stream = room.byteStreams[0]
        XCTAssertEqual(stream.topic, LiveVisionGate.byteStreamTopic)
        XCTAssertEqual(stream.mimeType, "image/jpeg")
        XCTAssertEqual(stream.data, jpegBytes)
        XCTAssertEqual(stream.attributes["source"], "photo")
        XCTAssertEqual(stream.attributes["captionHint"]?.count, 120)

        await session.end()
    }

    func testFailsClosedWhenNoAgentParticipantCanReceiveByteStream() async {
        let (session, room) = await makeLiveSession()
        room.hasAgent = false
        let sent = await session.sendLiveVisionFrame(
            data: Data([0xFF, 0xD8, 0x10, 0x20]),
            source: .photo,
            enabled: true,
            nowSec: 300.0
        )
        XCTAssertFalse(sent)
        XCTAssertTrue(room.byteStreams.isEmpty)
        await session.end()
    }

    func testGateRejectsOversizedUnsupportedMimeThrottledAndDuplicateFrames() {
        var gate = LiveVisionGate()
        let frameA = Data([0xFF, 0xD8, 0x01, 0x02, 0x03])
        let frameB = Data([0xFF, 0xD8, 0x04, 0x05, 0x06])

        // Unsupported MIME and empty buffer fail closed.
        XCTAssertNil(gate.prepareFrame(data: Data(), enabled: true, hadCrisis: false, nowSec: 10.0))
        XCTAssertNil(gate.prepareFrame(data: frameA, mimeType: "image/gif", enabled: true, hadCrisis: false, nowSec: 10.0))

        // Over 337_500 raw bytes fails closed.
        let oversized = Data(repeating: 0xAB, count: 340_000)
        XCTAssertNil(gate.prepareFrame(data: oversized, enabled: true, hadCrisis: false, nowSec: 10.0))

        // First valid frame succeeds.
        XCTAssertNotNil(gate.prepareFrame(data: frameA, enabled: true, hadCrisis: false, nowSec: 10.0))

        // Within 1.2 s throttle window fails closed even for a distinct frame.
        XCTAssertNil(gate.prepareFrame(data: frameB, enabled: true, hadCrisis: false, nowSec: 10.8))

        // Duplicate bytes after throttle window still deduplicated.
        XCTAssertNil(gate.prepareFrame(data: frameA, enabled: true, hadCrisis: false, nowSec: 12.0))

        // Distinct frame after throttle window succeeds.
        let second = gate.prepareFrame(data: frameB, source: .screen, enabled: true, hadCrisis: false, nowSec: 12.0)
        XCTAssertEqual(second?.source, .screen)
        XCTAssertEqual(second?.data, frameB)
    }

    func testCrisisAndCallEndFailClosedImmediately() async {
        let (session, room) = await makeLiveSession()
        let frameA = Data([0xFF, 0xD8, 0x11, 0x22])
        let frameB = Data([0xFF, 0xD8, 0x33, 0x44])

        CrisisMarker.mark()
        let duringCrisis = await session.sendLiveVisionFrame(data: frameA, enabled: true, nowSec: 500.0)
        XCTAssertFalse(duringCrisis)
        XCTAssertTrue(room.byteStreams.isEmpty)

        await session.end()
        CrisisMarker.reset()
        let afterEnd = await session.sendLiveVisionFrame(data: frameB, enabled: true, nowSec: 505.0)
        XCTAssertFalse(afterEnd)
        XCTAssertTrue(room.byteStreams.isEmpty)
    }
}
