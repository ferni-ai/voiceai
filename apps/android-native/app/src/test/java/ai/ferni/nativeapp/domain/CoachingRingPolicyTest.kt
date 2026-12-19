package ai.ferni.nativeapp.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class CoachingRingPolicyTest {
    @Test
    fun `telecomRing flag defaults off and policy fails closed on every safety gate`() {
        assertFalse(ai.ferni.nativeapp.BuildConfig.TELECOM_RING_ENABLED)
        assertEquals(
            CoachingRingDecision.FLAG_OFF,
            CoachingRingPolicy.evaluate(
                enabled = ai.ferni.nativeapp.BuildConfig.TELECOM_RING_ENABLED,
                optedIn = true,
                hadCrisis = false,
            ),
        )
        assertEquals(
            CoachingRingDecision.NOT_OPTED_IN,
            CoachingRingPolicy.evaluate(enabled = true, optedIn = false, hadCrisis = false),
        )
        assertEquals(
            CoachingRingDecision.CRISIS_COOLDOWN,
            CoachingRingPolicy.evaluate(enabled = true, optedIn = true, hadCrisis = true),
        )
        assertEquals(
            CoachingRingDecision.FOCUS_ACTIVE,
            CoachingRingPolicy.evaluate(enabled = true, optedIn = true, hadCrisis = false, focusActive = true),
        )
        assertEquals(
            CoachingRingDecision.QUIET_HOURS,
            CoachingRingPolicy.evaluate(enabled = true, optedIn = true, hadCrisis = false, inQuietHours = true),
        )
        assertEquals(
            CoachingRingDecision.CALL_ACTIVE,
            CoachingRingPolicy.evaluate(enabled = true, optedIn = true, hadCrisis = false, callActive = true),
        )
        assertEquals(
            CoachingRingDecision.ALLOW,
            CoachingRingPolicy.evaluate(enabled = true, optedIn = true, hadCrisis = false),
        )
    }

    @Test
    fun `caller title sanitization strips unsafe or private coaching text to Ferni`() {
        assertEquals("Maya", CoachingRingRequest.sanitizeCallerTitle("Maya"))
        assertEquals("Ferni", CoachingRingRequest.sanitizeCallerTitle("Board prep: ask for $250k\nnow"))
        assertEquals("Ferni", CoachingRingRequest.sanitizeCallerTitle("   "))
        assertNull(CoachingRingRequest.create("   ", "Maya", "maya-santos"))

        val created = CoachingRingRequest.create("ring-99", "Maya", "maya-santos")
        assertNotNull(created)
        assertEquals("Maya", created?.callerName)
        assertEquals("maya-santos", created?.personaId)
    }
}
