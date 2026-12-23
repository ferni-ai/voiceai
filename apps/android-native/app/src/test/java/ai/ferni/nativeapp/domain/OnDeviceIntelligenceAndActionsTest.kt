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

    @Test
    fun `dispatcher routes signed shortcuts end-to-end through main-set seam`() {
        val persistence = InMemoryOfflineMemoTriagePersistence()
        val queue = OfflineMemoTriageQueue(distiller, nowMs = { 1_700_000_000_000L }, initialPersistence = persistence)
        val router = FerniAppFunctionRouter(queue)
        val handler = object : AppFunctionShortcutHandler {
            override val isSupported: Boolean = true
            override fun handleSignedShortcut(
                functionWireId: String?,
                payloadText: String?,
                isAuthenticCaller: Boolean,
                hadCrisis: Boolean,
                uid: String?,
            ): AppFunctionOutcome {
                val fn = FerniAppFunction.fromWireId(functionWireId) ?: return AppFunctionOutcome.Blocked("Unknown Ferni shortcut.")
                return router.execute(fn, true, isAuthenticCaller, hadCrisis, uid, payloadText)
            }
            override fun queuedNotes(uid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope> {
                if (hadCrisis) { queue.reset(); return emptyList() }
                queue.useAccount(uid)
                return queue.items
            }
            override fun drainQueuedNotes(uid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope> =
                queue.drainForSync(uid, hadCrisis)
            override fun clearOnSignOutOrCrisis(uid: String?) {
                if (!uid.isNullOrBlank()) queue.forget(uid)
                queue.reset()
            }
        }

        var selectedSurface: CompanionSurface? = null
        var quickTalkCount = 0
        var lastNotice: String? = null

        // Flag off blocks before reaching handler.
        val blockedOff = AppFunctionIntentDispatcher.dispatchSignedShortcut(
            handler = handler,
            superpowersEnabled = false,
            isAuthenticCaller = true,
            hadCrisis = false,
            uid = "u1",
            functionWireId = FerniAppFunction.START_BRIEFING.wireId,
            payloadText = null,
            onSelectSurface = { selectedSurface = it },
            onRequestQuickTalk = { quickTalkCount += 1 },
            onNotice = { lastNotice = it },
        )
        assertTrue(blockedOff is AppFunctionOutcome.Blocked)
        assertNull(selectedSurface)
        assertEquals(0, quickTalkCount)

        // Signed capturePromise shortcut distills, persists, and surfaces confirmation notice.
        val captured = AppFunctionIntentDispatcher.dispatchSignedShortcut(
            handler = handler,
            superpowersEnabled = true,
            isAuthenticCaller = true,
            hadCrisis = false,
            uid = "u1",
            functionWireId = FerniAppFunction.CAPTURE_PROMISE.wireId,
            payloadText = "Promise to send report to ops@example.com tomorrow",
            onSelectSurface = { selectedSurface = it },
            onRequestQuickTalk = { quickTalkCount += 1 },
            onNotice = { lastNotice = it },
        )
        assertTrue(captured is AppFunctionOutcome.Captured)
        assertEquals("Noted for now as a private promise.", lastNotice)
        assertEquals(1, handler.queuedNotes("u1", hadCrisis = false).size)

        // Signed startBriefing shortcut routes to THE_ROOM and queues Quick Talk.
        val briefing = AppFunctionIntentDispatcher.dispatchSignedShortcut(
            handler = handler,
            superpowersEnabled = true,
            isAuthenticCaller = true,
            hadCrisis = false,
            uid = "u1",
            functionWireId = FerniAppFunction.START_BRIEFING.wireId,
            payloadText = null,
            onSelectSurface = { selectedSurface = it },
            onRequestQuickTalk = { quickTalkCount += 1 },
            onNotice = { lastNotice = it },
        )
        assertTrue(briefing is AppFunctionOutcome.RouteToSurface)
        assertEquals(CompanionSurface.THE_ROOM, selectedSurface)
        assertEquals(1, quickTalkCount)

        // Signed checkRituals routes to YOUR_WORLD without auto-starting talk.
        val rituals = AppFunctionIntentDispatcher.dispatchSignedShortcut(
            handler = handler,
            superpowersEnabled = true,
            isAuthenticCaller = true,
            hadCrisis = false,
            uid = "u1",
            functionWireId = FerniAppFunction.CHECK_RITUALS.wireId,
            payloadText = null,
            onSelectSurface = { selectedSurface = it },
            onRequestQuickTalk = { quickTalkCount += 1 },
            onNotice = { lastNotice = it },
        )
        assertTrue(rituals is AppFunctionOutcome.RouteToSurface)
        assertEquals(CompanionSurface.YOUR_WORLD, selectedSurface)
        assertEquals(1, quickTalkCount)
    }

    @Test
    fun `offline triage queue persists per account across recreation and wipes on drain forget and crisis`() {
        val sharedPersistence = InMemoryOfflineMemoTriagePersistence()

        val first = OfflineMemoTriageQueue(distiller, nowMs = { 1_700_000_000_000L }, initialPersistence = sharedPersistence)
        assertNotNull(first.captureForAccount("user-a", "Promise to call (555) 014-8821 tomorrow", hadCrisis = false))
        assertNotNull(first.captureForAccount("user-b", "Calm walk after work", hadCrisis = false))

        // Simulate process restart with a brand-new queue backed by the same persistence store.
        val restarted = OfflineMemoTriageQueue(distiller, nowMs = { 1_700_000_000_000L }, initialPersistence = sharedPersistence)
        restarted.useAccount("user-a")
        assertEquals(1, restarted.items.size)
        assertEquals(DistilledNoteKind.PROMISE, restarted.items.single().kind)
        assertFalse(restarted.items.single().redactedSnippet.contains("014-8821"))

        // Drain consumes items and clears persisted storage for user-a.
        val drained = restarted.drainForSync("user-a", hadCrisis = false)
        assertEquals(1, drained.size)
        val afterDrain = OfflineMemoTriageQueue(distiller, initialPersistence = sharedPersistence)
        afterDrain.useAccount("user-a")
        assertTrue(afterDrain.items.isEmpty())

        // user-b stayed isolated until forget (sign-out) wipes persisted storage.
        afterDrain.useAccount("user-b")
        assertEquals(1, afterDrain.items.size)
        afterDrain.forget("user-b")
        val afterForget = OfflineMemoTriageQueue(distiller, initialPersistence = sharedPersistence)
        afterForget.useAccount("user-b")
        assertTrue(afterForget.items.isEmpty())

        // Crisis wipes persisted storage too.
        assertNotNull(afterForget.captureForAccount("user-c", "Evening reflection", hadCrisis = false))
        assertNull(afterForget.captureForAccount("user-c", "Blocked", hadCrisis = true))
        val afterCrisis = OfflineMemoTriageQueue(distiller, initialPersistence = sharedPersistence)
        afterCrisis.useAccount("user-c")
        assertTrue(afterCrisis.items.isEmpty())
    }
}
