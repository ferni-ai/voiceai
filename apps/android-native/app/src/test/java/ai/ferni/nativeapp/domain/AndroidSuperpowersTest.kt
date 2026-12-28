package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.BuildConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class AndroidSuperpowersTest {
    @Test
    fun androidSuperpowersFlagDefaultsOff() {
        assertFalse(BuildConfig.ANDROID_SUPERPOWERS_ENABLED)
    }

    @Test
    fun companionControllerDrivesCallLifecycleMuteAndCrisisSuppression() {
        val controller = CompanionController()
        controller.selectSurface(CompanionSurface.OUR_STORY)
        assertEquals(CompanionSurface.OUR_STORY, controller.state.effectiveSurface(shellEnabled = true))

        controller.startTalk()
        assertEquals(CallPhase.CONNECTING, controller.state.phase)
        assertFalse(controller.state.showsNavigation(shellEnabled = true))
        assertEquals(CompanionSurface.THE_ROOM, controller.state.effectiveSurface(shellEnabled = true))

        controller.toggleMute()
        assertFalse(controller.state.isMuted)
        controller.markLive(AvatarExpression.SPEAKING)
        controller.toggleMute()
        assertTrue(controller.state.isMuted)

        assertNotNull(controller.scheduleGoodbye("goodbye_complete", 2_000L, nowMs = 1_000L))
        assertTrue(controller.state.isEnding)
        assertTrue(controller.continueConversation())
        assertFalse(controller.state.isEnding)

        // Crisis locks to The Room, shifts avatar to COMFORTING, resists expression overrides, and blocks goodbye auto-end.
        controller.markCrisis()
        assertTrue(controller.state.hadCrisis)
        assertEquals(AvatarExpression.COMFORTING, controller.state.expression)
        controller.setExpression(AvatarExpression.WARM)
        assertEquals(AvatarExpression.COMFORTING, controller.state.expression)
        assertNull(controller.scheduleGoodbye("goodbye_complete", 2_000L, nowMs = 5_000L))
        assertFalse(controller.state.showsNavigation(shellEnabled = true))

        controller.endCall()
        assertEquals(CallPhase.IDLE, controller.state.phase)
        assertFalse(controller.state.isMuted)
        assertEquals(AvatarExpression.COMFORTING, controller.state.expression)
    }

    @Test
    fun healthConnectPrivacyContractMatchesW7SchemaWindowDedupAndBounds() {
        assertEquals(1, HealthConnectPrivacyContract.clampWindowDays(0))
        assertEquals(14, HealthConnectPrivacyContract.clampWindowDays(14))
        assertEquals(35, HealthConnectPrivacyContract.clampWindowDays(120))
        assertEquals("/api/ambient-mode/sensors/w7-health", HealthConnectPrivacyContract.DISCONNECT_DELETE_PATH)
        assertEquals(
            setOf("stepCount", "sleepMinutes", "activeEnergyKcal", "exerciseMinutes", "restingHeartRateBpm", "hrvSdnnMs", "mindfulMinutes"),
            HealthConnectPrivacyContract.ALLOWED_METRICS,
        )

        val today = LocalDate.of(2026, 12, 17)
        val validWindow = (0 until 40).map { offset ->
            HealthConnectPrivacyContract.DailySummary(
                date = today.minusDays(offset.toLong()).toString(),
                metrics = mapOf(
                    "stepCount" to 5_000.0 + offset,
                    "rawSamples" to 72.0,
                    "steps" to 1_234.0, // legacy snake_case rejected by W7
                    "sleepMinutes" to 1_500.0, // exceeds 1440 bound
                    "restingHeartRateBpm" to -10.0,
                    "hrvSdnnMs" to Double.NaN,
                ),
            )
        } + listOf(
            // Duplicate date (latest wins) + invalid calendar date (dropped).
            HealthConnectPrivacyContract.DailySummary(date = "2026-12-17", metrics = mapOf("stepCount" to 9_999.0)),
            HealthConnectPrivacyContract.DailySummary(date = "2026-11-31", metrics = mapOf("stepCount" to 1_000.0)),
            HealthConnectPrivacyContract.DailySummary(date = "2027-01-01", metrics = mapOf("stepCount" to 1_000.0)),
        )

        assertTrue(HealthConnectPrivacyContract.sanitizeDailySummaries(validWindow, enabled = false, today = today).isEmpty())

        val sanitized = HealthConnectPrivacyContract.sanitizeDailySummaries(validWindow, enabled = true, today = today)
        assertEquals(35, sanitized.size)
        assertEquals(today.minusDays(34).toString(), sanitized.first().date)
        assertEquals("2026-12-17", sanitized.last().date)
        assertEquals(mapOf("stepCount" to 9_999.0), sanitized.last().metrics)
    }

    @Test
    fun hapticCuePolicyEnforcesFlagCrisisReduceMotionAndD5Budget() {
        val policy = HapticCuePolicy()
        assertFalse(policy.shouldPlay(EmotionalHapticCue.ARRIVAL, enabled = false, hadCrisis = false, reduceMotion = false))
        assertFalse(policy.shouldPlay(EmotionalHapticCue.ARRIVAL, enabled = true, hadCrisis = true, reduceMotion = false))
        assertFalse(policy.shouldPlay(EmotionalHapticCue.ARRIVAL, enabled = true, hadCrisis = false, reduceMotion = true))

        assertTrue(policy.shouldPlay(EmotionalHapticCue.ARRIVAL, enabled = true, hadCrisis = false, reduceMotion = false))
        assertEquals(0, policy.playfulCuesThisCall)

        repeat(4) {
            assertTrue(policy.shouldPlay(EmotionalHapticCue.SOFT_TAP, enabled = true, hadCrisis = false, reduceMotion = false))
        }
        assertFalse(policy.shouldPlay(EmotionalHapticCue.WARM_ACK, enabled = true, hadCrisis = false, reduceMotion = false))

        policy.resetCall()
        assertTrue(policy.shouldPlay(EmotionalHapticCue.CELEBRATION, enabled = true, hadCrisis = false, reduceMotion = false))
    }

    @Test
    fun callNotificationSpecReflectsFlagPhaseAndMuteState() {
        val off = AndroidCallNotificationSpec.build(
            superpowersEnabled = false,
            phase = CallPhase.LIVE,
            personaName = "Ferni",
            isMuted = false,
        )
        assertFalse(off.shouldShow)

        val live = AndroidCallNotificationSpec.build(
            superpowersEnabled = true,
            phase = CallPhase.LIVE,
            personaName = "  ",
            isMuted = false,
        )
        assertTrue(live.shouldShow)
        assertEquals("Ferni", live.personaName)
        assertEquals("Talking with Ferni", live.statusText)
        assertEquals("Mute", live.muteActionLabel)

        val muted = AndroidCallNotificationSpec.build(
            superpowersEnabled = true,
            phase = CallPhase.LIVE,
            personaName = "Maya",
            isMuted = true,
        )
        assertEquals("You're muted", muted.statusText)
        assertEquals("Unmute", muted.muteActionLabel)
    }
}
