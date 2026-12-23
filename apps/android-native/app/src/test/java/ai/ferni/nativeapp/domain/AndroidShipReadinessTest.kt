package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.platform.CallAudioRouter
import ai.ferni.nativeapp.ui.ComplianceActionLauncher
import ai.ferni.nativeapp.ui.ComplianceLinks
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidShipReadinessTest {
    private class FakeAudioRouter : CallAudioRouter {
        var activateCalls = 0
        var deactivateCalls = 0
        var speakerChanges = mutableListOf<Boolean>()

        override fun activateForCall() { activateCalls += 1 }
        override fun setSpeakerEnabled(enabled: Boolean) { speakerChanges += enabled }
        override fun deactivateAfterCall() { deactivateCalls += 1 }
    }

    private class FakeRoom(private val failConnect: Boolean = false) : VoiceRoomClient {
        var disconnectCalls = 0
        private var listener: (suspend (VoiceRoomEvent) -> Unit)? = null

        override suspend fun connect(url: String, token: String, onEvent: suspend (VoiceRoomEvent) -> Unit) {
            if (failConnect) throw IllegalStateException("connect failed")
            listener = onEvent
            onEvent(VoiceRoomEvent.Connected)
            onEvent(VoiceRoomEvent.AgentJoined)
        }

        override suspend fun setMicrophoneEnabled(enabled: Boolean) = Unit
        override suspend fun disconnect() { disconnectCalls += 1; listener = null }
        suspend fun emit(event: VoiceRoomEvent) { listener?.invoke(event) }
    }

    private val okTokenClient = object : VoiceTokenClient {
        override suspend fun fetchToken(personaId: String, bearerToken: String?, timezone: String) =
            VoiceCallToken("jwt-1", "wss://livekit.example.com", "room-1", agentDispatched = true)
    }

    @Test
    fun audioRouterActivatesOnConnectAndAlwaysDeactivatesOnEndOrFailure() = runBlocking {
        val router = FakeAudioRouter()
        val room = FakeRoom()
        val session = FerniVoiceSession(
            controller = CompanionController(),
            tokenClient = okTokenClient,
            roomFactory = { room },
            audioRouter = router,
        )
        assertTrue(session.start(bearerToken = "jwt-1"))
        assertEquals(1, router.activateCalls)
        assertEquals(0, router.deactivateCalls)

        session.end()
        assertEquals(1, router.deactivateCalls)

        // Connect failure must also deactivate audio routing cleanly.
        val failRouter = FakeAudioRouter()
        val failSession = FerniVoiceSession(
            controller = CompanionController(),
            tokenClient = okTokenClient,
            roomFactory = { FakeRoom(failConnect = true) },
            audioRouter = failRouter,
        )
        assertFalse(failSession.start(bearerToken = "jwt-1"))
        assertEquals(1, failRouter.activateCalls)
        assertEquals(1, failRouter.deactivateCalls)
    }

    @Test
    fun goodbyeSignalAutoDisconnectsAfterDelayAndCancelsOnContinueOrCrisis() = runBlocking {
        var now = 1_000L
        val gate = CompletableDeferred<Unit>()
        val sleepDurations = mutableListOf<Long>()
        val controller = CompanionController()
        val room = FakeRoom()
        val router = FakeAudioRouter()

        val session = FerniVoiceSession(
            controller = controller,
            tokenClient = okTokenClient,
            roomFactory = { room },
            clockMs = { now },
            audioRouter = router,
            goodbyeScope = this,
            sleepMs = { ms ->
                sleepDurations += ms
                gate.await()
            },
        )
        assertTrue(session.start(bearerToken = "jwt-1"))
        assertEquals(CallPhase.LIVE, controller.state.phase)

        // Schedule goodbye -> timer waits, then disconnects once sleep completes.
        room.emit(VoiceRoomEvent.DataMessage("""{"type":"conversation_end","reason":"goodbye_complete","disconnectDelay":2500}"""))
        assertTrue(controller.state.isEnding)

        // Continue cancels the pending goodbye timer.
        room.emit(VoiceRoomEvent.DataMessage("""{"type":"conversation_continue"}"""))
        assertFalse(controller.state.isEnding)
        assertEquals(CallPhase.LIVE, controller.state.phase)

        // Schedule goodbye again and let timer fire.
        now = 5_000L
        room.emit(VoiceRoomEvent.DataMessage("""{"type":"conversation_end","reason":"goodbye_complete","disconnectDelay":1800}"""))
        assertTrue(controller.state.isEnding)
        gate.complete(Unit)
        kotlinx.coroutines.yield()
        kotlinx.coroutines.yield()

        assertEquals(CallPhase.IDLE, controller.state.phase)
        assertEquals(1, room.disconnectCalls)
        assertEquals(1, router.deactivateCalls)
        assertTrue(sleepDurations.any { it >= 1800L })
    }

    @Test
    fun crisisSignalCancelsPendingGoodbyeAutoDisconnect() = runBlocking {
        val gate = CompletableDeferred<Unit>()
        val controller = CompanionController()
        val room = FakeRoom()
        val session = FerniVoiceSession(
            controller = controller,
            tokenClient = okTokenClient,
            roomFactory = { room },
            goodbyeScope = this,
            sleepMs = { gate.await() },
        )
        assertTrue(session.start(bearerToken = "jwt-1"))
        room.emit(VoiceRoomEvent.DataMessage("""{"type":"conversation_end","reason":"goodbye_complete","disconnectDelay":2000}"""))
        assertTrue(controller.state.isEnding)

        room.emit(VoiceRoomEvent.DataMessage("""{"type":"crisis_detected"}"""))
        gate.complete(Unit)
        kotlinx.coroutines.yield()

        assertTrue(controller.state.hadCrisis)
        assertFalse(controller.state.isEnding)
        assertEquals(CallPhase.LIVE, controller.state.phase)
        session.end()
    }

    @Test
    fun complianceLinksExposeRequiredPlayStoreAnd988Destinations() {
        assertEquals("tel:988", ComplianceLinks.CALL_988_URI)
        assertEquals("sms:988", ComplianceLinks.TEXT_988_URI)
        assertEquals(4, ComplianceLinks.allWebUrls.size)
        for (url in ComplianceLinks.allWebUrls) {
            assertTrue("Expected https://ferni.ai/ URL: $url", url.startsWith("https://ferni.ai/"))
        }
        assertTrue(ComplianceLinks.PRIVACY_POLICY_URL.contains("/privacy"))
        assertTrue(ComplianceLinks.DELETE_ACCOUNT_URL.contains("/delete-account"))
    }

    @Test
    fun failedCall988ShowsInlineFallbackKeeping988Visible() {
        val noHandler = ComplianceActionLauncher.launch(ComplianceLinks.CALL_988_URI) { false }
        assertEquals(ComplianceActionLauncher.CALL_988_FALLBACK, noHandler)
        assertTrue(noHandler?.contains("988") == true)

        val securityDenied = ComplianceActionLauncher.launch(ComplianceLinks.CALL_988_URI) {
            throw SecurityException("No dialer permission")
        }
        assertEquals(ComplianceActionLauncher.CALL_988_FALLBACK, securityDenied)

        assertNull(ComplianceActionLauncher.launch(ComplianceLinks.CALL_988_URI) { true })
    }

    @Test
    fun failedText988ShowsInlineFallbackKeeping988Visible() {
        val noHandler = ComplianceActionLauncher.launch(ComplianceLinks.TEXT_988_URI) { false }
        assertEquals(ComplianceActionLauncher.TEXT_988_FALLBACK, noHandler)
        assertTrue(noHandler?.contains("988") == true)

        val missingApp = ComplianceActionLauncher.launch(ComplianceLinks.TEXT_988_URI) {
            throw IllegalStateException("No SMS activity found")
        }
        assertEquals(ComplianceActionLauncher.TEXT_988_FALLBACK, missingApp)

        assertNull(ComplianceActionLauncher.launch(ComplianceLinks.TEXT_988_URI) { true })
    }
}
