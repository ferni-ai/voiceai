import Dispatch
import Foundation

/// Publishes call-start timing (`ferni.client_timing`, including `agentAudioTrackAt`)
/// and per-turn relative monotonic intervals (`ferni.turn_trace`, < 512B JSON) behind
/// `glassToGlassTracing` (default `false`). Uses `DispatchTime.uptimeNanoseconds` for
/// all intervals so wall-clock skew never produces negative or bogus durations. Zero PII.
@MainActor
public final class ClientTimingReporter {
    public static let clientTimingTopic = "ferni.client_timing"
    public static let turnTraceTopic = "ferni.turn_trace"
    public static let turnTraceVersion = 1
    public static let turnTraceMaxBytes = 512
    private static let maxTurnOffsetMs = 60_000

    public typealias UptimeNanos = @Sendable () -> UInt64
    public typealias WallEpochMs = @Sendable () -> Int

    public struct CallStartPayload: Codable, Sendable, Equatable {
        public let tapAt: Int?
        public let roomConnectedAt: Int?
        public let agentAudioTrackAt: Int?
        public let firstAudioHeardAt: Int?
        public let platform: String
    }

    public struct TurnTracePayload: Codable, Sendable, Equatable {
        public let v: Int
        public let turnSeq: Int
        public let traceId: String?
        public let platform: String
        public let micReleaseToAudioHeardMs: Int
        public let agentTrackToFirstFrameMs: Int?
        public let jitterBufferMs: Int?
        public let audioUnderrunCount: Int?
    }

    public let enabled: Bool
    private let uptimeNanos: UptimeNanos
    private let wallEpochMs: WallEpochMs
    private weak var room: (any VoiceRoom)?
    private var tapNanos: UInt64?
    private var tapEpochMs: Int?
    private var roomConnectedNanos: UInt64?
    private var agentAudioTrackNanos: UInt64?
    private var firstAudioHeardNanos: UInt64?
    private var callStartEmitted = false
    private var turnSeq = 0
    private var micReleaseNanos: UInt64?
    private var turnAgentTrackNanos: UInt64?
    private var pendingTraceId: String?
    private var pendingSendTask: Task<Void, Never>?

    public init(
        enabled: Bool = false,
        uptimeNanos: @escaping UptimeNanos = { DispatchTime.now().uptimeNanoseconds },
        wallEpochMs: @escaping WallEpochMs = { Int(Date().timeIntervalSince1970 * 1000) }
    ) {
        self.enabled = enabled
        self.uptimeNanos = uptimeNanos
        self.wallEpochMs = wallEpochMs
    }

    public func attach(room: any VoiceRoom) { if enabled { self.room = room } }
    public func detach() { room = nil; pendingSendTask = nil }

    public func recordTap() {
        guard enabled else { return }
        tapNanos = uptimeNanos(); tapEpochMs = wallEpochMs()
        roomConnectedNanos = nil; agentAudioTrackNanos = nil; firstAudioHeardNanos = nil
        callStartEmitted = false; turnSeq = 0
        micReleaseNanos = nil; turnAgentTrackNanos = nil; pendingTraceId = nil
    }

    public func recordRoomConnected() {
        guard enabled, roomConnectedNanos == nil else { return }
        roomConnectedNanos = uptimeNanos()
    }

    public func recordAgentAudioTrack() {
        guard enabled else { return }
        let now = uptimeNanos()
        if agentAudioTrackNanos == nil { agentAudioTrackNanos = now }
        if micReleaseNanos != nil, turnAgentTrackNanos == nil { turnAgentTrackNanos = now }
    }

    @discardableResult
    public func recordFirstAudioHeard() -> Data? {
        guard enabled, !callStartEmitted else { return nil }
        if firstAudioHeardNanos == nil { firstAudioHeardNanos = uptimeNanos() }
        return emitCallStart()
    }

    @discardableResult
    public func flushCallStartIfPending() -> Data? {
        guard enabled, !callStartEmitted, tapNanos != nil else { return nil }
        return emitCallStart()
    }

    public func recordMicRelease(traceId: String? = nil) {
        guard enabled else { return }
        turnSeq += 1
        micReleaseNanos = uptimeNanos()
        turnAgentTrackNanos = nil
        pendingTraceId = Self.sanitizeTraceId(traceId)
    }

    @discardableResult
    public func recordTurnFirstAudioHeard(jitterBufferMs: Int? = nil, audioUnderrunCount: Int? = nil) -> Data? {
        guard enabled, let micNanos = micReleaseNanos else { return nil }
        let now = uptimeNanos()
        let data = Self.encodeTurnTrace(
            turnSeq: turnSeq, traceId: pendingTraceId,
            micReleaseToAudioHeardMs: Self.deltaMs(from: micNanos, to: now),
            agentTrackToFirstFrameMs: turnAgentTrackNanos.map { Self.deltaMs(from: $0, to: now) },
            jitterBufferMs: jitterBufferMs, audioUnderrunCount: audioUnderrunCount
        )
        micReleaseNanos = nil; turnAgentTrackNanos = nil; pendingTraceId = nil
        if let data { publish(data, topic: Self.turnTraceTopic) }
        return data
    }

    public static func encodeCallStart(
        tapEpochMs: Int?, tapNanos: UInt64?, roomConnectedNanos: UInt64?,
        agentAudioTrackNanos: UInt64?, firstAudioHeardNanos: UInt64?
    ) -> Data? {
        let anchor: (UInt64) -> Int? = { moment in
            guard let baseEpoch = tapEpochMs, let baseNanos = tapNanos else { return nil }
            return baseEpoch + deltaMs(from: baseNanos, to: moment)
        }
        let payload = CallStartPayload(
            tapAt: tapEpochMs,
            roomConnectedAt: roomConnectedNanos.flatMap(anchor),
            agentAudioTrackAt: agentAudioTrackNanos.flatMap(anchor),
            firstAudioHeardAt: firstAudioHeardNanos.flatMap(anchor),
            platform: "ios"
        )
        guard let data = try? JSONEncoder().encode(payload), data.count <= turnTraceMaxBytes else { return nil }
        return data
    }

    public static func encodeTurnTrace(
        turnSeq: Int, traceId: String? = nil, micReleaseToAudioHeardMs: Int,
        agentTrackToFirstFrameMs: Int? = nil, jitterBufferMs: Int? = nil, audioUnderrunCount: Int? = nil
    ) -> Data? {
        guard turnSeq >= 1, micReleaseToAudioHeardMs >= 0, micReleaseToAudioHeardMs <= maxTurnOffsetMs else { return nil }
        let payload = TurnTracePayload(
            v: turnTraceVersion, turnSeq: turnSeq, traceId: sanitizeTraceId(traceId), platform: "ios",
            micReleaseToAudioHeardMs: micReleaseToAudioHeardMs,
            agentTrackToFirstFrameMs: agentTrackToFirstFrameMs.flatMap { $0 >= 0 && $0 <= maxTurnOffsetMs ? $0 : nil },
            jitterBufferMs: jitterBufferMs.flatMap { $0 >= 0 && $0 <= maxTurnOffsetMs ? $0 : nil },
            audioUnderrunCount: audioUnderrunCount.flatMap { $0 >= 0 ? $0 : nil }
        )
        guard let data = try? JSONEncoder().encode(payload), data.count <= turnTraceMaxBytes else { return nil }
        return data
    }

    private func emitCallStart() -> Data? {
        callStartEmitted = true
        guard let data = Self.encodeCallStart(
            tapEpochMs: tapEpochMs, tapNanos: tapNanos, roomConnectedNanos: roomConnectedNanos,
            agentAudioTrackNanos: agentAudioTrackNanos, firstAudioHeardNanos: firstAudioHeardNanos
        ) else { return nil }
        publish(data, topic: Self.clientTimingTopic)
        return data
    }

    private func publish(_ data: Data, topic: String) {
        guard let room else { return }
        let previous = pendingSendTask
        pendingSendTask = Task {
            await previous?.value
            try? await room.send(data, topic: topic)
        }
    }

    private static func deltaMs(from start: UInt64, to end: UInt64) -> Int {
        end >= start ? Int((end - start) / 1_000_000) : 0
    }

    private static func sanitizeTraceId(_ raw: String?) -> String? {
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
              trimmed.count == 32, trimmed != "00000000000000000000000000000000",
              trimmed.unicodeScalars.allSatisfy({ ($0.value >= 48 && $0.value <= 57) || ($0.value >= 97 && $0.value <= 102) })
        else { return nil }
        return trimmed
    }
}
