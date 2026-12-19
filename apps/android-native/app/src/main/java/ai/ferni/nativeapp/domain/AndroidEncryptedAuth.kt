package ai.ferni.nativeapp.domain

/** Symmetric cipher abstraction backed by Android Keystore AES-256-GCM at runtime. */
interface SecretCipher {
    fun encrypt(plaintext: String): String?
    fun decrypt(ciphertext: String): String?
}

/** Minimal key-value backing store (SharedPreferences on device, in-memory in unit tests). */
interface KeyValueStringStore {
    fun read(key: String): String?
    fun write(key: String, value: String)
    fun remove(key: String)
}

/**
 * Hardware-backed encrypted bearer token vault.
 *
 * Fail-closed contract:
 * - Never writes plaintext tokens when encryption fails.
 * - Corrupt or key-invalidated ciphertext is wiped immediately on read and returns null.
 * - Sign-out and crisis resets wipe the stored ciphertext immediately.
 */
class EncryptedAuthTokenVault(
    private val cipher: SecretCipher,
    private val store: KeyValueStringStore,
) {
    fun saveToken(token: String): Boolean {
        val clean = token.trim()
        if (clean.isEmpty()) return false
        val encrypted = cipher.encrypt(clean)?.trim().orEmpty()
        if (encrypted.isEmpty() || encrypted == clean) return false
        store.write(KEY_BEARER_TOKEN, encrypted)
        return true
    }

    fun restoreToken(): String? {
        val encrypted = store.read(KEY_BEARER_TOKEN) ?: return null
        val plain = cipher.decrypt(encrypted)?.trim()
        if (plain.isNullOrEmpty()) {
            store.remove(KEY_BEARER_TOKEN)
            return null
        }
        return plain
    }

    fun clear() {
        store.remove(KEY_BEARER_TOKEN)
    }

    companion object {
        const val KEY_BEARER_TOKEN = "ferni.encrypted_bearer_token.v1"
    }
}

/** Outcome of a native Android Credential Manager / Google Sign-In request. */
sealed interface CredentialAuthResult {
    data class Success(val idToken: String) : CredentialAuthResult
    data object Cancelled : CredentialAuthResult
    data class Unavailable(val reason: String) : CredentialAuthResult
    data class Failed(val reason: String) : CredentialAuthResult
}

/**
 * Bridge contract for Google Play Services Credential Manager sign-in.
 * Keeps JVM unit tests free of Play Services runtime dependencies while giving
 * `CompanionViewModel` a single typed sign-in seam.
 */
interface GoogleCredentialAuthBridge {
    suspend fun requestIdToken(): CredentialAuthResult
}

/** Network contract for `POST|DELETE /api/push/devices` with `platform = "android"`. */
interface AndroidPushDeviceApi {
    suspend fun register(
        bearerToken: String,
        fcmToken: String,
        bundleId: String,
        environment: String,
        appVersion: String,
    ): Boolean

    suspend fun unregister(bearerToken: String, fcmToken: String): Boolean
}

/**
 * Coordinates Android FCM device registration against `/api/push/devices`.
 *
 * Safety & privacy guarantees:
 * - Gated off by default unless `enabled` (`BuildConfig.ANDROID_SUPERPOWERS_ENABLED`) is true.
 * - Never registers during or after a crisis session (`hadCrisis == true`), and actively
 *   unregisters any bound token when crisis triggers or the user signs out.
 * - Deduplicates identical `(uid, fcmToken)` registrations so activity resumes stay quiet.
 */
class AndroidPushRegistrar(
    private val api: AndroidPushDeviceApi,
    private val enabled: Boolean,
    private val bundleId: String = DEFAULT_BUNDLE_ID,
    private val environment: String = DEFAULT_ENVIRONMENT,
    private val appVersion: String = DEFAULT_APP_VERSION,
) {
    private var boundUid: String? = null
    private var boundToken: String? = null

    val registeredToken: String?
        get() = boundToken

    val registeredUid: String?
        get() = boundUid

    suspend fun syncToken(
        fcmToken: String?,
        bearerToken: String?,
        uid: String?,
        hadCrisis: Boolean,
    ): Boolean {
        val cleanBearer = bearerToken?.trim().orEmpty()
        if (!enabled || hadCrisis || uid.isNullOrBlank() || cleanBearer.isEmpty()) {
            unregisterIfBound(cleanBearer)
            return false
        }
        val cleanFcm = fcmToken?.trim().orEmpty()
        if (!isValidFcmToken(cleanFcm)) return false

        if (boundUid == uid && boundToken == cleanFcm) return true

        val previousToken = boundToken
        if (previousToken != null && previousToken != cleanFcm) {
            runCatching { api.unregister(cleanBearer, previousToken) }
        }

        val ok = runCatching {
            api.register(
                bearerToken = cleanBearer,
                fcmToken = cleanFcm,
                bundleId = bundleId,
                environment = environment,
                appVersion = appVersion,
            )
        }.getOrDefault(false)

        if (ok) {
            boundUid = uid
            boundToken = cleanFcm
        }
        return ok
    }

    suspend fun onSignOut(bearerToken: String?) {
        unregisterIfBound(bearerToken?.trim().orEmpty())
    }

    suspend fun onCrisis(bearerToken: String?) {
        unregisterIfBound(bearerToken?.trim().orEmpty())
    }

    private suspend fun unregisterIfBound(cleanBearer: String) {
        val token = boundToken ?: return
        boundUid = null
        boundToken = null
        if (cleanBearer.isNotEmpty()) {
            runCatching { api.unregister(cleanBearer, token) }
        }
    }

    companion object {
        const val DEFAULT_BUNDLE_ID = "ai.ferni.nativeapp"
        const val DEFAULT_ENVIRONMENT = "production"
        const val DEFAULT_APP_VERSION = "0.1.0"
        private val FCM_TOKEN_REGEX = Regex("^[A-Za-z0-9:_-]{80,400}$")

        fun isValidFcmToken(token: String): Boolean = FCM_TOKEN_REGEX.matches(token)
    }
}
