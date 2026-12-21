package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.AndroidAuthSessionStore
import ai.ferni.nativeapp.domain.CompleteRitualResult
import ai.ferni.nativeapp.domain.EchoDotsBestPersistence
import ai.ferni.nativeapp.domain.KeepsakesPayload
import ai.ferni.nativeapp.domain.PlayAndRitualsStore
import ai.ferni.nativeapp.domain.PlayRitualsApiClient
import ai.ferni.nativeapp.domain.PlayRitualsJsonParser
import ai.ferni.nativeapp.domain.RitualsSnapshot
import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

/** HTTPS client for `/api/rituals` and `/api/keepsakes`, enforcing URL, token, ritualId, and response byte bounds. */
class HttpPlayRitualsClient(private val baseUrl: String) : PlayRitualsApiClient {
    override suspend fun fetchRituals(bearerToken: String): RitualsSnapshot? =
        request("GET", "/api/rituals", bearerToken)?.let(PlayRitualsJsonParser::parseRituals)

    override suspend fun completeRitual(ritualId: String, bearerToken: String): CompleteRitualResult {
        val cleanId = ritualId.trim()
        if (!PlayAndRitualsStore.isValidRitualId(cleanId)) return CompleteRitualResult(false, null)
        return request("POST", "/api/rituals/$cleanId/complete", bearerToken, "{}")
            ?.let(PlayRitualsJsonParser::parseCompleteRitual) ?: CompleteRitualResult(false, null)
    }

    override suspend fun fetchKeepsakes(bearerToken: String): KeepsakesPayload? =
        request("GET", "/api/keepsakes", bearerToken)?.let(PlayRitualsJsonParser::parseKeepsakes)

    private suspend fun request(method: String, path: String, bearerToken: String, jsonBody: String? = null): String? =
        withContext(Dispatchers.IO) {
            val cleanToken = bearerToken.trim()
            val target = runCatching { URL("${baseUrl.trimEnd('/')}$path") }.getOrNull()
            if (target == null || target.protocol != "https" || target.host.isNullOrBlank() ||
                !AndroidAuthSessionStore.isValidBearerToken(cleanToken)
            ) return@withContext null
            val conn = (target.openConnection() as HttpURLConnection).apply {
                requestMethod = method; connectTimeout = TIMEOUT_MS; readTimeout = TIMEOUT_MS; instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json"); setRequestProperty("Authorization", "Bearer $cleanToken")
                if (jsonBody != null) { doOutput = true; setRequestProperty("Content-Type", "application/json; charset=utf-8") }
            }
            val cancelHandle = coroutineContext[Job]?.invokeOnCompletion { if (it != null) runCatching { conn.disconnect() } }
            try {
                if (jsonBody != null) conn.outputStream.use { it.write(jsonBody.toByteArray(StandardCharsets.UTF_8)) }
                if (conn.responseCode !in 200..299) return@withContext null
                val out = ByteArrayOutputStream(); val buf = ByteArray(4096); var total = 0
                conn.inputStream?.use { s ->
                    while (true) {
                        val n = s.read(buf); if (n <= 0) break; total += n
                        if (total > MAX_RESPONSE_BYTES) return@withContext null
                        out.write(buf, 0, n)
                    }
                } ?: return@withContext null
                out.toString(StandardCharsets.UTF_8.name())
            } finally { cancelHandle?.dispose(); conn.disconnect() }
        }

    companion object {
        private const val TIMEOUT_MS = 10_000
        private const val MAX_RESPONSE_BYTES = 256 * 1024
    }
}

/** Per-account SharedPreferences persistence for Echo Dots personal best streak (non-PII integer only). */
class SharedPrefsEchoDotsPersistence(context: Context) : EchoDotsBestPersistence {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    override fun bestStreak(uid: String?): Int = if (uid.isNullOrBlank()) 0 else prefs.getInt(KEY_PREFIX + uid, 0).coerceAtLeast(0)
    override fun recordBest(uid: String?, streak: Int) { if (!uid.isNullOrBlank() && streak > bestStreak(uid)) prefs.edit().putInt(KEY_PREFIX + uid, streak).apply() }
    override fun forget(uid: String) { if (uid.isNotBlank()) prefs.edit().remove(KEY_PREFIX + uid).apply() }
    companion object { private const val PREFS_NAME = "ferni_play_progress"; private const val KEY_PREFIX = "echo_dots_best_" }
}
