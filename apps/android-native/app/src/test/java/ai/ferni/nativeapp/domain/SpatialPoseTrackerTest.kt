package ai.ferni.nativeapp.domain

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import kotlin.math.PI

class SpatialPoseTrackerTest {
    private class FakeSpatialRoom : VoiceRoomClient {
        val lossyPayloads = mutableListOf<Pair<String, String>>()
        private var emit: (suspend (VoiceRoomEvent) -> Unit)? = null

        override suspend fun connect(url: String, token: String, onEvent: suspend (VoiceRoomEvent) -> Unit) {
            emit = onEvent
            onEvent(VoiceRoomEvent.Connected)
            onEvent(VoiceRoomEvent.AgentJoined)
        }

        override suspend fun setMicrophoneEnabled(enabled: Boolean) = Unit
        override suspend fun publishLossyData(data: ByteArray, topic: String) {
            lossyPayloads += topic to String(data, StandardCharsets.UTF_8)
        }
        override suspend fun disconnect() = Unit

        suspend fun sendServerEvent(event: VoiceRoomEvent) {
            emit?.invoke(event)
        }
    }

    private fun makeSession(room: FakeSpatialRoom, nowMs: () -> Long): FerniVoiceSession {
        val controller = CompanionController()
        val tokenClient = object : VoiceTokenClient {
            override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String) =
                VoiceCallToken("tok", "wss://example.test", "r-spatial", true)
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
    fun `spatialPose flag defaults off and stays completely inert`() = runBlocking {
        assertFalse(ai.ferni.nativeapp.BuildConfig.SPATIAL_POSE_ENABLED)
        val room = FakeSpatialRoom()
        val session = makeSession(room) { 1_000L }
        assertTrue(session.start(bearerToken = "jwt-1"))

        val sent = session.sendHeadYawRad(0.5, enabled = ai.ferni.nativeapp.BuildConfig.SPATIAL_POSE_ENABLED)
        assertFalse(sent)
        assertTrue(room.lossyPayloads.isEmpty())
    }

    @Test
    fun `gate converts radians, enforces clamp, interval, and deadband, and emits exact wire contract`() = runBlocking {
        val room = FakeSpatialRoom()
        var clock = 10_000L
        val session = makeSession(room) { clock }
        assertTrue(session.start(bearerToken = "jwt-1"))

        // Initial forward baseline sample emits 0 deg.
        assertTrue(session.sendHeadYawRad(0.0, enabled = true))
        assertEquals(1, room.lossyPayloads.size)
        val first = VoiceJsonCodec.parseTopLevelObject(room.lossyPayloads[0].second)
        assertEquals(SpatialPoseGate.SPATIAL_POSE_TOPIC, room.lossyPayloads[0].first)
        assertEquals("head_yaw", first["type"])
        assertEquals(0L, first["yawDeg"])
        assertEquals(10_000L, first["ts"])

        // Throttled within 100 ms even with large turn.
        clock += 50L
        assertFalse(session.sendHeadYawRad(PI / 4.0, enabled = true))

        // Deadband (< 3 deg) dropped even after 100 ms.
        clock += 200L
        assertFalse(session.sendHeadYawRad(0.02, enabled = true))

        // Large turn (> 90 deg) clamped to 90 deg.
        clock += 200L
        assertTrue(session.sendHeadYawRad(PI * 0.75, enabled = true))
        val clamped = VoiceJsonCodec.parseTopLevelObject(room.lossyPayloads[1].second)
        assertEquals(90L, clamped["yawDeg"])
    }

    @Test
    fun `crisis recenters spatial mixer to zero and blocks subsequent yaw updates`() = runBlocking {
        val room = FakeSpatialRoom()
        var clock = 20_000L
        val session = makeSession(room) { clock }
        assertTrue(session.start(bearerToken = "jwt-1"))

        assertTrue(session.sendHeadYawRad(0.0, enabled = true))
        clock += 200L
        assertTrue(session.sendHeadYawRad(0.6, enabled = true))
        assertEquals(2, room.lossyPayloads.size)

        // Crisis signal triggers immediate recenter-to-0 packet and suppresses further yaw.
        clock += 200L
        room.sendServerEvent(VoiceRoomEvent.DataMessage("""{"type":"crisis_detected"}"""))
        assertEquals(3, room.lossyPayloads.size)
        val recenter = VoiceJsonCodec.parseTopLevelObject(room.lossyPayloads[2].second)
        assertEquals("head_yaw", recenter["type"])
        assertEquals(0L, recenter["yawDeg"])

        clock += 500L
        assertFalse(session.sendHeadYawRad(0.8, enabled = true))
        assertEquals(3, room.lossyPayloads.size)
    }

    @Test
    fun `gate rejects non-finite angles and negative timestamps`() {
        val gate = SpatialPoseGate()
        assertNull(gate.nextPacket(Double.NaN, enabled = true, hadCrisis = false, nowMs = 1_000L))
        assertNull(gate.nextPacket(Double.POSITIVE_INFINITY, enabled = true, hadCrisis = false, nowMs = 1_000L))
        assertNull(gate.nextPacket(0.2, enabled = true, hadCrisis = false, nowMs = -1L))
        assertNotNull(gate.nextPacket(0.2, enabled = true, hadCrisis = false, nowMs = 1_000L))
    }
}
