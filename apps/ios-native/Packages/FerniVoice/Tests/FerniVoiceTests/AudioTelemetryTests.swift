import Foundation
import XCTest
@testable import FerniVoice

private final class FakeTelemetryRoom: VoiceRoom, @unchecked Sendable {
    let events: AsyncStream<RoomEvent> = AsyncStream { $0.finish() }
    var sent: [(data: Data, topic: String)] = []

    func connect(url: String, token: String) async throws {}
    func setMicrophone(enabled: Bool) async throws {}
    func send(_ data: Data) async throws { sent.append((data, "")) }
    func sendLossy(_ data: Data, topic: String) async throws { sent.append((data, topic)) }
    func disconnect() async {}
}

final class AudioTelemetryTests: XCTestCase {
    func testClassifiesSystemPortTypesIntoCoarseRoutes() {
        XCTAssertEqual(
            AudioRouteClassifier.classify(portTypeRaw: "BluetoothA2DP", localPortName: "Seth's AirPods Pro"),
            .airpods
        )
        XCTAssertEqual(
            AudioRouteClassifier.classify(portTypeRaw: "BuiltInSpeaker", localPortName: "Speaker"),
            .speakerphone
        )
        XCTAssertEqual(
            AudioRouteClassifier.classify(portTypeRaw: "BuiltInReceiver", localPortName: "Receiver"),
            .handset
        )
        XCTAssertEqual(
            AudioRouteClassifier.classify(portTypeRaw: "CarAudio", localPortName: "CarPlay"),
            .carBluetooth
        )
        XCTAssertEqual(
            AudioRouteClassifier.classify(portTypeRaw: "Headphones", localPortName: "Wired"),
            .headset
        )
    }

    func testEmitterPublishesDeduplicatedLossyJsonOnAudioTelemetryTopic() async throws {
        let room = FakeTelemetryRoom()
        let emitter = AudioTelemetryEmitter(room: room)

        await emitter.publish(route: .airpods, osAecActive: true, micMuted: false)
        // Duplicate route/mute with no RTT change is deduplicated
        await emitter.publish(route: .airpods, osAecActive: true, micMuted: false)
        // Route switches to car_bluetooth with RTT -> emitted
        await emitter.publish(route: .carBluetooth, osAecActive: false, micMuted: false, webrtcRttMs: 310, jitterMs: 44)

        XCTAssertEqual(room.sent.count, 2)
        XCTAssertEqual(room.sent[0].topic, ClientAudioTelemetryPacket.topic)
        XCTAssertEqual(room.sent[1].topic, ClientAudioTelemetryPacket.topic)

        let decoded = try JSONDecoder().decode(ClientAudioTelemetryPacket.self, from: room.sent[1].data)
        XCTAssertEqual(decoded.type, "client_audio_telemetry")
        XCTAssertEqual(decoded.audioRoute, .carBluetooth)
        XCTAssertEqual(decoded.osAecActive, false)
        XCTAssertEqual(decoded.webrtcRttMs, 310)
        XCTAssertEqual(decoded.jitterMs, 44)
    }
}
