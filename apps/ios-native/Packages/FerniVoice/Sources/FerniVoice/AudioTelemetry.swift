import Foundation
#if canImport(AVFAudio)
import AVFAudio
#endif

/// Physical audio route enum shared with the Ferni agent (`client-audio-telemetry.ts`).
/// No raw device names, serials, or PII ever leave the device.
public enum ClientAudioRoute: String, Sendable, Equatable, Codable {
    case airpods
    case headset
    case handset
    case speakerphone
    case carBluetooth = "car_bluetooth"
    case unknown
}

/// Lossy telemetry packet sent on LiveKit topic `ferni.audio_telemetry`.
public struct ClientAudioTelemetryPacket: Sendable, Equatable, Codable {
    public static let topic = "ferni.audio_telemetry"

    public let type: String
    public let audioRoute: ClientAudioRoute
    public let osAecActive: Bool
    public let micMuted: Bool
    public let webrtcRttMs: Int?
    public let jitterMs: Int?
    public let packetLossPct: Double?
    public let headGesture: HeadGestureCue?
    public let headYawDeg: Int?
    public let timestampMs: Int64

    public init(
        audioRoute: ClientAudioRoute,
        osAecActive: Bool = true,
        micMuted: Bool = false,
        webrtcRttMs: Int? = nil,
        jitterMs: Int? = nil,
        packetLossPct: Double? = nil,
        headGesture: HeadGestureCue? = nil,
        headYawDeg: Int? = nil,
        timestampMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)
    ) {
        self.type = "client_audio_telemetry"
        self.audioRoute = audioRoute
        self.osAecActive = osAecActive
        self.micMuted = micMuted
        self.webrtcRttMs = webrtcRttMs
        self.jitterMs = jitterMs
        self.packetLossPct = packetLossPct
        self.headGesture = headGesture
        self.headYawDeg = headYawDeg
        self.timestampMs = timestampMs
    }

    public func encodeJSON() throws -> Data {
        try JSONEncoder().encode(self)
    }
}

/// Pure route classifier (platform-independent so XCTest runs on macOS & iOS cleanly).
public enum AudioRouteClassifier {
    /// Classify an AVAudioSession output port type + optional local port name into `ClientAudioRoute`.
    /// The local port name is inspected strictly in-memory and never transmitted.
    public static func classify(portTypeRaw: String, localPortName: String? = nil) -> ClientAudioRoute {
        let lowerName = (localPortName ?? "").lowercased()
        if lowerName.contains("airpods") || lowerName.contains("beats") {
            return .airpods
        }

        switch portTypeRaw {
        case "CarAudio":
            return .carBluetooth
        case "BluetoothHFP", "BluetoothA2DP", "BluetoothLE":
            if lowerName.contains("car") || lowerName.contains("hands-free") || lowerName.contains("sync") {
                return .carBluetooth
            }
            return .headset
        case "Headphones", "HeadsetMic", "USBAudio":
            return .headset
        case "BuiltInReceiver":
            return .handset
        case "BuiltInSpeaker":
            return .speakerphone
        default:
            return .unknown
        }
    }

    #if os(iOS)
    public static func currentSystemRoute() -> ClientAudioRoute {
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
        guard let primary = outputs.first else { return .unknown }
        return classify(portTypeRaw: primary.portType.rawValue, localPortName: primary.portName)
    }
    #endif
}

/// Emits physical audio-route & mute telemetry over a `VoiceRoom`'s lossy data channel.
public actor AudioTelemetryEmitter {
    private weak var room: (any VoiceRoom)?
    private var lastSentRoute: ClientAudioRoute?
    private var lastSentMuted: Bool?
    private var lastSentGesture: HeadGestureCue?

    public init(room: any VoiceRoom) {
        self.room = room
    }

    /// Publish a telemetry packet if route/mute/gesture changed or `force == true`.
    public func publish(
        route: ClientAudioRoute,
        osAecActive: Bool = true,
        micMuted: Bool = false,
        webrtcRttMs: Int? = nil,
        jitterMs: Int? = nil,
        packetLossPct: Double? = nil,
        headGesture: HeadGestureCue? = nil,
        headYawDeg: Int? = nil,
        force: Bool = false
    ) async {
        guard let room else { return }
        if !force
            && route == lastSentRoute
            && micMuted == lastSentMuted
            && headGesture == lastSentGesture
            && webrtcRttMs == nil
        {
            return
        }
        lastSentRoute = route
        lastSentMuted = micMuted
        lastSentGesture = headGesture
        let packet = ClientAudioTelemetryPacket(
            audioRoute: route,
            osAecActive: osAecActive,
            micMuted: micMuted,
            webrtcRttMs: webrtcRttMs,
            jitterMs: jitterMs,
            packetLossPct: packetLossPct,
            headGesture: headGesture,
            headYawDeg: headYawDeg
        )
        guard let data = try? packet.encodeJSON() else { return }
        try? await room.sendLossy(data, topic: ClientAudioTelemetryPacket.topic)
    }
}
