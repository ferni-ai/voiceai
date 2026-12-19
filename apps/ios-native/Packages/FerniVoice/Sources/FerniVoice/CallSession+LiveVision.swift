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
    /// Sends one ephemeral camera or screen frame to Ferni over the active LiveKit room.
    /// Fails closed when the `LIVEKIT_VISION_TRACK` flag is off, during/after a crisis,
    /// when the call is not live, or when the frame is oversized, throttled, or duplicate.
    /// Frames stay strictly in memory and are never persisted.
    @discardableResult
    func sendLiveVisionFrame(
        data: Data,
        mimeType: String = "image/jpeg",
        source: LiveVisionSource = .camera,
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

        guard let payload = entry.gate.prepareFrame(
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

        guard let encoded = try? JSONEncoder().encode(payload) else { return false }
        do {
            try await activeRoom.send(encoded)
            return true
        } catch {
            Logger(subsystem: "com.sethdford.ferni", category: "call")
                .error("Live vision frame not sent: \(error.localizedDescription, privacy: .public)")
            return false
        }
    }

    /// Immediately clears in-memory live vision throttle/dedupe state (call on stop, background, or hang-up).
    func stopLiveVision() {
        LiveVisionSessionStore.entries[ObjectIdentifier(self)] = nil
    }
}
