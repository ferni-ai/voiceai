package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.platform.CallAudioRouter
import ai.ferni.nativeapp.platform.NoOpCallAudioRouter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Token response from `GET /token` (`src/servers/api/routes/token.ts`), matching iOS `CallToken.swift`. */
data class VoiceCallToken(
    val token: String,
    val url: String,
    val room: String,
    val agentDispatched: Boolean,
)

class VoiceTokenException(message: String) : Exception(message)

interface VoiceTokenClient {
    suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String): VoiceCallToken
}

sealed class VoiceRoomEvent {
    data object Connected : VoiceRoomEvent()
    data object AgentJoined : VoiceRoomEvent()
    data object Reconnecting : VoiceRoomEvent()
    data object Reconnected : VoiceRoomEvent()
    data class DataMessage(val payload: String) : VoiceRoomEvent()
    /** The agent's current speech level (`0..1`) as the LiveKit client reports it. */
    data class AgentAudioLevel(val level: Float) : VoiceRoomEvent()
    data class Disconnected(val reason: String? = null) : VoiceRoomEvent()
}

interface VoiceRoomClient {
    suspend fun connect(url: String, token: String, onEvent: suspend (VoiceRoomEvent) -> Unit)
    suspend fun setMicrophoneEnabled(enabled: Boolean)
    suspend fun sendByteStream(
        data: ByteArray,
        topic: String,
        mimeType: String,
        attributes: Map<String, String> = emptyMap(),
    ): Boolean = false
    suspend fun publishLossyData(data: ByteArray, topic: String = SpatialPoseGate.SPATIAL_POSE_TOPIC) = Unit
    suspend fun disconnect()
}

sealed class VoiceSignal {
    data class ConversationEnd(val reason: String?, val delayMs: Long?) : VoiceSignal()
    data object ConversationEndHold : VoiceSignal()
    data object ConversationContinue : VoiceSignal()
    data object Crisis : VoiceSignal()
    data class Expression(val expression: AvatarExpression) : VoiceSignal()
}

/** Single-pass recursive-descent JSON object parser for LiveKit tokens and backend data-channel signals. */
object VoiceJsonCodec {
    fun parseTopLevelObject(json: String): Map<String, Any?> = JsonReader(json).readRootObject() ?: emptyMap()

    fun parseTokenResponse(json: String): VoiceCallToken {
        val fields = parseTopLevelObject(json)
        val token = (fields["token"] as? String)?.trim().orEmpty()
        val url = (fields["url"] as? String)?.trim().orEmpty()
        val room = (fields["room"] as? String)?.trim().orEmpty()
        val dispatched = (fields["agent_dispatched"] as? Boolean) ?: true
        if (token.isEmpty() || !isValidWssUrl(url) || room.isEmpty()) {
            throw VoiceTokenException("Ferni couldn't start the call right now. Try again in a moment.")
        }
        return VoiceCallToken(token = token, url = url, room = room, agentDispatched = dispatched)
    }

    fun parseDataSignal(payload: String): VoiceSignal? {
        val fields = parseTopLevelObject(payload)
        return when ((fields["type"] as? String)?.trim()?.lowercase()) {
            "conversation_end" -> VoiceSignal.ConversationEnd(
                reason = fields["reason"] as? String,
                delayMs = (fields["disconnectDelay"] as? Long) ?: (fields["delayMs"] as? Long) ?: (fields["delay_ms"] as? Long),
            )
            "conversation_hold", "conversation_end_hold" -> VoiceSignal.ConversationEndHold
            "conversation_continue" -> VoiceSignal.ConversationContinue
            "crisis_detected", "emotional_intervention", "crisis" -> VoiceSignal.Crisis
            "expression_update", "expression", "avatar_expression" -> when ((fields["expression"] as? String)?.trim()?.lowercase()) {
                "speaking" -> AvatarExpression.SPEAKING
                "listening" -> AvatarExpression.LISTENING
                "thinking" -> AvatarExpression.THINKING
                "warm", "happy", "excited", "proud" -> AvatarExpression.WARM
                "comforting", "empathetic", "concerned" -> AvatarExpression.COMFORTING
                "neutral" -> AvatarExpression.NEUTRAL
                else -> null
            }?.let { VoiceSignal.Expression(it) }
            else -> null
        }
    }

    private fun isValidWssUrl(url: String): Boolean {
        if (!url.startsWith("wss://")) return false
        val host = url.removePrefix("wss://").substringBefore('/').substringBefore('?').substringBefore(':')
        return host.isNotEmpty() && host.none { it.isWhitespace() }
    }

    private class JsonReader(private val input: String) {
        private var pos = 0

        fun readRootObject(): Map<String, Any?>? {
            skipWhitespace()
            return if (peek() == '{') readObject() else null
        }

        private fun readObject(): Map<String, Any?>? {
            if (peek() != '{') return null
            pos++; skipWhitespace()
            val result = LinkedHashMap<String, Any?>()
            if (peek() == '}') { pos++; return result }
            while (pos < input.length) {
                skipWhitespace()
                val key = readString() ?: return null
                skipWhitespace()
                if (peek() != ':') return null
                pos++; skipWhitespace()
                result[key] = readValue()
                skipWhitespace()
                when (peek()) {
                    ',' -> pos++
                    '}' -> { pos++; return result }
                    else -> return null
                }
            }
            return null
        }

        private fun readArray(): List<Any?>? {
            if (peek() != '[') return null
            pos++; skipWhitespace()
            val items = mutableListOf<Any?>()
            if (peek() == ']') { pos++; return items }
            while (pos < input.length) {
                skipWhitespace()
                items += readValue()
                skipWhitespace()
                when (peek()) {
                    ',' -> pos++
                    ']' -> { pos++; return items }
                    else -> return null
                }
            }
            return null
        }

        private fun readValue(): Any? {
            skipWhitespace()
            return when (peek()) {
                '"' -> readString()
                '{' -> readObject()
                '[' -> readArray()
                't' -> if (consume("true")) true else null
                'f' -> if (consume("false")) false else null
                'n' -> { consume("null"); null }
                else -> readNumber()
            }
        }

        private fun readString(): String? {
            if (peek() != '"') return null
            pos++
            val sb = StringBuilder()
            while (pos < input.length) {
                val ch = input[pos++]
                if (ch == '"') return sb.toString()
                if (ch != '\\') { sb.append(ch); continue }
                if (pos >= input.length) return null
                when (val esc = input[pos++]) {
                    '"', '\\', '/' -> sb.append(esc)
                    'b' -> sb.append('\b')
                    'f' -> sb.append('\u000C')
                    'n' -> sb.append('\n')
                    'r' -> sb.append('\r')
                    't' -> sb.append('\t')
                    'u' -> {
                        if (pos + 4 > input.length) return null
                        val code = input.substring(pos, pos + 4).toIntOrNull(16) ?: return null
                        pos += 4; sb.append(code.toChar())
                    }
                    else -> sb.append(esc)
                }
            }
            return null
        }

        private fun readNumber(): Any? {
            val start = pos
            if (peek() == '-') pos++
            while (pos < input.length && input[pos].isDigit()) pos++
            var floating = false
            if (peek() == '.') { floating = true; pos++; while (pos < input.length && input[pos].isDigit()) pos++ }
            if (peek() == 'e' || peek() == 'E') {
                floating = true; pos++
                if (peek() == '+' || peek() == '-') pos++
                while (pos < input.length && input[pos].isDigit()) pos++
            }
            if (pos == start) return null
            val token = input.substring(start, pos)
            return if (floating) token.toDoubleOrNull() else token.toLongOrNull()
        }

        private fun consume(lit: String): Boolean {
            if (!input.startsWith(lit, pos)) return false
            pos += lit.length; return true
        }
        private fun skipWhitespace() { while (pos < input.length && input[pos].isWhitespace()) pos++ }
        private fun peek(): Char? = if (pos < input.length) input[pos] else null
    }
}

/** Orchestrates a native Android voice call on the caller's main dispatcher with NonCancellable teardown. */
class FerniVoiceSession(
    private val controller: CompanionController,
    private val tokenClient: VoiceTokenClient,
    private val roomFactory: () -> VoiceRoomClient,
    private val clockMs: () -> Long = { System.currentTimeMillis() },
    private val audioRouter: CallAudioRouter = NoOpCallAudioRouter,
    private val goodbyeScope: CoroutineScope? = null,
    private val sleepMs: suspend (Long) -> Unit = { delay(it) },
    private val onUpdate: (CompanionUiState, String?) -> Unit = { _, _ -> },
    /** The agent's speech level for the avatar; 0 whenever the call isn't live or had a crisis. */
    private val onAgentLevel: (Float) -> Unit = {},
) {
    private var activeRoom: VoiceRoomClient? = null
    private var activeGeneration: Long = 0L
    private var goodbyeJob: Job? = null
    private val visionGate = LiveVisionGate()
    private val spatialGate = SpatialPoseGate()

    suspend fun start(personaId: String = "ferni", bearerToken: String?, timezone: String = "UTC"): Boolean {
        if (controller.state.phase.isActive) return false
        if (bearerToken.isNullOrBlank()) {
            onUpdate(controller.state, "Sign in to start a voice call with Ferni.")
            return false
        }

        val generation = ++activeGeneration
        cancelGoodbyeTimer()
        visionGate.reset()
        spatialGate.reset()
        controller.startTalk()
        onUpdate(controller.state, null)

        val token = try {
            tokenClient.fetchToken(personaId = personaId, bearerToken = bearerToken, timezone = timezone)
        } catch (ce: CancellationException) {
            if (generation == activeGeneration) { controller.endCall(); onUpdate(controller.state, null) }
            throw ce
        } catch (e: Exception) {
            if (generation == activeGeneration) {
                controller.endCall()
                val msg = (e as? VoiceTokenException)?.message
                    ?: "Couldn't reach Ferni right now. Check your connection and try again."
                onUpdate(controller.state, msg)
            }
            return false
        }

        if (generation != activeGeneration) return false
        if (!token.agentDispatched) {
            controller.endCall()
            onUpdate(controller.state, "Ferni couldn't join right now. Try again in a moment.")
            return false
        }

        val room = roomFactory()
        activeRoom = room
        audioRouter.activateForCall()
        return try {
            room.connect(url = token.url, token = token.token) { event ->
                if (generation == activeGeneration) handleEvent(generation, event)
            }
            if (generation != activeGeneration) {
                withContext(NonCancellable) {
                    runCatching { room.disconnect() }
                    audioRouter.deactivateAfterCall()
                }
                return false
            }
            if (controller.state.phase == CallPhase.CONNECTING) controller.markWaitingForFerni()
            room.setMicrophoneEnabled(true)
            onUpdate(controller.state, null)
            true
        } catch (ce: CancellationException) {
            cleanupRoom(generation, notice = null)
            throw ce
        } catch (_: Exception) {
            cleanupRoom(generation, notice = "Couldn't connect audio right now. Try again in a moment.")
            false
        }
    }

    suspend fun toggleMute() {
        if (controller.state.phase != CallPhase.LIVE) return
        controller.toggleMute()
        runCatching { activeRoom?.setMicrophoneEnabled(!controller.state.isMuted) }
        onUpdate(controller.state, null)
    }

    /** Send one ephemeral visual frame over an agent-targeted Byte Stream (`ferni.vision`); fails closed when off, in crisis, not live, or no agent present. */
    suspend fun sendLiveVisionFrame(
        bytes: ByteArray,
        mimeType: String = "image/jpeg",
        source: LiveVisionSource = LiveVisionSource.PHOTO,
        captionHint: String? = null,
        enabled: Boolean,
    ): Boolean {
        val state = controller.state
        if (!enabled || state.hadCrisis || state.phase != CallPhase.LIVE) {
            if (state.hadCrisis || state.phase != CallPhase.LIVE) visionGate.reset()
            return false
        }
        val room = activeRoom ?: return false
        val frame = visionGate.prepareFrame(
            bytes = bytes,
            mimeType = mimeType,
            source = source,
            captionHint = captionHint,
            enabled = enabled,
            hadCrisis = state.hadCrisis,
            nowMs = clockMs(),
        ) ?: return false
        return runCatching {
            room.sendByteStream(
                data = frame.bytes,
                topic = LiveVisionGate.BYTE_STREAM_TOPIC,
                mimeType = frame.mimeType,
                attributes = frame.attributes(),
            )
        }.getOrDefault(false)
    }

    /** Send one rate-limited head-yaw packet over lossy LiveKit data channel; fails closed when off or in crisis. */
    suspend fun sendHeadYawRad(yawRad: Double, enabled: Boolean): Boolean {
        val state = controller.state
        if (!enabled || state.hadCrisis || state.phase != CallPhase.LIVE) {
            if (state.hadCrisis || state.phase != CallPhase.LIVE) spatialGate.reset()
            return false
        }
        val room = activeRoom ?: return false
        val packet = spatialGate.nextPacket(
            yawRad = yawRad,
            enabled = enabled,
            hadCrisis = state.hadCrisis,
            nowMs = clockMs(),
        ) ?: return false
        return runCatching {
            room.publishLossyData(packet.toJsonBytes(), SpatialPoseGate.SPATIAL_POSE_TOPIC)
            true
        }.getOrDefault(false)
    }

    suspend fun end(notice: String? = null) {
        val generation = ++activeGeneration
        cancelGoodbyeTimer()
        val room = activeRoom
        activeRoom = null
        visionGate.reset()
        spatialGate.reset()
        onAgentLevel(0f)
        controller.endCall()
        onUpdate(controller.state, notice)
        withContext(NonCancellable) {
            if (room != null) runCatching { room.disconnect() }
            audioRouter.deactivateAfterCall()
        }
        if (generation != activeGeneration) return
    }

    private fun cancelGoodbyeTimer() {
        goodbyeJob?.cancel()
        goodbyeJob = null
    }

    private fun armGoodbyeTimer(generation: Long, deadlineMs: Long?, nowMs: Long) {
        cancelGoodbyeTimer()
        if (deadlineMs == null || goodbyeScope == null) return
        val waitMs = (deadlineMs - nowMs).coerceAtLeast(0L)
        goodbyeJob = goodbyeScope.launch {
            sleepMs(waitMs)
            if (generation == activeGeneration && controller.state.isEnding && !controller.state.hadCrisis) {
                end(notice = null)
            }
        }
    }

    private suspend fun handleEvent(generation: Long, event: VoiceRoomEvent) {
        if (generation != activeGeneration) return
        when (event) {
            VoiceRoomEvent.Connected -> if (controller.state.phase == CallPhase.CONNECTING) controller.markWaitingForFerni()
            VoiceRoomEvent.AgentJoined -> controller.markLive(AvatarExpression.LISTENING)
            VoiceRoomEvent.Reconnecting -> controller.markReconnecting()
            VoiceRoomEvent.Reconnected -> controller.markLive()
            is VoiceRoomEvent.DataMessage -> when (val signal = VoiceJsonCodec.parseDataSignal(event.payload)) {
                is VoiceSignal.ConversationEnd -> {
                    val now = clockMs()
                    armGoodbyeTimer(generation, controller.scheduleGoodbye(signal.reason, signal.delayMs, now), now)
                }
                VoiceSignal.ConversationEndHold -> {
                    val now = clockMs()
                    armGoodbyeTimer(generation, controller.holdGoodbye(now), now)
                }
                VoiceSignal.ConversationContinue -> {
                    cancelGoodbyeTimer()
                    controller.continueConversation()
                }
                VoiceSignal.Crisis -> {
                    cancelGoodbyeTimer()
                    visionGate.reset()
                    onAgentLevel(0f)
                    val shouldRecenter = spatialGate.hasEmittedThisCall && controller.state.phase == CallPhase.LIVE
                    val recenter = spatialGate.recenterPacket(clockMs())
                    controller.markCrisis()
                    if (shouldRecenter) {
                        runCatching {
                            activeRoom?.publishLossyData(recenter.toJsonBytes(), SpatialPoseGate.SPATIAL_POSE_TOPIC)
                        }
                    }
                }
                is VoiceSignal.Expression -> controller.setExpression(signal.expression)
                null -> Unit
            }
            is VoiceRoomEvent.AgentAudioLevel -> {
                val state = controller.state
                val live = state.phase == CallPhase.LIVE && !state.hadCrisis && event.level.isFinite()
                onAgentLevel(if (live) event.level.coerceIn(0f, 1f) else 0f)
                return // a level tick changes no UI state, so skip onUpdate
            }
            is VoiceRoomEvent.Disconnected -> {
                cancelGoodbyeTimer()
                val room = activeRoom
                activeRoom = null
                visionGate.reset()
                spatialGate.reset()
                onAgentLevel(0f)
                controller.endCall()
                onUpdate(controller.state, event.reason)
                withContext(NonCancellable) {
                    if (room != null) runCatching { room.disconnect() }
                    audioRouter.deactivateAfterCall()
                }
                return
            }
        }
        onUpdate(controller.state, null)
    }

    private suspend fun cleanupRoom(generation: Long, notice: String?) {
        if (generation != activeGeneration) return
        cancelGoodbyeTimer()
        val room = activeRoom
        activeRoom = null
        visionGate.reset()
        spatialGate.reset()
        onAgentLevel(0f)
        controller.endCall()
        onUpdate(controller.state, notice)
        withContext(NonCancellable) {
            if (room != null) runCatching { room.disconnect() }
            audioRouter.deactivateAfterCall()
        }
    }
}
