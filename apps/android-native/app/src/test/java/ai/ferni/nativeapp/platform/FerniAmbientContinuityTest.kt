package ai.ferni.nativeapp.platform

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FerniAmbientContinuityTest {

    @Test
    fun liveUpdatePhasesProgressMonotonicallyAndExposeSegments() {
        val ordered = listOf(
            LiveUpdatePhase.CONNECTING,
            LiveUpdatePhase.LISTENING,
            LiveUpdatePhase.THINKING,
            LiveUpdatePhase.WORKING_ON_ERRAND,
            LiveUpdatePhase.READY,
        )
        var lastProgress = -1
        for ((index, phase) in ordered.withIndex()) {
            val state = FerniLiveUpdateProgress.buildState(phase = phase, personaName = "Maya")
            assertFalse(state.suppressed)
            assertEquals("Maya", state.title)
            assertTrue(state.progress > lastProgress)
            assertEquals(5, state.segments.size)
            assertEquals(index + 1, state.segments.count { it.completed })
            assertEquals(phase == LiveUpdatePhase.CONNECTING, state.indeterminate)
            lastProgress = state.progress
        }
        assertEquals(100, lastProgress)
    }

    @Test
    fun liveUpdateRedactsLockScreenPiiAndTranscriptHints() {
        val leakyEmail = FerniLiveUpdateProgress.buildState(
            phase = LiveUpdatePhase.WORKING_ON_ERRAND,
            personaName = "Call john@example.com",
            errandHint = "Email john@example.com about $450 invoice at https://bank.example/pay",
        )
        assertEquals("Ferni", leakyEmail.title)
        assertEquals("Working on errand", leakyEmail.publicSubtitle)
        assertFalse(leakyEmail.publicSubtitle.contains("john@example.com"))
        assertFalse(leakyEmail.publicSubtitle.contains("$450"))
        assertFalse(leakyEmail.publicSubtitle.contains("bank.example"))

        val leakyPhone = FerniLiveUpdateProgress.buildState(
            phase = LiveUpdatePhase.READY,
            errandHint = "Booked with (555) 867-5309 confirmation 982341",
        )
        assertEquals("Ready", leakyPhone.publicSubtitle)
        assertFalse(leakyPhone.publicSubtitle.contains("555"))
        assertFalse(leakyPhone.publicSubtitle.contains("982341"))

        val cleanHint = FerniLiveUpdateProgress.buildState(
            phase = LiveUpdatePhase.WORKING_ON_ERRAND,
            errandHint = "Checking dinner table availability",
        )
        assertEquals("Working on errand: Checking dinner table availability", cleanHint.publicSubtitle)
        assertTrue(cleanHint.publicSubtitle.length <= FerniLiveUpdateProgress.MAX_SUBTITLE_CHARS)

        val listeningIgnoresHint = FerniLiveUpdateProgress.buildState(
            phase = LiveUpdatePhase.LISTENING,
            errandHint = "Never show during listening",
        )
        assertEquals("Listening", listeningIgnoresHint.publicSubtitle)
    }

    @Test
    fun liveUpdateFailsClosedOnSafetyHoldAndChecksSdkGuard() {
        val held = FerniLiveUpdateProgress.buildState(
            phase = LiveUpdatePhase.WORKING_ON_ERRAND,
            personaName = "Maya",
            errandHint = "Dinner reservation",
            isSafetyHold = true,
        )
        assertTrue(held.suppressed)
        assertEquals("Ferni", held.title)
        assertEquals("Active session", held.publicSubtitle)
        assertEquals("Active", held.shortChipText)
        assertEquals(0, held.progress)
        assertFalse(held.indeterminate)
        assertTrue(held.segments.isEmpty())

        assertFalse(FerniLiveUpdateProgress.usesAndroid16ProgressStyle(35))
        assertTrue(FerniLiveUpdateProgress.usesAndroid16ProgressStyle(36))
    }

    @Test
    fun appFunctionsRouterValidatesBoundsDeepLinksAndZeroPiiEnvelopes() {
        assertEquals(
            FerniAppFunctionAction.START_VOICE_CHECK_IN,
            FerniAppFunctionsRouter.resolveById("StartFerniVoiceCheckIn"),
        )
        assertEquals(
            FerniAppFunctionAction.CAPTURE_AMBIENT_MEMO,
            FerniAppFunctionsRouter.resolveById("ai.ferni.appfunctions.CaptureAmbientMemo"),
        )
        assertEquals(
            FerniAppFunctionAction.CHECK_ACTIVE_ERRAND_STATUS,
            FerniAppFunctionsRouter.resolveById("CheckActiveErrandStatus"),
        )
        assertNull(FerniAppFunctionsRouter.resolveById("UnknownFunction"))

        val checkIn = FerniAppFunctionsRouter.dispatch(
            AppFunctionInvocation(FerniAppFunctionAction.START_VOICE_CHECK_IN),
            sdkInt = 36,
        )
        assertEquals(AppFunctionStatus.ACCEPTED, checkIn.status)
        assertEquals("ferni://call", checkIn.deepLinkUri)
        assertTrue(checkIn.api36AppFunctionsSupported)

        val memo = FerniAppFunctionsRouter.dispatch(
            AppFunctionInvocation(
                action = FerniAppFunctionAction.CAPTURE_AMBIENT_MEMO,
                payload = "Remind me to email alex@example.com about $200 before Friday",
            ),
            sdkInt = 35,
        )
        assertEquals(AppFunctionStatus.ACCEPTED, memo.status)
        assertEquals("ferni://memo", memo.deepLinkUri)
        assertTrue(memo.redacted)
        assertFalse(memo.api36AppFunctionsSupported)
        assertFalse(memo.summary.contains("alex@example.com"))
        assertFalse(memo.summary.contains("$200"))

        val errand = FerniAppFunctionsRouter.dispatch(
            AppFunctionInvocation(FerniAppFunctionAction.CHECK_ACTIVE_ERRAND_STATUS),
            sdkInt = 36,
        )
        assertEquals(AppFunctionStatus.ACCEPTED, errand.status)
        assertEquals("ferni://errands", errand.deepLinkUri)
    }

    @Test
    fun appFunctionsRouterEnforcesSafetyHoldAndInputBoundsFailClosed() {
        val held = FerniAppFunctionsRouter.dispatch(
            AppFunctionInvocation(
                action = FerniAppFunctionAction.START_VOICE_CHECK_IN,
                isSafetyHold = true,
            ),
            sdkInt = 36,
        )
        assertEquals(AppFunctionStatus.BLOCKED_SAFETY_HOLD, held.status)
        assertNull(held.deepLinkUri)
        assertTrue(held.redacted)

        val blankMemo = FerniAppFunctionsRouter.dispatch(
            AppFunctionInvocation(FerniAppFunctionAction.CAPTURE_AMBIENT_MEMO, payload = "   "),
            sdkInt = 36,
        )
        assertEquals(AppFunctionStatus.INVALID_INPUT, blankMemo.status)
        assertNull(blankMemo.deepLinkUri)

        val oversized = FerniAppFunctionsRouter.dispatch(
            AppFunctionInvocation(
                action = FerniAppFunctionAction.CAPTURE_AMBIENT_MEMO,
                payload = "a".repeat(FerniAppFunctionsRouter.MAX_INPUT_CHARS + 1),
            ),
            sdkInt = 36,
        )
        assertEquals(AppFunctionStatus.INVALID_INPUT, oversized.status)
        assertNull(oversized.deepLinkUri)

        val controlChar = FerniAppFunctionsRouter.dispatch(
            AppFunctionInvocation(
                action = FerniAppFunctionAction.CAPTURE_AMBIENT_MEMO,
                payload = "hello\u0000world",
            ),
            sdkInt = 36,
        )
        assertEquals(AppFunctionStatus.INVALID_INPUT, controlChar.status)
        assertNull(controlChar.deepLinkUri)

        for (badPayload in listOf("note\u007Fdel", "note\u0085nel")) {
            val rejected = FerniAppFunctionsRouter.dispatch(
                AppFunctionInvocation(FerniAppFunctionAction.CAPTURE_AMBIENT_MEMO, payload = badPayload),
                sdkInt = 36,
            )
            assertEquals(AppFunctionStatus.INVALID_INPUT, rejected.status)
            assertNull(rejected.deepLinkUri)
        }

        val stripped = FerniLiveUpdateProgress.buildState(
            phase = LiveUpdatePhase.WORKING_ON_ERRAND,
            personaName = "Ma\u007Fya\u0085",
            errandHint = "Book\u007F table\u0085 soon",
        )
        assertEquals("Maya", stripped.title)
        assertEquals("Working on errand: Book table soon", stripped.publicSubtitle)
    }

    @Test
    fun appFunctionsRouterRejectsForgedOrMismatchedDeepLinks() {
        val valid = FerniAppFunctionsRouter.dispatch(
            AppFunctionInvocation(FerniAppFunctionAction.CHECK_ACTIVE_ERRAND_STATUS),
            sdkInt = 36,
        )
        assertTrue(FerniAppFunctionsRouter.isAllowedDeepLink(valid))

        val forgedHost = valid.copy(deepLinkUri = "https://evil.example")
        val forgedTraversal = valid.copy(deepLinkUri = "ferni://errands/../evil")
        val mismatchedAction = valid.copy(
            functionId = FerniAppFunctionAction.START_VOICE_CHECK_IN.functionId,
            deepLinkUri = FerniAppFunctionAction.CHECK_ACTIVE_ERRAND_STATUS.deepLinkUri,
        )
        val blocked = valid.copy(status = AppFunctionStatus.BLOCKED_SAFETY_HOLD)

        assertFalse(FerniAppFunctionsRouter.isAllowedDeepLink(forgedHost))
        assertFalse(FerniAppFunctionsRouter.isAllowedDeepLink(forgedTraversal))
        assertFalse(FerniAppFunctionsRouter.isAllowedDeepLink(mismatchedAction))
        assertFalse(FerniAppFunctionsRouter.isAllowedDeepLink(blocked))
    }
}
