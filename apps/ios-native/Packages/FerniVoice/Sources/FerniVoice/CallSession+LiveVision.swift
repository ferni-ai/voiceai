import FerniKit
import Foundation
import os

@MainActor
private enum LiveVisionSessionStore {
    struct Entry {
        var roomName: String?
        var gate: LiveVisionGate
    }

    static var entries: [ObjectIdentifier: Entry] = [:]
}

public extension CallSession {
    /// Sends one ephemeral visual frame to Ferni over an agent-targeted LiveKit Byte Stream
    /// (`ferni.vision`), bypassing the 15 KiB reliable data-packet cap and never broadcasting
    /// to guests or secondary devices. Fails closed when `LIVEKIT_VISION_TRACK` is off,
    /// during/after a crisis, when the call is not live, when no agent is present, or when
    /// the frame is oversized, throttled, or duplicate. Frames stay strictly in memory.
    @discardableResult
    func sendLiveVisionFrame(
        data: Data,
        mimeType: String = "image/jpeg",
        source: LiveVisionSource = .photo,
        captionHint: String? = nil,
        enabled: Bool,
        nowSec: Double = Date().timeIntervalSince1970
    ) async -> Bool {
        let key = ObjectIdentifier(self)
        let crisis = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        if crisis || phase != .live || !enabled {
            LiveVisionSessionStore.entries[key] = nil
            return false
        }
        guard let activeRoom = room else {
            LiveVisionSessionStore.entries[key] = nil
            return false
        }

        var entry = LiveVisionSessionStore.entries[key]
            ?? LiveVisionSessionStore.Entry(roomName: roomName, gate: LiveVisionGate())
        if entry.roomName != roomName {
            entry = LiveVisionSessionStore.Entry(roomName: roomName, gate: LiveVisionGate())
        }

        guard let frame = entry.gate.prepareFrame(
            data: data,
            mimeType: mimeType,
            source: source,
            captionHint: captionHint,
            enabled: enabled,
            hadCrisis: crisis,
            nowSec: nowSec
        ) else {
            LiveVisionSessionStore.entries[key] = entry
            return false
        }
        LiveVisionSessionStore.entries[key] = entry

        do {
            return try await activeRoom.sendByteStream(
                frame.data,
                topic: LiveVisionGate.byteStreamTopic,
                mimeType: frame.mimeType,
                attributes: frame.attributes
            )
        } catch {
            Logger(subsystem: "com.sethdford.ferni", category: "call")
                .error("Live vision byte stream not sent: \(error.localizedDescription, privacy: .public)")
            return false
        }
    }

    /// Immediately clears in-memory live vision throttle/dedupe state (call on stop, background, or hang-up).
    func stopLiveVision() {
        LiveVisionSessionStore.entries[ObjectIdentifier(self)] = nil
    }
}
