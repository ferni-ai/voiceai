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

/** Persisted push token binding & pending-unbind state (encrypted at rest). */
interface PushBindingStore {
    fun readBoundUid(): String?
    fun readBoundToken(): String?
    fun readPendingUnbindToken(): String?
    fun saveBound(uid: String, token: String): Boolean
    fun clearBound()
    fun savePendingUnbind(token: String): Boolean
    fun clearPendingUnbind()
}

/**
 * Hardware-backed encrypted bearer token and push-binding vault.
 *
 * Fail-closed contract:
 * - Never writes plaintext tokens when encryption fails.
 * - Corrupt or key-invalidated ciphertext is wiped immediately on read and returns null.
 * - Sign-out wipes the session bearer token immediately while retaining any pending push
 *   unbind token encrypted until the server confirms deletion.
 */
class EncryptedAuthTokenVault(
    private val cipher: SecretCipher,
    private val store: KeyValueStringStore,
) : PushBindingStore {
    fun saveToken(token: String): Boolean = saveEncrypted(KEY_BEARER_TOKEN, token)

    fun restoreToken(): String? = restoreEncrypted(KEY_BEARER_TOKEN)

    fun clear() {
        store.remove(KEY_BEARER_TOKEN)
    }

    override fun readBoundUid(): String? = restoreEncrypted(KEY_PUSH_BOUND_UID)

    override fun readBoundToken(): String? = restoreEncrypted(KEY_PUSH_BOUND_TOKEN)

    override fun readPendingUnbindToken(): String? = restoreEncrypted(KEY_PUSH_PENDING_UNBIND)

    override fun saveBound(uid: String, token: String): Boolean {
        val okUid = saveEncrypted(KEY_PUSH_BOUND_UID, uid)
        val okToken = saveEncrypted(KEY_PUSH_BOUND_TOKEN, token)
        if (!okUid || !okToken) {
            clearBound()
            return false
        }
        return true
    }

    override fun clearBound() {
        store.remove(KEY_PUSH_BOUND_UID)
        store.remove(KEY_PUSH_BOUND_TOKEN)
    }

    override fun savePendingUnbind(token: String): Boolean = saveEncrypted(KEY_PUSH_PENDING_UNBIND, token)

    override fun clearPendingUnbind() {
        store.remove(KEY_PUSH_PENDING_UNBIND)
    }

    private fun saveEncrypted(key: String, value: String): Boolean {
        val clean = value.trim()
        if (clean.isEmpty()) return false
        val encrypted = cipher.encrypt(clean)?.trim().orEmpty()
        if (encrypted.isEmpty() || encrypted == clean) return false
        store.write(key, encrypted)
        return true
    }

    private fun restoreEncrypted(key: String): String? {
        val encrypted = store.read(key) ?: return null
        val plain = cipher.decrypt(encrypted)?.trim()
        if (plain.isNullOrEmpty()) {
            store.remove(key)
            return null
        }
        return plain
    }

    companion object {
        const val KEY_BEARER_TOKEN = "ferni.encrypted_bearer_token.v1"
        const val KEY_PUSH_BOUND_UID = "ferni.encrypted_push_bound_uid.v1"
        const val KEY_PUSH_BOUND_TOKEN = "ferni.encrypted_push_bound_token.v1"
        const val KEY_PUSH_PENDING_UNBIND = "ferni.encrypted_push_pending_unbind.v1"
    }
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
 * Persisted-binding coordinator seam for Android FCM registration against `/api/push/devices`.
 *
 * Safety & privacy guarantees:
 * - Gated off by default unless `enabled` (`BuildConfig.ANDROID_SUPERPOWERS_ENABLED`) is true.
 * - Persists `boundToken`/`boundUid` and `pendingUnbindToken` in the encrypted vault so process
 *   restarts and offline sign-out/crisis `DELETE` failures retry until the server confirms removal.
 * - Never registers during or after a crisis session (`hadCrisis == true`).
 */
class AndroidPushRegistrar(
    private val api: AndroidPushDeviceApi,
    private val enabled: Boolean,
    private val bundleId: String = DEFAULT_BUNDLE_ID,
    private val environment: String = DEFAULT_ENVIRONMENT,
    private val appVersion: String = DEFAULT_APP_VERSION,
    private var bindingStore: PushBindingStore? = null,
) {
    private var boundUid: String? = null
    private var boundToken: String? = null
    private var pendingUnbindToken: String? = null

    init {
        hydrateFromStore()
    }

    fun attachBindingStore(store: PushBindingStore) {
        bindingStore = store
        hydrateFromStore()
    }

    val registeredToken: String?
        get() = boundToken

    val registeredUid: String?
        get() = boundUid

    val hasPendingUnbind: Boolean
        get() = pendingUnbindToken != null

    suspend fun retryPendingUnbind(bearerToken: String?): Boolean {
        hydrateFromStore()
        val token = pendingUnbindToken ?: return true
        val cleanBearer = bearerToken?.trim().orEmpty()
        if (cleanBearer.isEmpty()) return false
        val removed = runCatching { api.unregister(cleanBearer, token) }.getOrDefault(false)
        if (removed) {
            pendingUnbindToken = null
            bindingStore?.clearPendingUnbind()
        }
        return removed
    }

    suspend fun syncToken(
        fcmToken: String?,
        bearerToken: String?,
        uid: String?,
        hadCrisis: Boolean,
    ): Boolean {
        hydrateFromStore()
        val cleanBearer = bearerToken?.trim().orEmpty()
        if (!enabled || hadCrisis || uid.isNullOrBlank() || cleanBearer.isEmpty()) {
            unregisterIfBound(cleanBearer)
            return false
        }
        retryPendingUnbind(cleanBearer)

        val cleanFcm = fcmToken?.trim().orEmpty()
        if (!isValidFcmToken(cleanFcm)) return false

        if (boundUid == uid && boundToken == cleanFcm) return true

        val previousToken = boundToken
        if (previousToken != null && previousToken != cleanFcm) {
            queueAndAttemptUnbind(previousToken, cleanBearer)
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
            bindingStore?.saveBound(uid, cleanFcm)
            if (pendingUnbindToken == cleanFcm) {
                pendingUnbindToken = null
                bindingStore?.clearPendingUnbind()
            }
        }
        return ok
    }

    suspend fun onSignOut(bearerToken: String?): Boolean =
        unregisterIfBound(bearerToken?.trim().orEmpty())

    suspend fun onCrisis(bearerToken: String?): Boolean =
        unregisterIfBound(bearerToken?.trim().orEmpty())

    private suspend fun unregisterIfBound(cleanBearer: String): Boolean {
        hydrateFromStore()
        val token = boundToken ?: pendingUnbindToken ?: return true
        boundUid = null
        boundToken = null
        bindingStore?.clearBound()
        return queueAndAttemptUnbind(token, cleanBearer)
    }

    private suspend fun queueAndAttemptUnbind(token: String, cleanBearer: String): Boolean {
        pendingUnbindToken = token
        bindingStore?.savePendingUnbind(token)
        if (cleanBearer.isEmpty()) return false
        val removed = runCatching { api.unregister(cleanBearer, token) }.getOrDefault(false)
        if (removed) {
            pendingUnbindToken = null
            bindingStore?.clearPendingUnbind()
        }
        return removed
    }

    private fun hydrateFromStore() {
        val store = bindingStore ?: return
        if (boundToken == null) {
            boundToken = store.readBoundToken()
            boundUid = store.readBoundUid()
        }
        if (pendingUnbindToken == null) {
            pendingUnbindToken = store.readPendingUnbindToken()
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
