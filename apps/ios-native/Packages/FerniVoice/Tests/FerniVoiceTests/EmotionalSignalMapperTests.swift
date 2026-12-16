import FerniDesign
import FerniKit
import Foundation
import XCTest
@testable import FerniVoice

/// Wire-mapping and runtime dispatch tests for `IOS_EMOTIONAL_HAPTICS` (#5379).
@MainActor
final class EmotionalSignalMapperTests: XCTestCase {

    // MARK: - Pure mapper

    func testMapsMemoryCallbackAndCelebrationAndBreakthrough() {
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "memory_callback", "quotedPhrase": "the orchard"]),
            EmotionalSignal(trigger: .memoryCallback)
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "humanization_signal", "signalType": "memory_callback"]),
            EmotionalSignal(trigger: .memoryCallback)
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "celebration", "celebrationType": "milestone"]),
            EmotionalSignal(trigger: .keyedMoment(.win))
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "humanization_signal", "signalType": "breakthrough"]),
            EmotionalSignal(trigger: .keyedMoment(.win))
        )
        XCTAssertNil(EmotionalSignalMapper.signal(from: ["type": "humanization_signal", "signalType": "concern_detected"]))
        XCTAssertNil(EmotionalSignalMapper.signal(from: ["type": "expression_update", "expression": "happy"]))
    }

    func testMapsBreathingAndGroundingOptInSemantics() {
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "breathing_exercise", "technique": "box"]),
            EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: false)
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "breathing_exercise", "userRequested": true]),
            EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: true)
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "breathing_exercise", "explicitOptIn": true]),
            EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: true)
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "breathing_exercise", "explicitOptIn": false]),
            EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: false)
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "grounding_breath"]),
            EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: false)
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "grounding_breath", "explicitOptIn": true]),
            EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: true)
        )
        // Non-boolean truthy numbers must not coerce to explicit opt-in.
        XCTAssertEqual(
            EmotionalSignalMapper.signal(from: ["type": "grounding_breath", "explicitOptIn": 1]),
            EmotionalSignal(trigger: .groundingRequest, explicitGroundingOptIn: false)
        )
    }

    func testMapsWhisperRegisterAttributesOnly() {
        XCTAssertEqual(
            EmotionalSignalMapper.signal(fromAttributes: ["lk.agent.register": "whisper"]),
            EmotionalSignal(trigger: .registerAttribute("whisper"))
        )
        XCTAssertEqual(
            EmotionalSignalMapper.signal(fromAttributes: ["ferni.register": "conspiratorial_whisper"]),
            EmotionalSignal(trigger: .registerAttribute("conspiratorial_whisper"))
        )
        XCTAssertNil(EmotionalSignalMapper.signal(fromAttributes: ["lk.agent.register": "warm"]))
        XCTAssertNil(EmotionalSignalMapper.signal(fromAttributes: ["lk.agent.state": "speaking"]))
    }

    // MARK: - CallSession runtime dispatch & crisis suppression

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

    private func until(_ condition: @autoclosure () -> Bool) async {
        let deadline = ContinuousClock.now + .seconds(10)
        while !condition(), ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertTrue(condition(), "timed out")
    }

    func testCallSessionDispatchesDataAndAttributeEmotionalSignalsAndStopsOnCrisis() async throws {
        let box = Box()
        let session = CallSession(
            fetchToken: { _ in CallToken(token: "t", url: "wss://x.test", room: "r", agentDispatched: true) },
            makeRoom: { let r = Room(); box.room = r; return r },
            audio: Audio(),
            defaults: UserDefaults(suiteName: "emotional-signals-\(UUID().uuidString)")!
        )
        var received: [EmotionalSignal] = []
        session.onEmotionalSignal = { received.append($0) }

        session.start()
        await until(session.phase == .live)
        let room = try XCTUnwrap(box.room)

        // 1. Register attribute without lk.agent.state must dispatch on transition into whisper,
        //    and must not re-fire on subsequent attribute snapshots while still whispering.
        room.c.yield(.agentAttributes(["lk.agent.register": "whisper"]))
        await until(received.count == 1)
        XCTAssertEqual(received[0], EmotionalSignal(trigger: .registerAttribute("whisper")))

        room.c.yield(.agentAttributes(["lk.agent.state": "speaking", "lk.agent.register": "whisper"]))
        await until(session.agentActivity == .speaking)
        XCTAssertEqual(received.count, 1, "Staying in whisper must not re-fire the emotional haptic cue")

        // Leaving and re-entering whisper fires again.
        room.c.yield(.agentAttributes(["lk.agent.state": "listening", "lk.agent.register": "warm"]))
        await until(session.agentActivity == .listening)
        room.c.yield(.agentAttributes(["lk.agent.register": "whisper"]))
        await until(received.count == 2)
        XCTAssertEqual(received[1], EmotionalSignal(trigger: .registerAttribute("whisper")))

        // 2. Data-channel memory_callback dispatches warmthSwell trigger.
        let memoryData = try JSONSerialization.data(withJSONObject: ["type": "memory_callback"])
        room.c.yield(.data(memoryData))
        await until(received.count == 3)
        XCTAssertEqual(received[2], EmotionalSignal(trigger: .memoryCallback))

        // 3. Crisis signal halts all further emotional signals on the call.
        let crisisData = try JSONSerialization.data(withJSONObject: [
            "type": "humanization_signal", "signalType": "concern_detected", "concernLevel": "crisis",
        ])
        room.c.yield(.data(crisisData))
        await until(CrisisMarker.thisCall)

        let winData = try JSONSerialization.data(withJSONObject: ["type": "celebration", "celebrationType": "milestone"])
        room.c.yield(.data(winData))
        room.c.yield(.agentAttributes(["lk.agent.register": "warm"]))
        room.c.yield(.agentAttributes(["lk.agent.register": "whisper"]))
        // Send a subsequent speech_state event and wait for it to prove the room events above were processed.
        let speechData = try JSONSerialization.data(withJSONObject: ["type": "speech_state", "innerType": "speech_start"])
        room.c.yield(.data(speechData))
        await until(session.isUserSpeaking)

        XCTAssertEqual(received.count, 3, "No emotional signal may dispatch after a crisis signal")
        await session.end()
    }
}
