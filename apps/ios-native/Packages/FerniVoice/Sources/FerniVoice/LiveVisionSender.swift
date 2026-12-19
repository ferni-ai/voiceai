import Foundation

/// Source of an ephemeral live visual frame shared by the caller during a voice call.
/// Matches `src/agents/multi-agent/live-vision-context.ts` (`'camera' | 'screen'`).
public enum LiveVisionSource: String, Codable, Equatable, Sendable {
    case camera
    case screen
}

/// LiveKit data-channel payload for "Show Ferni" ephemeral visual frames.
/// Wire-compatible with `src/agents/multi-agent/live-vision-context.ts`.
public struct LiveVisionFramePayload: Codable, Equatable, Sendable {
    public let type: String
    public let mimeType: String
    public let base64: String
    public let source: String
    public let captionHint: String?

    public init(
        mimeType: String,
        base64: String,
        source: LiveVisionSource = .camera,
        captionHint: String? = nil
    ) {
        self.type = "vision_frame"
        self.mimeType = mimeType
        self.base64 = base64
        self.source = source.rawValue
        let trimmed = captionHint?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.captionHint = trimmed.isEmpty ? nil : String(trimmed.prefix(120))
    }
}

/// Pure, in-memory client gate for ephemeral live vision frames.
/// Enforces off-by-default flag gating, crisis suppression, MIME allowlist,
/// `<= 450_000` base64 char cap (~330 KB), `>= 1.2 s` throttle, and FNV-1a dedupe.
/// Frames are never written to disk.
public struct LiveVisionGate: Sendable {
    public static let maxBase64Length = 450_000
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

    /// Validate, throttle, deduplicate, and wrap one raw image buffer into a wire payload.
    /// Returns `nil` when gated off, in crisis, invalid, oversized, throttled, or duplicate.
    public mutating func prepareFrame(
        data: Data,
        mimeType: String = "image/jpeg",
        source: LiveVisionSource = .camera,
        captionHint: String? = nil,
        enabled: Bool,
        hadCrisis: Bool,
        nowSec: Double
    ) -> LiveVisionFramePayload? {
        if hadCrisis {
            reset()
            return nil
        }
        guard enabled, !data.isEmpty else { return nil }
        let normalizedMime = mimeType.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard Self.allowedMimeTypes.contains(normalizedMime) else { return nil }

        // Fast upper-bound check before allocating the base64 string (4/3 expansion).
        if ((data.count + 2) / 3) * 4 > Self.maxBase64Length { return nil }

        if let last = lastAcceptedSec, nowSec - last < minIntervalSec {
            return nil
        }

        let base64 = data.base64EncodedString()
        guard base64.count <= Self.maxBase64Length else { return nil }

        let fp = Self.fnv1a(base64)
        if lastFingerprint == fp { return nil }

        lastAcceptedSec = nowSec
        lastFingerprint = fp
        return LiveVisionFramePayload(
            mimeType: normalizedMime,
            base64: base64,
            source: source,
            captionHint: captionHint
        )
    }

    /// 32-bit FNV-1a sampled fingerprint mirroring `live-vision-context.ts`.
    static func fnv1a(_ str: String) -> UInt32 {
        let bytes = Array(str.utf8)
        var hash: UInt32 = 0x811c9dc5
        let step = max(1, bytes.count / 256)
        var idx = 0
        while idx < bytes.count {
            hash ^= UInt32(bytes[idx])
            hash = hash &* 0x01000193
            idx += step
        }
        return hash
    }
}
