package ai.ferni.nativeapp

import ai.ferni.nativeapp.domain.EncryptedAuthTokenVault
import ai.ferni.nativeapp.domain.KeyValueStringStore
import ai.ferni.nativeapp.domain.SecretCipher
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
        var returnPlaintext = false
        override fun encrypt(plaintext: String): String? = when {
            shouldFailEncrypt -> null
            returnPlaintext -> plaintext
            else -> "enc:${plaintext.reversed()}"
        }

        override fun decrypt(ciphertext: String): String? =
            if (ciphertext.startsWith("enc:")) ciphertext.removePrefix("enc:").reversed() else null
    }

    @Test
    fun encryptedVaultStoresCiphertextNeverPlaintextAndRestoresAcrossRestart() {
        val store = MemoryStore()
        val cipher = ReversibleFakeCipher()
        val vault = EncryptedAuthTokenVault(cipher, store)

        val secretJwt = "header.payload.signature"
        assertTrue(vault.saveToken(secretJwt))

        val storedRaw = store.read(EncryptedAuthTokenVault.KEY_BEARER_TOKEN)
        assertNotEquals(secretJwt, storedRaw)
        assertFalse(storedRaw.orEmpty().contains(secretJwt))

        // Cold process restart reading the same encrypted backing store restores the token cleanly.
        val restartedVault = EncryptedAuthTokenVault(cipher, store)
        assertEquals(secretJwt, restartedVault.restoreToken())

        restartedVault.clear()
        assertNull(restartedVault.restoreToken())
        assertTrue(store.map.isEmpty())
    }

    @Test
    fun encryptedVaultFailsClosedOnCipherFailurePlaintextOrCorruptCiphertext() {
        val store = MemoryStore()
        val cipher = ReversibleFakeCipher().apply { shouldFailEncrypt = true }
        val vault = EncryptedAuthTokenVault(cipher, store)

        assertFalse(vault.saveToken("   "))
        assertFalse(vault.saveToken("header.payload.signature"))
        assertTrue(store.map.isEmpty())

        cipher.shouldFailEncrypt = false
        cipher.returnPlaintext = true
        assertFalse(vault.saveToken("header.payload.signature"))
        assertTrue(store.map.isEmpty())

        cipher.returnPlaintext = false
        store.write(EncryptedAuthTokenVault.KEY_BEARER_TOKEN, "corrupted-bytes-no-prefix")
        assertNull(vault.restoreToken())
        assertTrue(store.map.isEmpty())
    }
}
