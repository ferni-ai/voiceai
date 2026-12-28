package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.VoiceCallToken
import ai.ferni.nativeapp.domain.VoiceJsonCodec
import ai.ferni.nativeapp.domain.VoiceTokenClient
import ai.ferni.nativeapp.domain.VoiceTokenException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.UUID

/** Fetches a LiveKit room token from `GET /token`, matching iOS `CallTokens.swift` and `token.ts`. */
class HttpVoiceTokenClient(
    private val baseUrl: String,
    private val roomIdFactory: () -> String = { "android-${UUID.randomUUID()}" },
) : VoiceTokenClient {
    override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String): VoiceCallToken =
        withContext(Dispatchers.IO) {
            val cleanToken = bearerToken?.trim().orEmpty()
            if (cleanToken.isEmpty()) throw VoiceTokenException("Sign in to start a voice call with Ferni.")
            val cleanBase = baseUrl.trimEnd('/')
            if (!cleanBase.startsWith("https://")) throw VoiceTokenException("Voice calling requires a secure connection.")

            val query = listOf(
                "room" to roomIdFactory(),
                "username" to "User",
                "persona_id" to personaId.trim().ifEmpty { "ferni" },
                "timezone" to timezone.trim().ifEmpty { "UTC" },
            ).joinToString("&") { (k, v) ->
                "${URLEncoder.encode(k, StandardCharsets.UTF_8.name())}=${URLEncoder.encode(v, StandardCharsets.UTF_8.name())}"
            }

            val connection = (URL("$cleanBase/token?$query").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer $cleanToken")
            }
            val cancelHandle = coroutineContext[Job]?.invokeOnCompletion { cause ->
                if (cause != null) runCatching { connection.disconnect() }
            }
            try {
                val status = connection.responseCode
                val stream = if (status in 200..299) connection.inputStream else connection.errorStream
                val body = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() }.orEmpty()
                if (status == HttpURLConnection.HTTP_UNAUTHORIZED || status == HttpURLConnection.HTTP_FORBIDDEN) {
                    throw VoiceTokenException("Sign in again to talk with Ferni.")
                }
                if (status !in 200..299) throw VoiceTokenException("Couldn't reach Ferni right now. Try again in a moment.")
                VoiceJsonCodec.parseTokenResponse(body)
            } finally {
                cancelHandle?.dispose()
                connection.disconnect()
            }
        }

    companion object {
        private const val TIMEOUT_MS = 10_000
    }
}
