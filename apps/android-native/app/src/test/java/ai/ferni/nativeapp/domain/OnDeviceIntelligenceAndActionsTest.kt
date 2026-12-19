package ai.ferni.nativeapp.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.Callable
import java.util.concurrent.Executors

class OnDeviceIntelligenceAndActionsTest {
    private val distiller = DeterministicOnDeviceDistiller()

    @Test
    fun `redacts urls emails currency-before-phones and phone extensions without mangling adjacent words`() {
        val raw = "Email maya.lin@example.com or call (555)-014-8821 x123, +44 20 7946 0958 ext. 402, or 5550199 about Https://example.com/offer and WWW.EXAMPLE.COM/x for \$123456.78 and USD 15,000."
        val redacted = DeterministicOnDeviceDistiller.redactPII(raw)
        assertFalse(redacted.contains("maya.lin@example.com"))
        assertFalse(redacted.contains("014-8821"))
        assertFalse(redacted.contains("x123"))
        assertFalse(redacted.contains("ext. 402"))
        assertFalse(redacted.contains("5550199"))
        assertFalse(redacted.contains("([number]"))
        assertFalse(redacted.lowercase().contains("example.com"))
        assertFalse(redacted.contains("123456.78"))
        assertFalse(redacted.contains("15,000"))
        assertFalse(redacted.contains("\$[number]"))
        assertTrue(redacted.contains("[email]"))
        assertTrue(redacted.contains("[number]"))
        assertTrue(redacted.contains("[link]"))
        assertTrue(redacted.contains("[amount]"))

        // Currency suffix must require a word boundary so "$50 boundary" does not become "[amount]oundary".
        val boundaryNote = distiller.distill("Discuss \$50 boundary before Friday.", nowMs = 5L)
        assertEquals(DistilledNoteKind.REHEARSAL, boundaryNote?.kind)
        assertTrue(boundaryNote?.redactedSnippet?.contains("[amount] boundary") == true)
        assertTrue(boundaryNote?.topicTags?.contains("relationships") == true)
    }

    @Test
    fun `whole word classification never matches substrings`() {
        val benign = distiller.distill("Walking past the quiet orchard and forest path.", nowMs = 1L)
        assertEquals(DistilledNoteKind.REFLECTION, benign?.kind)

        val rehearsal = distiller.distill("Need to rehearse a boundary conversation before Friday.", nowMs = 2L)
        assertEquals(DistilledNoteKind.REHEARSAL, rehearsal?.kind)
        assertTrue(rehearsal?.topicTags?.contains("relationships") == true)

        val promise = distiller.distill("I promise to send the project deadline update tomorrow.", nowMs = 3L)
        assertEquals(DistilledNoteKind.PROMISE, promise?.kind)
        assertTrue(promise?.topicTags?.contains("work") == true)

        val energy = distiller.distill("Exhausted after poor sleep and feeling stressed today.", nowMs = 4L)
        assertEquals(DistilledNoteKind.ENERGY, energy?.kind)
        assertEquals(CoarseValence.STRETCHED, energy?.valence)
        assertTrue(energy?.topicTags?.contains("health") == true)

        assertNull(distiller.distill("   \n\t  "))
    }

    @Test
    fun `offline triage queue enforces uid isolation bounds drain and crisis wipe`() {
        val queue = OfflineMemoTriageQueue(distiller, nowMs = { 1_700_000_000_000L })

        assertNull(queue.capture("Signed out thought", hadCrisis = false))
        assertTrue(queue.items.isEmpty())
        assertTrue(queue.drainForSync(null, hadCrisis = false).isEmpty())

        queue.useAccount("user-a")
        for (i in 1..30) queue.capture("Promise to follow up on item $i tomorrow", hadCrisis = false)
        assertEquals(OfflineMemoTriageQueue.MAX_QUEUED_ITEMS, queue.items.size)
        assertTrue(queue.items.last().redactedSnippet.contains("30"))

        assertTrue(queue.drainForSync("user-b", hadCrisis = false).isEmpty())
        assertEquals(OfflineMemoTriageQueue.MAX_QUEUED_ITEMS, queue.items.size)

        val drained = queue.drainForSync("user-a", hadCrisis = false)
        assertEquals(OfflineMemoTriageQueue.MAX_QUEUED_ITEMS, drained.size)
        assertTrue(queue.items.isEmpty())

        assertNotNull(queue.capture("Note for user-a", hadCrisis = false))
        queue.useAccount("user-b")
        assertTrue(queue.items.isEmpty())

        assertNotNull(queue.capture("Calm walk after work", hadCrisis = false))
        assertNull(queue.capture("Blocked", hadCrisis = true))
        assertTrue(queue.items.isEmpty())

        assertNotNull(queue.capture("Morning reflection", hadCrisis = false))
        assertTrue(queue.drainForSync("user-b", hadCrisis = true).isEmpty())
        assertTrue(queue.items.isEmpty())
    }

    @Test
    fun `app function router enforces flag auth crisis sign-in empty payload and routes cleanly`() {
        val queue = OfflineMemoTriageQueue(distiller, nowMs = { 1_700_000_000_000L })
        val router = FerniAppFunctionRouter(queue)

        assertTrue(router.execute(FerniAppFunction.START_BRIEFING, false, true, false, "u1") is AppFunctionOutcome.Blocked)
        assertTrue(router.execute(FerniAppFunction.START_BRIEFING, true, false, false, "u1") is AppFunctionOutcome.Blocked)
        assertTrue(router.execute(FerniAppFunction.START_BRIEFING, true, true, false, null) is AppFunctionOutcome.Blocked)
        assertTrue(router.execute(FerniAppFunction.CAPTURE_PROMISE, true, true, false, "u1", "   ") is AppFunctionOutcome.Blocked)

        val captured = router.execute(
            FerniAppFunction.CAPTURE_PROMISE, true, true, false, "u1",
            "Promise to call (555) 014-8821 tomorrow about the launch",
        ) as AppFunctionOutcome.Captured
        assertEquals(DistilledNoteKind.PROMISE, captured.envelope.kind)
        assertEquals("Noted for now as a private promise.", captured.summary)
        assertFalse(captured.envelope.redactedSnippet.contains("014-8821"))
        assertEquals(1, queue.items.size)

        val briefing = router.execute(FerniAppFunction.START_BRIEFING, true, true, false, "u1") as AppFunctionOutcome.RouteToSurface
        assertEquals(CompanionSurface.THE_ROOM, briefing.surface)
        assertTrue(briefing.startTalk)

        val rehearse = router.execute(FerniAppFunction.REHEARSE_REPLY, true, true, false, "u1") as AppFunctionOutcome.RouteToSurface
        assertEquals(CompanionSurface.YOUR_WORLD, rehearse.surface)
        assertFalse(rehearse.startTalk)

        val rituals = router.execute(FerniAppFunction.CHECK_RITUALS, true, true, false, "u1") as AppFunctionOutcome.RouteToSurface
        assertEquals(CompanionSurface.YOUR_WORLD, rituals.surface)
        assertFalse(rituals.startTalk)

        val crisisBlocked = router.execute(FerniAppFunction.CHECK_RITUALS, true, true, true, "u1")
        assertTrue(crisisBlocked is AppFunctionOutcome.Blocked)
        assertTrue(queue.items.isEmpty())
        assertEquals(FerniAppFunction.CAPTURE_PROMISE, FerniAppFunction.fromWireId("capturePromise"))
        assertNull(FerniAppFunction.fromWireId("unknown"))
    }

    @Test
    fun `concurrent router captures and drains never mix accounts or corrupt queue`() {
        val queue = OfflineMemoTriageQueue(distiller, nowMs = { 1_700_000_000_000L })
        val router = FerniAppFunctionRouter(queue)
        val pool = Executors.newFixedThreadPool(4)
        try {
            val tasks = (0 until 4).map { worker ->
                Callable {
                    val uid = if (worker % 2 == 0) "user-alpha" else "user-beta"
                    repeat(80) { i ->
                        router.execute(FerniAppFunction.CAPTURE_PROMISE, true, true, false, uid, "Promise $uid-$i tomorrow")
                        val drained = queue.drainForSync(uid, hadCrisis = false)
                        for (item in drained) {
                            assertTrue("Cross-account leak: ${item.redactedSnippet} drained for $uid", item.redactedSnippet.contains(uid))
                        }
                    }
                }
            }
            pool.invokeAll(tasks).forEach { it.get() }
        } finally {
            pool.shutdownNow()
        }
    }
}
