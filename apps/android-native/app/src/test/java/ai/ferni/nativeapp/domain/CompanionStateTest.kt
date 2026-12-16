package ai.ferni.nativeapp.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CompanionStateTest {

    @Test
    fun standingDecisionD1EyelidCapsMatchTokens() {
        assertEquals(0xFFFFFFFFL, CompanionPolicy.eyelidCapArgb(isDark = false))
        assertEquals(0xFFE6DFD4L, CompanionPolicy.eyelidCapArgb(isDark = true))
    }

    @Test
    fun standingDecisionsD2AndD8HoldForAllSurfaces() {
        val aiWord = Regex("\\bAI\\b", RegexOption.IGNORE_CASE)
        for (surface in CompanionSurface.entries) {
            assertTrue(surface.title.isNotBlank())
            assertTrue(surface.subtitle.isNotBlank())
            assertFalse("Surface title must not mention AI", aiWord.containsMatchIn(surface.title))
            assertFalse("Surface subtitle must not mention AI", aiWord.containsMatchIn(surface.subtitle))
        }
    }

    @Test
    fun shellNavigationHidesDuringActiveCallAndCrisis() {
        assertFalse(CompanionPolicy.showsNavigation(shellEnabled = false, phase = CallPhase.IDLE, hadCrisis = false))
        assertFalse(CompanionPolicy.showsNavigation(shellEnabled = true, phase = CallPhase.LIVE, hadCrisis = false))
        assertFalse(CompanionPolicy.showsNavigation(shellEnabled = true, phase = CallPhase.IDLE, hadCrisis = true))
        assertTrue(CompanionPolicy.showsNavigation(shellEnabled = true, phase = CallPhase.IDLE, hadCrisis = false))

        assertEquals(
            CompanionSurface.THE_ROOM,
            CompanionPolicy.effectiveSurface(CompanionSurface.OUR_STORY, shellEnabled = true, phase = CallPhase.LIVE, hadCrisis = false),
        )
        assertEquals(
            CompanionSurface.THE_ROOM,
            CompanionPolicy.effectiveSurface(CompanionSurface.YOUR_WORLD, shellEnabled = true, phase = CallPhase.IDLE, hadCrisis = true),
        )
        assertEquals(
            CompanionSurface.YOUR_WORLD,
            CompanionPolicy.effectiveSurface(CompanionSurface.YOUR_WORLD, shellEnabled = true, phase = CallPhase.IDLE, hadCrisis = false),
        )
    }

    @Test
    fun conversationEndFailsClosedOnNonPlannedAndCrisisAndCapsHoldAt8Seconds() {
        val controller = ConversationEndController()
        // Missing or non-planned reasons fail closed.
        assertNull(controller.schedule(reason = null, delayMs = 2000L, nowMs = 1000L, hadCrisis = false))
        assertNull(controller.schedule(reason = "idle_timeout", delayMs = 2000L, nowMs = 1000L, hadCrisis = false))
        assertNull(controller.schedule(reason = "goodbye_complete", delayMs = 2000L, nowMs = 1000L, hadCrisis = true))
        assertNull(controller.hold(nowMs = 1000L))
        assertFalse(controller.isEnding)

        // Planned goodbye schedules, hold caps at 8s, cancel reopens cleanly.
        assertEquals(3_000L, controller.schedule(reason = "goodbye_complete", delayMs = null, nowMs = 1_000L, hadCrisis = false))
        assertEquals(4_000L, controller.hold(nowMs = 2_000L))
        assertEquals(9_000L, controller.hold(nowMs = 8_000L))
        assertTrue(controller.cancel())
        assertFalse(controller.isEnding)
        assertFalse(controller.cancel())

        // agent_exit defaults to 1.5s.
        assertEquals(2_500L, controller.schedule(reason = "agent_exit", delayMs = null, nowMs = 1_000L, hadCrisis = false))
    }

    @Test
    fun playfulHapticsSuppressedDuringCrisisOrReduceMotion() {
        assertTrue(CompanionPolicy.allowsPlayfulHaptics(hadCrisis = false, reduceMotion = false))
        assertFalse(CompanionPolicy.allowsPlayfulHaptics(hadCrisis = true, reduceMotion = false))
        assertFalse(CompanionPolicy.allowsPlayfulHaptics(hadCrisis = false, reduceMotion = true))
    }
}
