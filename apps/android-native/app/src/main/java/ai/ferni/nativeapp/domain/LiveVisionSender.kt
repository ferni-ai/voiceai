package ai.ferni.nativeapp.domain

import java.nio.charset.StandardCharsets
import java.util.Base64

/** Source of an ephemeral live visual frame shared by the caller during a voice call. */
enum class LiveVisionSource(val wireValue: String) {
    CAMERA("camera"),
    SCREEN("screen"),
}

/**
 * LiveKit data-channel payload for "Show Ferni" ephemeral visual frames.
 * Wire-compatible with `src/agents/multi-agent/live-vision-context.ts`.
 */
data class LiveVisionFramePayload(
    val mimeType: String,
    val base64: String,
    val source: String = LiveVisionSource.CAMERA.wireValue,
    val captionHint: String? = null,
) {
    fun toJsonString(): String {
        val sb = StringBuilder(base64.length + 128)
        sb.append("{\"type\":\"vision_frame\",\"mimeType\":\"")
        sb.append(escapeJson(mimeType))
        sb.append("\",\"base64\":\"")
        sb.append(escapeJson(base64))
        sb.append("\",\"source\":\"")
        sb.append(escapeJson(source))
        sb.append('"')
        if (!captionHint.isNullOrEmpty()) {
            sb.append(",\"captionHint\":\"")
            sb.append(escapeJson(captionHint))
            sb.append('"')
        }
        sb.append('}')
        return sb.toString()
    }

    fun toJsonBytes(): ByteArray = toJsonString().toByteArray(StandardCharsets.UTF_8)

    private fun escapeJson(value: String): String {
        val out = StringBuilder(value.length)
        for (ch in value) {
            when (ch) {
                '\\' -> out.append("\\\\")
                '"' -> out.append("\\\"")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> if (ch.code < 0x20) out.append("\\u%04x".format(ch.code)) else out.append(ch)
            }
        }
        return out.toString()
    }
}

/**
 * Pure in-memory client gate for ephemeral live vision frames.
 * Enforces off-by-default flag gating, crisis cutoff, MIME allowlist,
 * `<= 450_000` base64 char cap (~330 KB), `>= 1200 ms` throttle, and FNV-1a dedupe.
 */
class LiveVisionGate(
    private val minIntervalMs: Long = DEFAULT_MIN_INTERVAL_MS,
) {
    private var lastAcceptedMs: Long? = null
    private var lastFingerprint: Int? = null

    fun reset() {
        lastAcceptedMs = null
        lastFingerprint = null
    }

    fun prepareFrame(
        bytes: ByteArray,
        mimeType: String = "image/jpeg",
        source: LiveVisionSource = LiveVisionSource.CAMERA,
        captionHint: String? = null,
        enabled: Boolean,
        hadCrisis: Boolean,
        nowMs: Long,
    ): LiveVisionFramePayload? {
        if (hadCrisis) {
            reset()
            return null
        }
        if (!enabled || bytes.isEmpty()) return null
        val normalizedMime = mimeType.trim().lowercase()
        if (normalizedMime !in ALLOWED_MIME_TYPES) return null

        // Fast upper-bound check before allocating base64 string (4/3 expansion).
        if (((bytes.size + 2) / 3) * 4 > MAX_BASE64_LENGTH) return null

        val previous = lastAcceptedMs
        if (previous != null && nowMs - previous < minIntervalMs) return null

        val encoded = Base64.getEncoder().encodeToString(bytes)
        if (encoded.length > MAX_BASE64_LENGTH) return null

        val fp = fnv1a(encoded)
        if (lastFingerprint == fp) return null

        val cleanHint = captionHint?.trim()?.take(120)?.ifEmpty { null }
        lastAcceptedMs = nowMs
        lastFingerprint = fp
        return LiveVisionFramePayload(
            mimeType = normalizedMime,
            base64 = encoded,
            source = source.wireValue,
            captionHint = cleanHint,
        )
    }

    companion object {
        const val MAX_BASE64_LENGTH: Int = 450_000
        const val DEFAULT_MIN_INTERVAL_MS: Long = 1_200L
        val ALLOWED_MIME_TYPES: Set<String> = setOf("image/jpeg", "image/png", "image/webp")

        internal fun fnv1a(str: String): Int {
            var hash = 0x811c9dc5.toInt()
            val step = maxOf(1, str.length / 256)
            var idx = 0
            while (idx < str.length) {
                hash = hash xor str[idx].code
                hash *= 0x01000193
                idx += step
            }
            return hash
        }
    }
}
