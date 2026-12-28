import Foundation

/// Source of an ephemeral visual frame shared by the caller during a voice call.
/// Matches `src/agents/multi-agent/live-vision-context.ts` (`'camera' | 'screen' | 'photo'`).
public enum LiveVisionSource: String, Codable, Equatable, Sendable {
    case camera
    case screen
    case photo
}

/// Ephemeral raw image frame prepared for LiveKit Byte Stream delivery (`ferni.vision`).
/// Avoids LiveKit's 15 KiB reliable data-packet cap and unnecessary base64 overhead.
public struct LiveVisionFrame: Equatable, Sendable {
    public let data: Data
    public let mimeType: String
    public let source: LiveVisionSource
    public let captionHint: String?

    public init(
        data: Data,
        mimeType: String,
        source: LiveVisionSource = .photo,
        captionHint: String? = nil
    ) {
        self.data = data
        self.mimeType = mimeType
        self.source = source
        let trimmed = captionHint?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.captionHint = trimmed.isEmpty ? nil : String(trimmed.prefix(120))
    }

    public var attributes: [String: String] {
        var out: [String: String] = ["source": source.rawValue]
        if let captionHint {
            out["captionHint"] = captionHint
        }
        return out
    }
}

/// Pure, in-memory client gate for ephemeral live vision frames.
/// Enforces off-by-default flag gating, crisis suppression, MIME allowlist,
/// `<= 337_500` byte cap (~330 KiB), `>= 1.2 s` throttle, and FNV-1a dedupe.
/// Frames are never written to disk.
public struct LiveVisionGate: Sendable {
    public static let byteStreamTopic = "ferni.vision"
    public static let maxRawBytes = 337_500
    public static let minFrameIntervalSec: Double = 1.2
    public static let allowedMimeTypes: Set<String> = ["image/jpeg", "image/png", "image/webp"]

    private let minIntervalSec: Double
    private var lastAcceptedSec: Double?
    private var lastFingerprint: UInt32?

    public init(minIntervalSec: Double = defaultMinIntervalSec) {
        self.minIntervalSec = max(0.0, minIntervalSec)
    }

    public static let defaultMinIntervalSec: Double = minFrameIntervalSec

    public mutating func reset() {
        lastAcceptedSec = nil
        lastFingerprint = nil
    }

    /// Validate, throttle, and deduplicate one raw image buffer for `ferni.vision` Byte Stream delivery.
    /// Returns `nil` when gated off, in crisis, invalid, oversized, throttled, or duplicate.
    public mutating func prepareFrame(
        data: Data,
        mimeType: String = "image/jpeg",
        source: LiveVisionSource = .photo,
        captionHint: String? = nil,
        enabled: Bool,
        hadCrisis: Bool,
        nowSec: Double
    ) -> LiveVisionFrame? {
        if hadCrisis {
            reset()
            return nil
        }
        guard enabled, !data.isEmpty, data.count <= Self.maxRawBytes else { return nil }
        let normalizedMime = mimeType.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard Self.allowedMimeTypes.contains(normalizedMime) else { return nil }

        if let last = lastAcceptedSec, nowSec - last < minIntervalSec {
            return nil
        }

        let fp = Self.fnv1a(data)
        if lastFingerprint == fp { return nil }

        lastAcceptedSec = nowSec
        lastFingerprint = fp
        return LiveVisionFrame(
            data: data,
            mimeType: normalizedMime,
            source: source,
            captionHint: captionHint
        )
    }

    /// 32-bit FNV-1a sampled fingerprint over raw frame bytes.
    static func fnv1a(_ data: Data) -> UInt32 {
        var hash: UInt32 = 0x811c9dc5
        let step = max(1, data.count / 256)
        data.withUnsafeBytes { raw in
            var idx = 0
            while idx < raw.count {
                hash ^= UInt32(raw[idx])
                hash = hash &* 0x01000193
                idx += step
            }
        }
        return hash
    }
}
