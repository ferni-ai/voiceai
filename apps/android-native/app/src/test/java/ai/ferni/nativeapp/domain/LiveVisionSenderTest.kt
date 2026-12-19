package ai.ferni.nativeapp.domain

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.util.Base64

class LiveVisionSenderTest {
    private class FakeVisionRoom : VoiceRoomClient {
        val sentPayloads = mutableListOf<String>()
        private var emit: (suspend (VoiceRoomEvent) -> Unit)? = null

        override suspend fun connect(url: String, token: String, onEvent: suspend (VoiceRoomEvent) -> Unit) {
            emit = onEvent
            onEvent(VoiceRoomEvent.Connected)
            onEvent(VoiceRoomEvent.AgentJoined)
        }

        override suspend fun setMicrophoneEnabled(enabled: Boolean) = Unit
        override suspend fun publishData(data: ByteArray) {
            sentPayloads += String(data, StandardCharsets.UTF_8)
        }
        override suspend fun disconnect() = Unit

        suspend fun sendServerEvent(event: VoiceRoomEvent) {
            emit?.invoke(event)
        }
    }

    private fun makeSession(room: FakeVisionRoom, nowMs: () -> Long): FerniVoiceSession {
        val controller = CompanionController()
        val tokenClient = object : VoiceTokenClient {
            override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String) =
                VoiceCallToken("tok", "wss://example.test", "r-vision", true)
        }
        return FerniVoiceSession(
            controller = controller,
            tokenClient = tokenClient,
            roomFactory = { room },
            clockMs = nowMs,
            onUpdate = { _, _ -> },
        )
    }

    @Test
    fun `liveVision flag defaults off and stays completely inert during a live call`() = runBlocking {
        assertFalse(ai.ferni.nativeapp.BuildConfig.LIVE_VISION_ENABLED)
        val room = FakeVisionRoom()
        val session = makeSession(room) { 10_000L }
        assertTrue(session.start(bearerToken = "jwt-1"))

        val sent = session.sendLiveVisionFrame(
            bytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x01, 0x02),
            enabled = ai.ferni.nativeapp.BuildConfig.LIVE_VISION_ENABLED,
        )
        assertFalse(sent)
        assertTrue(room.sentPayloads.isEmpty())
    }

    @Test
    fun `valid owner frame encodes exact backend vision_frame contract and caps captionHint`() = runBlocking {
        val room = FakeVisionRoom()
        val session = makeSession(room) { 20_000L }
        assertTrue(session.start(bearerToken = "jwt-1"))

        val rawBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x10, 0x20, 0x30)
        val longHint = "  " + "a".repeat(150) + "  "
        val sent = session.sendLiveVisionFrame(
            bytes = rawBytes,
            mimeType = "IMAGE/JPEG",
            source = LiveVisionSource.CAMERA,
            captionHint = longHint,
            enabled = true,
        )
        assertTrue(sent)
        assertEquals(1, room.sentPayloads.size)

        val parsed = VoiceJsonCodec.parseTopLevelObject(room.sentPayloads.first())
        assertEquals("vision_frame", parsed["type"])
        assertEquals("image/jpeg", parsed["mimeType"])
        assertEquals(Base64.getEncoder().encodeToString(rawBytes), parsed["base64"])
        assertEquals("camera", parsed["source"])
        assertEquals(120, (parsed["captionHint"] as? String)?.length)
    }

    @Test
    fun `gate rejects oversized, unsupported mime, throttled, and duplicate frames`() {
        val gate = LiveVisionGate()
        val frameA = byteArrayOf(1, 2, 3, 4)
        val frameB = byteArrayOf(5, 6, 7, 8)

        assertNull(gate.prepareFrame(ByteArray(0), enabled = true, hadCrisis = false, nowMs = 1_000L))
        assertNull(gate.prepareFrame(frameA, mimeType = "image/gif", enabled = true, hadCrisis = false, nowMs = 1_000L))
        assertNull(gate.prepareFrame(ByteArray(340_000) { 0x5A }, enabled = true, hadCrisis = false, nowMs = 1_000L))

        assertNotNull(gate.prepareFrame(frameA, enabled = true, hadCrisis = false, nowMs = 1_000L))
        // Throttled inside 1200 ms window
        assertNull(gate.prepareFrame(frameB, enabled = true, hadCrisis = false, nowMs = 1_800L))
        // Duplicate after throttle window still dropped
        assertNull(gate.prepareFrame(frameA, enabled = true, hadCrisis = false, nowMs = 2_500L))
        // Distinct frame after throttle window accepted
        val second = gate.prepareFrame(frameB, source = LiveVisionSource.SCREEN, enabled = true, hadCrisis = false, nowMs = 2_500L)
        assertNotNull(second)
        assertEquals("screen", second?.source)
    }

    @Test
    fun `crisis signal and call end fail closed immediately`() = runBlocking {
        val room = FakeVisionRoom()
        var clock = 30_000L
        val session = makeSession(room) { clock }
        assertTrue(session.start(bearerToken = "jwt-1"))

        room.sendServerEvent(VoiceRoomEvent.DataMessage("""{"type":"crisis_detected"}"""))
        assertFalse(session.sendLiveVisionFrame(byteArrayOf(1, 2, 3), enabled = true))
        assertTrue(room.sentPayloads.isEmpty())

        session.end()
        clock += 5_000L
        assertFalse(session.sendLiveVisionFrame(byteArrayOf(4, 5, 6), enabled = true))
        assertTrue(room.sentPayloads.isEmpty())
    }
}
