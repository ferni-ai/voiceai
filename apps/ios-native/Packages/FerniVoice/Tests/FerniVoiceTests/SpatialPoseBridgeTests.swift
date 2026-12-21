import FerniKit
import Foundation
import XCTest
@testable import FerniVoice

/// Unit tests for AirPods spatial head-yaw LiveKit bridging, crisis recenter-to-0,
/// flag-off inertness, and TCC plist guard (#5383).
@MainActor
final class SpatialPoseBridgeTests: XCTestCase {
    private var defaultsSuite = ""

    override func setUp() async throws {
        CrisisMarker.reset()
        defaultsSuite = "ferni.test.spatial.\(UUID().uuidString)"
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
            fetchToken: { _ in CallToken(token: "tok", url: "wss://example.test", room: "r-spatial", agentDispatched: true) },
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
        let sent = await session.sendSpatialHeadYaw(HeadYawPacket(yawDeg: 25, ts: 1_000), enabled: false)
        XCTAssertFalse(sent)
        XCTAssertTrue(room.sent.isEmpty)

        let started = session.startAirPodsSpatialPose(enabled: false)
        XCTAssertFalse(started)
        await session.end()
    }

    func testValidHeadYawEncodesExactSpatialYawBridgeContract() async throws {
        let (session, room) = await makeLiveSession()
        let sent = await session.sendSpatialHeadYaw(HeadYawPacket(yawDeg: -140, ts: 4_200), enabled: true)
        XCTAssertTrue(sent)
        XCTAssertEqual(room.sent.count, 1)

        let decoded = try JSONDecoder().decode(HeadYawPacket.self, from: room.sent[0])
        XCTAssertEqual(decoded.type, "head_yaw")
        XCTAssertEqual(decoded.yawDeg, -90)
        XCTAssertEqual(decoded.ts, 4_200)
        await session.end()
    }

    func testCrisisBlocksYawAndRecenterSnapsToZero() async throws {
        let (session, room) = await makeLiveSession()
        CrisisMarker.mark()

        // Regular head yaw fails closed during crisis.
        let blocked = await session.sendSpatialHeadYaw(HeadYawPacket(yawDeg: 35, ts: 5_000), enabled: true)
        XCTAssertFalse(blocked)
        XCTAssertTrue(room.sent.isEmpty)

        // Recenter emits exactly one center (0 deg) packet while call is live so spatial panning resets.
        let recentered = await session.recenterSpatialPose(enabled: true, nowSec: 6.5)
        XCTAssertTrue(recentered)
        XCTAssertEqual(room.sent.count, 1)
        let decoded = try JSONDecoder().decode(HeadYawPacket.self, from: room.sent[0])
        XCTAssertEqual(decoded.type, "head_yaw")
        XCTAssertEqual(decoded.yawDeg, 0)
        XCTAssertEqual(decoded.ts, 6_500)

        await session.end()
        CrisisMarker.reset()
        let afterEnd = await session.sendSpatialHeadYaw(HeadYawPacket(yawDeg: 12, ts: 7_000), enabled: true)
        XCTAssertFalse(afterEnd)
    }

    func testStartAirPodsSpatialPoseFailsClosedWithoutMotionUsageDescription() async {
        let (session, _) = await makeLiveSession()
        // Test bundle declares no NSMotionUsageDescription, so startAirPodsSpatialPose must fail closed.
        XCTAssertFalse(CallSession.hasMotionUsageDescription(bundle: Bundle(for: Self.self)))
        XCTAssertFalse(session.startAirPodsSpatialPose(enabled: true, bundle: Bundle(for: Self.self)))
        await session.end()
    }

    func testSpatialPoseFlagDefaultsOffAndIgnoresLivingCraft() {
        XCTAssertFalse(SpatialPoseFlag.isOn(info: nil))
        XCTAssertFalse(SpatialPoseFlag.isOn(info: [:]))
        XCTAssertFalse(SpatialPoseFlag.isOn(info: ["FerniLivingCraft": "YES"]))
        XCTAssertFalse(SpatialPoseFlag.isOn(info: ["FerniSpatialPose": "NO"]))
        XCTAssertTrue(SpatialPoseFlag.isOn(info: ["FerniSpatialPose": "YES"]))
        XCTAssertTrue(SpatialPoseFlag.isOn(info: ["FerniSpatialPose": true]))
    }
}
