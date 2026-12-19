package ai.ferni.nativeapp

import ai.ferni.nativeapp.domain.AndroidPushDeviceApi
import ai.ferni.nativeapp.domain.AndroidPushRegistrar
import ai.ferni.nativeapp.domain.EncryptedAuthTokenVault
import ai.ferni.nativeapp.domain.KeyValueStringStore
import ai.ferni.nativeapp.domain.SecretCipher
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidEncryptedAuthPushTest {
    private class MemoryStore : KeyValueStringStore {
        val map = mutableMapOf<String, String>()
        override fun read(key: String): String? = map[key]
        override fun write(key: String, value: String) { map[key] = value }
        override fun remove(key: String) { map.remove(key) }
    }

    private class ReversibleFakeCipher : SecretCipher {
        var shouldFailEncrypt = false
        override fun encrypt(plaintext: String): String? =
            if (shouldFailEncrypt) null else "enc:${plaintext.reversed()}"

        override fun decrypt(ciphertext: String): String? =
            if (ciphertext.startsWith("enc:")) ciphertext.removePrefix("enc:").reversed() else null
    }

    private class FakePushApi : AndroidPushDeviceApi {
        val registered = mutableListOf<Triple<String, String, String>>()
        val unregistered = mutableListOf<Pair<String, String>>()
        var registerSucceeds = true

        override suspend fun register(
            bearerToken: String,
            fcmToken: String,
            bundleId: String,
            environment: String,
            appVersion: String,
        ): Boolean {
            if (!registerSucceeds) return false
            registered.add(Triple(bearerToken, fcmToken, bundleId))
            return true
        }

        override suspend fun unregister(bearerToken: String, fcmToken: String): Boolean {
            unregistered.add(bearerToken to fcmToken)
            return true
        }
    }

    private val sampleFcmToken =
        "cFerniDeviceToken_0123456789:APA91b" + "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-".repeat(3)

    @Test
    fun encryptedVaultStoresCiphertextNeverPlaintextAndRestoresCleanly() {
        val store = MemoryStore()
        val cipher = ReversibleFakeCipher()
        val vault = EncryptedAuthTokenVault(cipher, store)

        val secretJwt = "header.payload.signature"
        assertTrue(vault.saveToken(secretJwt))

        val storedRaw = store.read(EncryptedAuthTokenVault.KEY_BEARER_TOKEN)
        assertNotEquals(secretJwt, storedRaw)
        assertFalse(storedRaw.orEmpty().contains(secretJwt))
        assertEquals(secretJwt, vault.restoreToken())

        vault.clear()
        assertNull(vault.restoreToken())
        assertTrue(store.map.isEmpty())
    }

    @Test
    fun encryptedVaultFailsClosedWhenCipherFailsAndWipesCorruptCiphertext() {
        val store = MemoryStore()
        val cipher = ReversibleFakeCipher().apply { shouldFailEncrypt = true }
        val vault = EncryptedAuthTokenVault(cipher, store)

        assertFalse(vault.saveToken("header.payload.signature"))
        assertTrue(store.map.isEmpty())

        store.write(EncryptedAuthTokenVault.KEY_BEARER_TOKEN, "corrupted-bytes-no-prefix")
        assertNull(vault.restoreToken())
        assertTrue(store.map.isEmpty())
    }

    @Test
    fun pushRegistrarIsGatedOffByDefault() = runBlocking {
        val api = FakePushApi()
        val registrar = AndroidPushRegistrar(api = api, enabled = false)

        assertFalse(registrar.syncToken(sampleFcmToken, "bearer-1", "uid-1", hadCrisis = false))
        assertTrue(api.registered.isEmpty())
        assertNull(registrar.registeredToken)
    }

    @Test
    fun pushRegistrarDeduplicatesValidTokensAndUnregistersOnCrisisAndSignOut() = runBlocking {
        val api = FakePushApi()
        val registrar = AndroidPushRegistrar(api = api, enabled = true)

        assertFalse(registrar.syncToken("too-short", "bearer-1", "uid-1", hadCrisis = false))
        assertTrue(api.registered.isEmpty())

        assertTrue(registrar.syncToken(sampleFcmToken, "bearer-1", "uid-1", hadCrisis = false))
        assertEquals(1, api.registered.size)
        // Duplicate sync for same uid + token does not hit network again.
        assertTrue(registrar.syncToken(sampleFcmToken, "bearer-1", "uid-1", hadCrisis = false))
        assertEquals(1, api.registered.size)

        // Crisis immediately unregisters and blocks subsequent registration.
        registrar.onCrisis("bearer-1")
        assertEquals(listOf("bearer-1" to sampleFcmToken), api.unregistered)
        assertNull(registrar.registeredToken)
        assertFalse(registrar.syncToken(sampleFcmToken, "bearer-1", "uid-1", hadCrisis = true))
        assertEquals(1, api.registered.size)

        // After recovery, re-register then sign out unregisters cleanly.
        assertTrue(registrar.syncToken(sampleFcmToken, "bearer-2", "uid-2", hadCrisis = false))
        assertEquals(2, api.registered.size)
        registrar.onSignOut("bearer-2")
        assertEquals(2, api.unregistered.size)
        assertNull(registrar.registeredUid)
    }
}
