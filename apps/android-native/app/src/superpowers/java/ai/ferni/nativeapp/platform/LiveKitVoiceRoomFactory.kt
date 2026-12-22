package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.VoiceRoomClient
import ai.ferni.nativeapp.domain.VoiceRoomEvent
import android.content.Context
import io.livekit.android.LiveKit
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.room.Room
import io.livekit.android.room.datastream.StreamBytesOptions
import io.livekit.android.room.participant.Participant
import io.livekit.android.room.track.DataPublishReliability
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.nio.charset.StandardCharsets

/** Official LiveKit Android SDK voice room factory, compiled ONLY when `-PferniAndroidSuperpowers=true`. */
object LiveKitVoiceRoomFactory {
    const val IS_SUPPORTED: Boolean = true
    fun create(context: Context): VoiceRoomClient = LiveKitVoiceRoomClient(context.applicationContext)
}

private class LiveKitVoiceRoomClient(private val appContext: Context) : VoiceRoomClient {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var room: Room? = null
    private var eventJob: Job? = null
    private var isReleased = false

    override suspend fun connect(url: String, token: String, onEvent: suspend (VoiceRoomEvent) -> Unit) {
        val lkRoom = LiveKit.create(appContext)
        room = lkRoom
        eventJob = scope.launch {
            lkRoom.events.collect { event ->
                when (event) {
                    is RoomEvent.ParticipantConnected -> onEvent(VoiceRoomEvent.AgentJoined)
                    is RoomEvent.Reconnecting -> onEvent(VoiceRoomEvent.Reconnecting)
                    is RoomEvent.Reconnected -> onEvent(VoiceRoomEvent.Reconnected)
                    is RoomEvent.DataReceived -> onEvent(VoiceRoomEvent.DataMessage(String(event.data, StandardCharsets.UTF_8)))
                    // Sent on every server speaker update; an agent that stopped talking leaves the list (level 0).
                    is RoomEvent.ActiveSpeakersChanged -> onEvent(
                        VoiceRoomEvent.AgentAudioLevel(
                            event.speakers.filter { it.kind == Participant.Kind.AGENT }.maxOfOrNull { it.audioLevel } ?: 0f
                        )
                    )
                    is RoomEvent.Disconnected -> { onEvent(VoiceRoomEvent.Disconnected()); releaseResources() }
                    else -> Unit
                }
            }
        }
        lkRoom.connect(url = url, token = token)
        onEvent(VoiceRoomEvent.Connected)
        if (lkRoom.remoteParticipants.isNotEmpty()) onEvent(VoiceRoomEvent.AgentJoined)
    }

    override suspend fun setMicrophoneEnabled(enabled: Boolean) { room?.localParticipant?.setMicrophoneEnabled(enabled) }

    override suspend fun sendByteStream(
        data: ByteArray,
        topic: String,
        mimeType: String,
        attributes: Map<String, String>,
    ): Boolean {
        val activeRoom = room ?: return false
        val destinations = activeRoom.remoteParticipants.values
            .filter { it.kind == Participant.Kind.AGENT }
            .mapNotNull { it.identity }
        if (destinations.isEmpty()) return false
        val options = StreamBytesOptions(
            topic = topic,
            attributes = attributes,
            destinationIdentities = destinations,
            mimeType = mimeType,
            totalSize = data.size.toLong(),
        )
        val sender = activeRoom.localParticipant.streamBytes(options)
        return try {
            sender.write(data).getOrThrow()
            sender.close()
            true
        } catch (t: Throwable) {
            runCatching { sender.close("write_failed") }
            throw t
        }
    }

    override suspend fun publishLossyData(data: ByteArray, topic: String) {
        val activeRoom = room ?: return
        val destinations = activeRoom.remoteParticipants.values
            .filter { it.kind == Participant.Kind.AGENT }
            .mapNotNull { it.identity }
        if (destinations.isEmpty()) return
        activeRoom.localParticipant
            .publishData(
                data = data,
                reliability = DataPublishReliability.LOSSY,
                topic = topic,
                identities = destinations,
            )
            .getOrThrow()
    }
    override suspend fun disconnect() { releaseResources() }

    private fun releaseResources() {
        if (isReleased) return
        isReleased = true
        val active = room; room = null
        eventJob?.cancel(); eventJob = null
        runCatching { active?.disconnect() }
        runCatching { active?.release() }
        scope.cancel()
    }
}
