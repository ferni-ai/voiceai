package ai.ferni.nativeapp.domain

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceTransportTest {
    private class FakeRoomClient(
        private val failConnect: Boolean = false,
        private val emitAgentJoinedOnConnect: Boolean = false,
    ) : VoiceRoomClient {
        var connectedUrl: String? = null
        val micStates = mutableListOf<Boolean>()
        var disconnectCalls = 0
        private var listener: (suspend (VoiceRoomEvent) -> Unit)? = null

        override suspend fun connect(url: String, token: String, onEvent: suspend (VoiceRoomEvent) -> Unit) {
            if (failConnect) throw IllegalStateException("Simulated WebRTC failure")
            connectedUrl = url
            listener = onEvent
            onEvent(VoiceRoomEvent.Connected)
            if (emitAgentJoinedOnConnect) onEvent(VoiceRoomEvent.AgentJoined)
        }

        override suspend fun setMicrophoneEnabled(enabled: Boolean) { micStates += enabled }
        override suspend fun disconnect() { disconnectCalls += 1; listener = null }
        suspend fun emit(event: VoiceRoomEvent) { listener?.invoke(event) }
    }

    @Test
    fun jsonCodecParsesNestedEscapedAndStrictPayloads() {
        val parsed = VoiceJsonCodec.parseTokenResponse(
            """{"meta":{"url":"http://ignored"},"token":"jwt-a\"b\\\/c","url":"wss:\/\/livekit.example.com\/rtc","room":"android-1"}"""
        )
        assertEquals("""jwt-a"b\/c""", parsed.token)
        assertEquals("wss://livekit.example.com/rtc", parsed.url)
        assertEquals("android-1", parsed.room)
        assertTrue(parsed.agentDispatched)

        val notDispatched = VoiceJsonCodec.parseTokenResponse(
            """{"token":"jwt-abc","url":"wss://livekit.example.com","room":"android-2","agent_dispatched":false}"""
        )
        assertFalse(notDispatched.agentDispatched)

        for (bad in listOf(
            """{"token":"jwt","url":"http://insecure.example.com","room":"r"}""",
            """{"token":"jwt","url":"wss://","room":"r"}""",
            """{"token":"jwt","url":"wss://bad host.example.com","room":"r"}""",
            """{"token":"","url":"wss://livekit.example.com","room":"r"}""",
            """{"token":"jwt","url":"wss://livekit.example.com","room":""}""",
        )) {
            assertTrue("Expected failure: $bad", runCatching { VoiceJsonCodec.parseTokenResponse(bad) }.isFailure)
        }
    }

    @Test
    fun jsonCodecParsesRealBackendWireSignalsAndIgnoresNestedKeys() {
        assertEquals(
            VoiceSignal.ConversationEnd("goodbye_complete", 2500L),
            VoiceJsonCodec.parseDataSignal("""{"meta":{"type":"other"},"type":"conversation_end","reason":"goodbye_complete","disconnectDelay":2500}"""),
        )
        assertEquals(
            VoiceSignal.ConversationEnd("goodbye_complete", null),
            VoiceJsonCodec.parseDataSignal("""{"type":"conversation_end","reason":"goodbye_complete","disconnectDelay":1e3}"""),
        )
        assertEquals(VoiceSignal.ConversationEndHold, VoiceJsonCodec.parseDataSignal("""{"type":"conversation_hold"}"""))
        assertEquals(VoiceSignal.ConversationContinue, VoiceJsonCodec.parseDataSignal("""{"type":"conversation_continue"}"""))
        assertEquals(VoiceSignal.Crisis, VoiceJsonCodec.parseDataSignal("""{"type":"crisis_detected"}"""))
        assertEquals(VoiceSignal.Crisis, VoiceJsonCodec.parseDataSignal("""{"type":"emotional_intervention"}"""))
        assertEquals(
            VoiceSignal.Expression(AvatarExpression.SPEAKING),
            VoiceJsonCodec.parseDataSignal("""{"type":"expression_update","expression":"speaking"}"""),
        )
        assertNull(VoiceJsonCodec.parseDataSignal("""{"type":"unknown_event"}"""))
    }

    @Test
    fun voiceSessionPreservesLivePhaseWhenAgentAlreadyPresentOnConnect() = runBlocking {
        val controller = CompanionController()
        val room = FakeRoomClient(emitAgentJoinedOnConnect = true)
        val session = FerniVoiceSession(
            controller = controller,
            tokenClient = object : VoiceTokenClient {
                override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String) =
                    VoiceCallToken("jwt-123", "wss://livekit.example.com", "android-fast", agentDispatched = true)
            },
            roomFactory = { room },
        )
        assertTrue(session.start(bearerToken = "firebase-jwt"))
        assertEquals(CallPhase.LIVE, controller.state.phase)
        session.toggleMute()
        assertTrue(controller.state.isMuted)
        assertEquals(listOf(true, false), room.micStates)
        session.end()
    }

    @Test
    fun voiceSessionFailsHonestlyWithoutAuthOrAgentDispatchOrTokenError() = runBlocking {
        val controller = CompanionController()
        var lastNotice: String? = null
        var failNetwork = false
        val session = FerniVoiceSession(
            controller = controller,
            tokenClient = object : VoiceTokenClient {
                override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String): VoiceCallToken {
                    if (failNetwork) throw VoiceTokenException("Sign in again to talk with Ferni.")
                    return VoiceCallToken("tok", "wss://livekit.example.com", "android-1", agentDispatched = false)
                }
            },
            roomFactory = { FakeRoomClient() },
            onUpdate = { _, notice -> lastNotice = notice },
        )
        assertFalse(session.start(bearerToken = null))
        assertEquals(CallPhase.IDLE, controller.state.phase)
        assertFalse(lastNotice!!.contains("AI"))

        assertFalse(session.start(bearerToken = "firebase-jwt"))
        assertEquals(CallPhase.IDLE, controller.state.phase)
        assertFalse(lastNotice!!.contains("AI"))

        failNetwork = true
        assertFalse(session.start(bearerToken = "firebase-jwt"))
        assertEquals("Sign in again to talk with Ferni.", lastNotice)
    }

    @Test
    fun voiceSessionDrivesLiveCallGoodbyeCrisisSuppressionAndRemoteDisconnectCleanup() = runBlocking {
        val controller = CompanionController()
        val room = FakeRoomClient()
        val session = FerniVoiceSession(
            controller = controller,
            tokenClient = object : VoiceTokenClient {
                override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String) =
                    VoiceCallToken("jwt-123", "wss://livekit.example.com", "android-42", agentDispatched = true)
            },
            roomFactory = { room },
            clockMs = { 10_000L },
        )
        assertTrue(session.start(personaId = "ferni", bearerToken = "firebase-jwt", timezone = "America/Los_Angeles"))
        assertEquals(CallPhase.WAITING_FOR_FERNI, controller.state.phase)
        room.emit(VoiceRoomEvent.AgentJoined)
        assertEquals(CallPhase.LIVE, controller.state.phase)
        room.emit(VoiceRoomEvent.Reconnecting)
        assertEquals(CallPhase.RECONNECTING, controller.state.phase)
        room.emit(VoiceRoomEvent.Reconnected)
        assertEquals(CallPhase.LIVE, controller.state.phase)

        room.emit(VoiceRoomEvent.DataMessage("""{"type":"conversation_end","reason":"goodbye_complete","disconnectDelay":2000}"""))
        assertTrue(controller.state.isEnding)
        room.emit(VoiceRoomEvent.DataMessage("""{"type":"conversation_hold"}"""))
        assertTrue(controller.state.isEnding)
        room.emit(VoiceRoomEvent.DataMessage("""{"type":"emotional_intervention"}"""))
        assertTrue(controller.state.hadCrisis)
        assertFalse(controller.state.isEnding)
        assertFalse(controller.state.showsNavigation(shellEnabled = true))
        assertEquals(CompanionSurface.THE_ROOM, controller.state.effectiveSurface(shellEnabled = true))
        room.emit(VoiceRoomEvent.DataMessage("""{"type":"expression_update","expression":"warm"}"""))
        assertEquals(AvatarExpression.COMFORTING, controller.state.expression)

        room.emit(VoiceRoomEvent.Disconnected())
        assertEquals(CallPhase.IDLE, controller.state.phase)
        assertEquals(1, room.disconnectCalls)
    }

    @Test
    fun voiceSessionRecoversCleanlyOnConnectFailureAndInFlightCancel() = runBlocking {
        val controller = CompanionController()
        var lastNotice: String? = null
        val failRoom = FakeRoomClient(failConnect = true)
        val failSession = FerniVoiceSession(
            controller = controller,
            tokenClient = object : VoiceTokenClient {
                override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String) =
                    VoiceCallToken("jwt-123", "wss://livekit.example.com", "android-99", agentDispatched = true)
            },
            roomFactory = { failRoom },
            onUpdate = { _, notice -> lastNotice = notice },
        )
        assertFalse(failSession.start(bearerToken = "firebase-jwt"))
        assertEquals(CallPhase.IDLE, controller.state.phase)
        assertEquals(1, failRoom.disconnectCalls)
        assertNotNull(lastNotice)
        assertFalse(lastNotice!!.contains("AI"))

        val gate = CompletableDeferred<VoiceCallToken>()
        val unusedRoom = FakeRoomClient()
        val cancelSession = FerniVoiceSession(
            controller = controller,
            tokenClient = object : VoiceTokenClient {
                override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String) = gate.await()
            },
            roomFactory = { unusedRoom },
        )
        val startJob = launch(start = CoroutineStart.UNDISPATCHED) { cancelSession.start(bearerToken = "firebase-jwt") }
        assertEquals(CallPhase.CONNECTING, controller.state.phase)
        cancelSession.end()
        gate.complete(VoiceCallToken("jwt", "wss://livekit.example.com", "android-late", agentDispatched = true))
        startJob.join()
        assertEquals(CallPhase.IDLE, controller.state.phase)
        assertNull(unusedRoom.connectedUrl)
    }

    @Test
    fun agentLevelReachesTheAvatarOnlyWhileLiveAndFallsToZeroOnCrisisAndHangUp() = runBlocking {
        val controller = CompanionController()
        val room = FakeRoomClient()
        val levels = mutableListOf<Float>()
        var updates = 0
        val session = FerniVoiceSession(
            controller = controller,
            tokenClient = object : VoiceTokenClient {
                override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String) =
                    VoiceCallToken("t", "wss://livekit.example.com", "android-7", agentDispatched = true)
            },
            roomFactory = { room },
            onUpdate = { _, _ -> updates += 1 },
            onAgentLevel = { levels += it },
        )
        assertTrue(session.start(bearerToken = "b"))
        room.emit(VoiceRoomEvent.AgentAudioLevel(0.6f))
        assertEquals("not live yet", listOf(0f), levels)

        room.emit(VoiceRoomEvent.AgentJoined)
        val updatesWhenLive = updates
        levels.clear()
        room.emit(VoiceRoomEvent.AgentAudioLevel(0.6f))
        room.emit(VoiceRoomEvent.AgentAudioLevel(1.7f))
        room.emit(VoiceRoomEvent.AgentAudioLevel(-0.2f))
        room.emit(VoiceRoomEvent.AgentAudioLevel(Float.NaN))
        assertEquals(listOf(0.6f, 1f, 0f, 0f), levels)
        assertEquals("a level tick changes no call state", updatesWhenLive, updates)

        levels.clear()
        room.emit(VoiceRoomEvent.DataMessage("""{"type":"crisis_detected"}"""))
        room.emit(VoiceRoomEvent.AgentAudioLevel(0.9f))
        assertEquals("the crisis zeroes the level and keeps it at zero", listOf(0f, 0f), levels)

        levels.clear()
        room.emit(VoiceRoomEvent.Disconnected())
        assertEquals(listOf(0f), levels)
    }
}
