package ai.ferni.nativeapp.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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
    fun `caller title sanitization and push map parser strip unsafe text and reject non-ring pushes`() {
        assertEquals("Maya", CoachingRingRequest.sanitizeCallerTitle("Maya"))
        assertEquals("Ferni", CoachingRingRequest.sanitizeCallerTitle("Board prep: ask for $250k\nnow"))
        assertEquals("Ferni", CoachingRingRequest.sanitizeCallerTitle("   "))
        assertNull(CoachingRingRequest.create("   ", "Maya", "maya-santos"))

        assertNull(CoachingRingRequest.parse(mapOf("kind" to "alert", "ringId" to "ring-1")))
        assertNull(CoachingRingRequest.parse(mapOf("kind" to "coaching_ring")))

        val parsed = CoachingRingRequest.parse(
            mapOf(
                "kind" to "coaching_ring",
                "ringId" to "ring-99",
                "callerName" to "Maya",
                "personaId" to "maya-santos",
            ),
        )
        assertNotNull(parsed)
        assertEquals("ring-99", parsed?.ringId)
        assertEquals("Maya", parsed?.callerName)
        assertEquals("maya-santos", parsed?.personaId)
    }

    @Test
    fun `quiet hours window blocks 03 00 and 22 00 and allows daytime 08 00 and 14 00`() {
        assertTrue(CoachingRingPolicy.isInQuietHours(3))
        assertTrue(CoachingRingPolicy.isInQuietHours(22))
        assertTrue(CoachingRingPolicy.isInQuietHours(7))
        assertFalse(CoachingRingPolicy.isInQuietHours(8))
        assertFalse(CoachingRingPolicy.isInQuietHours(14))
    }
}
