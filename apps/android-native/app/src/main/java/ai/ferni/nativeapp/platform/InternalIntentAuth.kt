package ai.ferni.nativeapp.platform

import android.content.Intent
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/**
 * Per-process cryptographic nonce that authenticates internal `PendingIntent` actions
 * sent to exported `MainActivity` (Quick Settings Tile & ongoing call notification actions),
 * preventing third-party apps from spoofing `ACTION_HANG_UP`, `ACTION_TOGGLE_MUTE`, or `EXTRA_START_TALK`.
 */
object InternalIntentAuth {
    private const val EXTRA_NONCE: String = "ai.ferni.nativeapp.extra.INTERNAL_NONCE"

    private val processNonce: ByteArray = ByteArray(32).also { SecureRandom().nextBytes(it) }
    private val encodedNonce: String = Base64.getUrlEncoder().withoutPadding().encodeToString(processNonce)

    fun sign(intent: Intent): Intent = intent.putExtra(EXTRA_NONCE, encodedNonce)

    fun isAuthentic(intent: Intent?): Boolean {
        val candidate = intent?.getStringExtra(EXTRA_NONCE) ?: return false
        return MessageDigest.isEqual(candidate.toByteArray(Charsets.UTF_8), encodedNonce.toByteArray(Charsets.UTF_8))
    }
}
