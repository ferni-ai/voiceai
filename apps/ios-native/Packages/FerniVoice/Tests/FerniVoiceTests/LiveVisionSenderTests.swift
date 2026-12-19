import FerniKit
import Foundation
import XCTest
@testable import FerniVoice

/// Unit tests for ephemeral "Show Ferni" live vision frame encoding, throttling,
/// size caps, flag-off inertness, and crisis cutoff (#5383).
@MainActor
final class LiveVisionSenderTests: XCTestCase {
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

    private func makeLiveSession() async -> (CallSession, CallSessionTests.FakeRoom) {
        let room = CallSessionTests.FakeRoom(agentOnConnect: ["lk.agent.state": "listening"])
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
        XCTAssertTrue(room.sent.isEmpty)

        await session.end()
    }

    func testValidFrameEncodesExactBackendContractAndCapsCaptionHint() async throws {
        let (session, room) = await makeLiveSession()
        let jpegBytes = Data([0xFF, 0xD8, 0xFF, 0xE0, 0x10, 0x20, 0x30])
        let longHint = "  " + String(repeating: "a", count: 150) + "  "

        let sent = await session.sendLiveVisionFrame(
            data: jpegBytes,
            mimeType: "IMAGE/JPEG",
            source: .camera,
            captionHint: longHint,
            enabled: true,
            nowSec: 200.0
        )
        XCTAssertTrue(sent)
        XCTAssertEqual(room.sent.count, 1)

        let decoded = try JSONDecoder().decode(LiveVisionFramePayload.self, from: room.sent[0])
        XCTAssertEqual(decoded.type, "vision_frame")
        XCTAssertEqual(decoded.mimeType, "image/jpeg")
        XCTAssertEqual(decoded.base64, jpegBytes.base64EncodedString())
        XCTAssertEqual(decoded.source, "camera")
        XCTAssertEqual(decoded.captionHint?.count, 120)

        await session.end()
    }

    func testGateRejectsOversizedUnsupportedMimeThrottledAndDuplicateFrames() {
        var gate = LiveVisionGate()
        let frameA = Data([0xFF, 0xD8, 0x01, 0x02, 0x03])
        let frameB = Data([0xFF, 0xD8, 0x04, 0x05, 0x06])

        // Unsupported MIME and empty buffer fail closed.
        XCTAssertNil(gate.prepareFrame(data: Data(), enabled: true, hadCrisis: false, nowSec: 10.0))
        XCTAssertNil(gate.prepareFrame(data: frameA, mimeType: "image/gif", enabled: true, hadCrisis: false, nowSec: 10.0))

        // Over 450_000 base64 chars (~337_500 raw bytes) fails closed.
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
        XCTAssertEqual(second?.source, "screen")
        XCTAssertEqual(second?.base64, frameB.base64EncodedString())
    }

    func testCrisisAndCallEndFailClosedImmediately() async {
        let (session, room) = await makeLiveSession()
        let frameA = Data([0xFF, 0xD8, 0x11, 0x22])
        let frameB = Data([0xFF, 0xD8, 0x33, 0x44])

        CrisisMarker.mark()
        let duringCrisis = await session.sendLiveVisionFrame(data: frameA, enabled: true, nowSec: 500.0)
        XCTAssertFalse(duringCrisis)
        XCTAssertTrue(room.sent.isEmpty)

        await session.end()
        CrisisMarker.reset()
        let afterEnd = await session.sendLiveVisionFrame(data: frameB, enabled: true, nowSec: 505.0)
        XCTAssertFalse(afterEnd)
        XCTAssertTrue(room.sent.isEmpty)
    }
}
