package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.AndroidPushDeviceApi
import ai.ferni.nativeapp.domain.KeyValueStringStore
import ai.ferni.nativeapp.domain.SecretCipher
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore AES-256-GCM cipher for encrypting session bearer tokens at rest.
 * Encodes `12-byte IV || ciphertext+tag` as Base64. Fails closed (returns null) on any keystore error.
 */
class AndroidKeystoreSecretCipher(
    private val keyAlias: String = DEFAULT_KEY_ALIAS,
) : SecretCipher {
    override fun encrypt(plaintext: String): String? = runCatching {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
        val iv = cipher.iv
        if (iv == null || iv.size != GCM_IV_LENGTH_BYTES) return null
        val encrypted = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
        val combined = ByteArray(iv.size + encrypted.size)
        System.arraycopy(iv, 0, combined, 0, iv.size)
        System.arraycopy(encrypted, 0, combined, iv.size, encrypted.size)
        Base64.encodeToString(combined, Base64.NO_WRAP)
    }.getOrNull()

    override fun decrypt(ciphertext: String): String? = runCatching {
        val combined = Base64.decode(ciphertext, Base64.NO_WRAP)
        if (combined.size <= GCM_IV_LENGTH_BYTES) return null
        val iv = combined.copyOfRange(0, GCM_IV_LENGTH_BYTES)
        val body = combined.copyOfRange(GCM_IV_LENGTH_BYTES, combined.size)
        val key = existingSecretKey() ?: return null
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
        String(cipher.doFinal(body), StandardCharsets.UTF_8)
    }.getOrNull()

    private fun existingSecretKey(): SecretKey? {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        return (keyStore.getEntry(keyAlias, null) as? KeyStore.SecretKeyEntry)?.secretKey
    }

    private fun getOrCreateSecretKey(): SecretKey {
        existingSecretKey()?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val DEFAULT_KEY_ALIAS = "ferni_auth_session_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_IV_LENGTH_BYTES = 12
        private const val GCM_TAG_BITS = 128
    }
}

/** Private SharedPreferences store holding only Keystore-encrypted ciphertext. */
class SharedPrefsStringStore(context: Context) : KeyValueStringStore {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun read(key: String): String? = prefs.getString(key, null)

    override fun write(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    override fun remove(key: String) {
        prefs.edit().remove(key).apply()
    }

    companion object {
        private const val PREFS_NAME = "ferni_encrypted_auth_vault"
    }
}

/** Factory wiring hardware-backed Android Keystore AES-256-GCM to private SharedPreferences. */
object AndroidSessionVaultFactory {
    fun create(context: Context): ai.ferni.nativeapp.domain.EncryptedAuthTokenVault =
        ai.ferni.nativeapp.domain.EncryptedAuthTokenVault(
            cipher = AndroidKeystoreSecretCipher(),
            store = SharedPrefsStringStore(context),
        )
}

/** HTTPS-only client for `POST|DELETE /api/push/devices` with `platform = "android"`. */
class HttpAndroidPushDeviceApi(
    private val baseUrl: String,
) : AndroidPushDeviceApi {
    override suspend fun register(
        bearerToken: String,
        fcmToken: String,
        bundleId: String,
        environment: String,
        appVersion: String,
    ): Boolean {
        val payload = JSONObject().apply {
            put("platform", "android")
            put("tokenKind", "fcm")
            put("token", fcmToken)
            put("bundleId", bundleId)
            put("environment", environment)
            put("appVersion", appVersion)
        }
        return send("POST", bearerToken, payload)
    }

    override suspend fun unregister(bearerToken: String, fcmToken: String): Boolean {
        val payload = JSONObject().apply { put("token", fcmToken) }
        return send("DELETE", bearerToken, payload)
    }

    private suspend fun send(method: String, bearerToken: String, payload: JSONObject): Boolean =
        withContext(Dispatchers.IO) {
            val cleanBase = baseUrl.trimEnd('/')
            if (!cleanBase.startsWith("https://")) return@withContext false
            val connection = (URL("$cleanBase/api/push/devices").openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                instanceFollowRedirects = false
                doOutput = true
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Authorization", "Bearer ${bearerToken.trim()}")
            }
            val cancelHandle = coroutineContext[Job]?.invokeOnCompletion { cause ->
                if (cause != null) runCatching { connection.disconnect() }
            }
            try {
                connection.outputStream.use { out ->
                    out.write(payload.toString().toByteArray(StandardCharsets.UTF_8))
                }
                connection.responseCode in 200..299
            } catch (_: Exception) {
                false
            } finally {
                cancelHandle?.dispose()
                connection.disconnect()
            }
        }

    companion object {
        private const val TIMEOUT_MS = 10_000
    }
}
