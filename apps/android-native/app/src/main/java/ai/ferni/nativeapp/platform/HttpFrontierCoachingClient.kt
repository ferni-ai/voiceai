package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.AndroidAuthSessionStore
import ai.ferni.nativeapp.domain.FrontierCoachingClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

/** Bounded HTTPS client for Ferni's Frontier Coaching Studio routes (`#5382`). */
class HttpFrontierCoachingClient(private val baseUrl: String) : FrontierCoachingClient {
    override suspend fun postJson(path: String, jsonBody: String, bearerToken: String): Pair<Int, String>? =
        withContext(Dispatchers.IO) {
            val cleanToken = bearerToken.trim()
            if (!path.startsWith("/") || path.startsWith("//")) return@withContext null
            val target = runCatching { URL("${baseUrl.trimEnd('/')}$path") }.getOrNull()
            if (target == null || target.protocol != "https" || target.host.isNullOrBlank() ||
                !AndroidAuthSessionStore.isValidBearerToken(cleanToken)
            ) {
                return@withContext null
            }
            val conn = (target.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                instanceFollowRedirects = false
                doOutput = true
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Authorization", "Bearer $cleanToken")
            }
            val cancelHandle = coroutineContext[Job]?.invokeOnCompletion { if (it != null) runCatching { conn.disconnect() } }
            try {
                conn.outputStream.use { it.write(jsonBody.toByteArray(StandardCharsets.UTF_8)) }
                val status = conn.responseCode
                if (status !in 200..299) return@withContext status to ""
                val out = ByteArrayOutputStream()
                val buf = ByteArray(4096)
                var total = 0
                conn.inputStream?.use { s ->
                    while (true) {
                        val n = s.read(buf); if (n <= 0) break; total += n
                        if (total > MAX_RESPONSE_BYTES) return@withContext null
                        out.write(buf, 0, n)
                    }
                }
                status to out.toString(StandardCharsets.UTF_8.name())
            } finally {
                cancelHandle?.dispose()
                conn.disconnect()
            }
        }

    companion object {
        private const val TIMEOUT_MS = 10_000
        private const val MAX_RESPONSE_BYTES = 256 * 1024
    }
}
