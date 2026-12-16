package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.BuildConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CompanionStateTest {

    @Test
    fun buildFlagDefaultsOffAndStandingDecisionD1EyelidCapsMatchTokens() {
        assertFalse("COMPANION_SHELL_ENABLED must default off", BuildConfig.COMPANION_SHELL_ENABLED)
        assertEquals(0xFFFFFFFFL, CompanionPolicy.eyelidCapArgb(isDark = false))
        assertEquals(0xFFE6DFD4L, CompanionPolicy.eyelidCapArgb(isDark = true))
    }

    @Test
    fun standingDecisionsD2AndD8HoldForAllSurfaces() {
        val aiPattern = Regex("(?<![A-Za-z])(AI|A\\.I\\.|artificial intelligence)(?![A-Za-z])", RegexOption.IGNORE_CASE)
        for (surface in CompanionSurface.entries) {
            assertTrue(surface.title.isNotBlank())
            assertTrue(surface.subtitle.isNotBlank())
            assertFalse("Surface title must not mention AI", aiPattern.containsMatchIn(surface.title))
            assertFalse("Surface subtitle must not mention AI", aiPattern.containsMatchIn(surface.subtitle))
            assertFalse("Subtitle must be plain copy (D8)", surface.subtitle.contains("Chronicle", ignoreCase = true))
        }
    }

    @Test
    fun shellNavigationHidesWhenFlagOffOrDuringAnyActiveCallPhaseOrCrisis() {
        assertFalse(CompanionPolicy.showsNavigation(shellEnabled = false, phase = CallPhase.IDLE, hadCrisis = false))
        assertEquals(
            CompanionSurface.THE_ROOM,
            CompanionPolicy.effectiveSurface(CompanionSurface.YOUR_WORLD, shellEnabled = false, phase = CallPhase.IDLE, hadCrisis = false),
        )
        for (active in listOf(CallPhase.CONNECTING, CallPhase.WAITING_FOR_FERNI, CallPhase.LIVE, CallPhase.RECONNECTING)) {
            assertTrue("$active should be active", active.isActive)
            assertFalse(CompanionPolicy.showsNavigation(shellEnabled = true, phase = active, hadCrisis = false))
            assertEquals(
                CompanionSurface.THE_ROOM,
                CompanionPolicy.effectiveSurface(CompanionSurface.OUR_STORY, shellEnabled = true, phase = active, hadCrisis = false),
            )
        }
        for (inactive in listOf(CallPhase.IDLE, CallPhase.ENDED, CallPhase.FAILED)) {
            assertFalse("$inactive should not be active", inactive.isActive)
            assertTrue(CompanionPolicy.showsNavigation(shellEnabled = true, phase = inactive, hadCrisis = false))
            assertFalse(CompanionPolicy.showsNavigation(shellEnabled = true, phase = inactive, hadCrisis = true))
        }
        assertEquals(
            CompanionSurface.YOUR_WORLD,
            CompanionPolicy.effectiveSurface(CompanionSurface.YOUR_WORLD, shellEnabled = true, phase = CallPhase.IDLE, hadCrisis = false),
        )
    }

    @Test
    fun conversationEndFailsClosedClampsDelayCancelsOnMidWrapUpCrisisAndCapsHold() {
        val controller = ConversationEndController()
        assertNull(controller.schedule(reason = null, delayMs = 2_000L, nowMs = 1_000L, hadCrisis = false))
        assertNull(controller.schedule(reason = "idle_timeout", delayMs = 2_000L, nowMs = 1_000L, hadCrisis = false))
        assertNull(controller.schedule(reason = "goodbye_complete", delayMs = 2_000L, nowMs = 1_000L, hadCrisis = true))
        assertNull(controller.hold(nowMs = 1_000L))
        assertFalse(controller.isEnding)

        // Delay clamps to [0, 8_000] and planned reasons schedule cleanly.
        assertEquals(1_000L, controller.schedule(reason = "idle_after_goodbye", delayMs = -500L, nowMs = 1_000L, hadCrisis = false))
        assertEquals(9_000L, controller.schedule(reason = "user_request", delayMs = 30_000L, nowMs = 1_000L, hadCrisis = false))

        // Crisis arriving mid-wrap-up must cancel any armed auto-disconnect.
        assertEquals(3_000L, controller.schedule(reason = "goodbye_complete", delayMs = null, nowMs = 1_000L, hadCrisis = false))
        assertTrue(controller.isEnding)
        assertNull(controller.schedule(reason = "goodbye_complete", delayMs = 2_000L, nowMs = 1_500L, hadCrisis = true))
        assertFalse("Crisis mid-wrap-up must disarm pending auto-disconnect", controller.isEnding)

        // Hold caps at 8s (never goes backward if nowMs > endedAtMs + 8s); cancel reopens cleanly.
        assertEquals(3_000L, controller.schedule(reason = "goodbye_complete", delayMs = null, nowMs = 1_000L, hadCrisis = false))
        assertEquals(4_000L, controller.hold(nowMs = 2_000L))
        assertEquals(9_000L, controller.hold(nowMs = 8_000L))
        assertEquals(12_000L, controller.hold(nowMs = 12_000L))
        assertTrue(controller.cancel())
        assertFalse(controller.cancel())
        assertEquals(2_500L, controller.schedule(reason = "agent_exit", delayMs = null, nowMs = 1_000L, hadCrisis = false))
    }

    @Test
    fun playfulHapticsSuppressedDuringCrisisOrReduceMotion() {
        assertTrue(CompanionPolicy.allowsPlayfulHaptics(hadCrisis = false, reduceMotion = false))
        assertFalse(CompanionPolicy.allowsPlayfulHaptics(hadCrisis = true, reduceMotion = false))
        assertFalse(CompanionPolicy.allowsPlayfulHaptics(hadCrisis = false, reduceMotion = true))
    }
}
