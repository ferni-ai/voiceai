package ai.ferni.nativeapp.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidSuperpowersTest {
    @Test
    fun companionControllerDrivesCallLifecycleMuteAndCrisisSuppression() {
        val controller = CompanionController()
        controller.selectSurface(CompanionSurface.OUR_STORY)
        assertEquals(CompanionSurface.OUR_STORY, controller.state.effectiveSurface(shellEnabled = true))

        // Starting talk moves back to The Room and hides navigation.
        controller.startTalk()
        assertEquals(CallPhase.CONNECTING, controller.state.phase)
        assertFalse(controller.state.showsNavigation(shellEnabled = true))
        assertEquals(CompanionSurface.THE_ROOM, controller.state.effectiveSurface(shellEnabled = true))

        // Mute toggles only when LIVE.
        controller.toggleMute()
        assertFalse(controller.state.isMuted)
        controller.markLive(AvatarExpression.SPEAKING)
        controller.toggleMute()
        assertTrue(controller.state.isMuted)

        // Planned goodbye schedules wrap-up; continue cancels it.
        assertNotNull(controller.scheduleGoodbye("goodbye_complete", 2_000L, nowMs = 1_000L))
        assertTrue(controller.state.isEnding)
        assertTrue(controller.continueConversation())
        assertFalse(controller.state.isEnding)

        // Crisis locks to The Room, shifts avatar to COMFORTING, and blocks goodbye auto-end.
        controller.markCrisis()
        assertTrue(controller.state.hadCrisis)
        assertEquals(AvatarExpression.COMFORTING, controller.state.expression)
        assertNull(controller.scheduleGoodbye("goodbye_complete", 2_000L, nowMs = 5_000L))
        assertFalse(controller.state.showsNavigation(shellEnabled = true))

        controller.endCall()
        assertEquals(CallPhase.IDLE, controller.state.phase)
        assertFalse(controller.state.isMuted)
    }

    @Test
    fun healthConnectPrivacyContractClamps35DaysAndStripsRawOrInvalidMetrics() {
        assertEquals(1, HealthConnectPrivacyContract.clampWindowDays(0))
        assertEquals(14, HealthConnectPrivacyContract.clampWindowDays(14))
        assertEquals(35, HealthConnectPrivacyContract.clampWindowDays(120))
        assertEquals("/api/ambient-mode/sensors/w7-health", HealthConnectPrivacyContract.DISCONNECT_DELETE_PATH)

        val raw = (1..40).map { day ->
            HealthConnectPrivacyContract.DailySummary(
                dayIso = "2026-11-${day.toString().padStart(2, '0')}T12:00:00Z",
                metrics = mapOf(
                    "steps" to 5_000.0 + day,
                    "raw_hr_samples" to 72.0,
                    "gps_lat" to 37.77,
                    "sleep_minutes" to -10.0,
                    "active_minutes" to Double.NaN,
                ),
            )
        }

        // Disabled -> always empty.
        assertTrue(HealthConnectPrivacyContract.sanitizeDailySummaries(raw, enabled = false).isEmpty())

        // Enabled -> capped to 35 days, date-only ISO, only allowed finite non-negative metrics kept.
        val sanitized = HealthConnectPrivacyContract.sanitizeDailySummaries(raw, enabled = true)
        assertEquals(35, sanitized.size)
        assertEquals("2026-11-06", sanitized.first().dayIso)
        assertEquals(setOf("steps"), sanitized.first().metrics.keys)
    }

    @Test
    fun hapticCuePolicyEnforcesFlagCrisisReduceMotionAndD5Budget() {
        val policy = HapticCuePolicy()
        assertFalse(policy.shouldPlay(EmotionalHapticCue.ARRIVAL, enabled = false, hadCrisis = false, reduceMotion = false))
        assertFalse(policy.shouldPlay(EmotionalHapticCue.ARRIVAL, enabled = true, hadCrisis = true, reduceMotion = false))
        assertFalse(policy.shouldPlay(EmotionalHapticCue.ARRIVAL, enabled = true, hadCrisis = false, reduceMotion = true))

        // Non-playful cues do not consume the D5 4-playful-cue budget.
        assertTrue(policy.shouldPlay(EmotionalHapticCue.ARRIVAL, enabled = true, hadCrisis = false, reduceMotion = false))
        assertEquals(0, policy.playfulCuesThisCall)

        // Up to 4 playful cues per call; 5th is blocked until resetCall().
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
