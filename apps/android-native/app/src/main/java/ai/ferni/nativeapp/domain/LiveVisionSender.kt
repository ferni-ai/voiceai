package ai.ferni.nativeapp.domain

/** Source of an ephemeral visual frame shared by the caller during a voice call. */
enum class LiveVisionSource(val wireValue: String) {
    CAMERA("camera"),
    SCREEN("screen"),
    PHOTO("photo"),
}

/**
 * Ephemeral raw image frame prepared for LiveKit Byte Stream delivery (`ferni.vision`).
 * Avoids LiveKit's 15 KiB reliable data-packet limit and base64 inflation.
 * Wire-compatible with `src/agents/multi-agent/live-vision-context.ts`.
 */
class LiveVisionFrame(
    val bytes: ByteArray,
    val mimeType: String,
    val source: LiveVisionSource = LiveVisionSource.PHOTO,
    val captionHint: String? = null,
) {
    fun attributes(): Map<String, String> = buildMap {
        put("source", source.wireValue)
        if (!captionHint.isNullOrEmpty()) {
            put("captionHint", captionHint)
        }
    }
}

/**
 * Pure in-memory client gate for ephemeral live vision frames.
 * Enforces off-by-default flag gating, crisis cutoff, MIME allowlist,
 * `<= 337_500` byte cap (~330 KiB), `>= 1200 ms` throttle, and FNV-1a dedupe.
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
        source: LiveVisionSource = LiveVisionSource.PHOTO,
        captionHint: String? = null,
        enabled: Boolean,
        hadCrisis: Boolean,
        nowMs: Long,
    ): LiveVisionFrame? {
        if (hadCrisis) {
            reset()
            return null
        }
        if (!enabled || bytes.isEmpty() || bytes.size > MAX_RAW_BYTES) return null
        val normalizedMime = mimeType.trim().lowercase()
        if (normalizedMime !in ALLOWED_MIME_TYPES) return null

        val previous = lastAcceptedMs
        if (previous != null && nowMs - previous < minIntervalMs) return null

        val fp = fnv1a(bytes)
        if (lastFingerprint == fp) return null

        val cleanHint = captionHint?.trim()?.take(120)?.ifEmpty { null }
        lastAcceptedMs = nowMs
        lastFingerprint = fp
        return LiveVisionFrame(
            bytes = bytes,
            mimeType = normalizedMime,
            source = source,
            captionHint = cleanHint,
        )
    }

    companion object {
        const val BYTE_STREAM_TOPIC: String = "ferni.vision"
        const val MAX_RAW_BYTES: Int = 337_500
        const val DEFAULT_MIN_INTERVAL_MS: Long = 1_200L
        val ALLOWED_MIME_TYPES: Set<String> = setOf("image/jpeg", "image/png", "image/webp")

        internal fun fnv1a(bytes: ByteArray): Int {
            var hash = 0x811c9dc5.toInt()
            val step = maxOf(1, bytes.size / 256)
            var idx = 0
            while (idx < bytes.size) {
                hash = hash xor (bytes[idx].toInt() and 0xff)
                hash *= 0x01000193
                idx += step
            }
            return hash
        }
    }
}
