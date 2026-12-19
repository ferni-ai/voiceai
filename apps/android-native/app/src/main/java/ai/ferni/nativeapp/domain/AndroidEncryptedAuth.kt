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
 * Hardware-backed encrypted bearer token vault for native Android sessions.
 *
 * Fail-closed contract:
 * - Never writes plaintext tokens when encryption fails or returns plaintext.
 * - Corrupt or key-invalidated ciphertext is wiped immediately on read and returns null.
 * - Sign-out wipes the stored ciphertext immediately.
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
