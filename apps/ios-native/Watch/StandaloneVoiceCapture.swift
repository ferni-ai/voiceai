#if FERNI_SENSOR_PACK
import AVFoundation
import Foundation

public struct WatchVoiceMemoEnvelope: Codable, Sendable, Equatable {
    public let memoId: String
    public let recordedAtIso: String
    public let durationSeconds: Double
    public let lteStandalone: Bool

    public init(memoId: String = UUID().uuidString, durationSeconds: Double, now: Date = Date()) {
        self.memoId = memoId
        self.recordedAtIso = ISO8601DateFormatter().string(from: now)
        self.durationSeconds = max(0, min(durationSeconds, 180))
        self.lteStandalone = true
    }
}

public enum WatchCaptureError: Error, Sendable, Equatable {
    case featureDisabled
    case microphoneDenied
    case activeRecordingMissing
}

/// Standalone Apple Watch LTE voice capture for quick notes away from iPhone.
/// Gated by `FerniWatchStandaloneLTE` (off by default) so companion-only builds stay unchanged.
@MainActor
public final class StandaloneWatchVoiceCapture {
    private let bundle: Bundle
    private var recorder: AVAudioRecorder?
    private var activeFileURL: URL?
    private var startedAt: Date?

    public init(bundle: Bundle = .main) {
        self.bundle = bundle
    }

    public func isEnabled() -> Bool {
        if let boolVal = bundle.object(forInfoDictionaryKey: "FerniWatchStandaloneLTE") as? Bool {
            return boolVal
        }
        guard let strVal = bundle.object(forInfoDictionaryKey: "FerniWatchStandaloneLTE") as? String else {
            return false
        }
        return ["1", "true", "yes", "on"].contains(strVal.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
    }

    public func startMemoCapture() async throws -> URL {
        guard isEnabled() else { throw WatchCaptureError.featureDisabled }
        let granted = await AVAudioApplication.requestRecordPermission()
        guard granted else { throw WatchCaptureError.microphoneDenied }

        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .spokenAudio)
        try session.setActive(true)

        let fileURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ferni-watch-memo-\(UUID().uuidString).m4a")
        let settings: [String: Any] = [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: 24_000,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
        ]
        let audioRecorder = try AVAudioRecorder(url: fileURL, settings: settings)
        audioRecorder.record(forDuration: 180)
        self.recorder = audioRecorder
        self.activeFileURL = fileURL
        self.startedAt = Date()
        return fileURL
    }

    /// Finishes capture, builds metadata envelope, and deletes the temporary audio file after upload.
    public func finishAndDiscardTemporaryFile() throws -> WatchVoiceMemoEnvelope {
        guard let url = activeFileURL, let started = startedAt else {
            throw WatchCaptureError.activeRecordingMissing
        }
        recorder?.stop()
        let duration = Date().timeIntervalSince(started)
        recorder = nil
        activeFileURL = nil
        startedAt = nil
        try? FileManager.default.removeItem(at: url)
        return WatchVoiceMemoEnvelope(durationSeconds: duration)
    }
}
#endif
