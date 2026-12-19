package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.platform.AndroidTrustCoordinator
import ai.ferni.nativeapp.platform.HttpPendingActionClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidTrustAndLiveUpdatesTest {

    @Test
    fun parsePendingActionMatchesRealServerSchemaAndRejectsNonPendingOrBadHashes() {
        val serverJson = """
            {"action":{"id":"act_987","kind":"send_text","payload":{"tool":"send_text","recipient":"Alex","text":"Confirm dinner at 7pm"},"actionHash":"abc12345def67890","moneyMoving":true,"createdAt":1766000000000,"expiresAt":1766000300000,"status":"pending"}}
        """.trimIndent()
        val parsed = PendingActionApprovalStore.parsePendingAction(serverJson)
        assertNotNull(parsed)
        assertEquals("act_987", parsed!!.actionId)
        assertEquals("Send text", parsed.title)
        assertEquals("Confirm dinner at 7pm", parsed.summary)
        assertEquals("Alex", parsed.recipient)
        assertEquals("abc12345def67890", parsed.actionHash)
        assertTrue(parsed.moneyMoving)
        assertEquals(1766000300000L, parsed.expiresAtMs)

        // Already decided or injection hash rejected.
        assertNull(PendingActionApprovalStore.parsePendingAction(serverJson.replace("\"pending\"", "\"approved\"")))
        assertFalse(PendingActionApprovalStore.isValidActionHash("bad\"hash"))
    }

    @Test
    fun pendingActionEnforcesArmingDelayRestartBiometricDeclineCrisisAndGenerationDrop() = runBlocking {
        var now = 1_000L; var ownerChecks = 0; var ownerAllows = true; var submits = 0
        var nextRes: ApprovalDecisionResult = ApprovalDecisionResult.Approved
        val fetchGate = CompletableDeferred<Unit>(); var blockFetch = false
        val fake = object : PendingActionApprovalClient {
            override suspend fun fetchAction(actionId: String, bearerToken: String): ApprovalLoadResult {
                if (blockFetch) fetchGate.await()
                return ApprovalLoadResult.Ready(PendingActionItem(actionId, "Send note", "Dinner at 7", "Alex", "hash_abc12345"))
            }
            override suspend fun submitDecision(actionId: String, decision: ApprovalDecision, actionHash: String, bearerToken: String): ApprovalDecisionResult {
                submits += 1; assertEquals("hash_abc12345", actionHash); return nextRes
            }
        }
        val store = PendingActionApprovalStore(fake, ownerCheck = { ownerChecks += 1; ownerAllows }, clockMs = { now })
        val token = "valid-token-0123456789abcdef"

        store.load("act-1", token, hadCrisis = false)
        // Non-vacuous arming delay: at +500ms neither ownerCheck nor POST runs.
        now = 1_500L
        assertEquals(ApprovalDecisionResult.NotArmedYet, store.decide(ApprovalDecision.APPROVE, token, false))
        assertEquals(0, ownerChecks); assertEquals(0, submits)

        // Foreground resume restarts arming timer.
        now = 2_600L; store.restartArmingTimer()
        now = 3_100L
        assertEquals(ApprovalDecisionResult.NotArmedYet, store.decide(ApprovalDecision.APPROVE, token, false))

        // Failed biometric check blocks POST.
        now = 4_700L; ownerAllows = false
        assertEquals(ApprovalDecisionResult.Cancelled, store.decide(ApprovalDecision.APPROVE, token, false))
        assertEquals(1, ownerChecks); assertEquals(0, submits)

        // Successful biometric check submits POST.
        ownerAllows = true
        assertEquals(ApprovalDecisionResult.Approved, store.decide(ApprovalDecision.APPROVE, token, false))
        assertEquals(2, ownerChecks); assertEquals(1, submits); assertTrue(store.state.isTerminal)

        // Decline requires neither arming delay nor biometric check.
        store.load("act-decline", token, hadCrisis = false)
        nextRes = ApprovalDecisionResult.Declined
        assertEquals(ApprovalDecisionResult.Declined, store.decide(ApprovalDecision.DECLINE, token, false))
        assertEquals(2, ownerChecks)

        // Crisis pauses loading and decision.
        store.load("act-crisis", token, hadCrisis = true)
        assertNull(store.state.item); assertTrue(store.state.isTerminal)

        // Generation drop on reset cancels stale in-flight load.
        blockFetch = true
        val inFlight = async(start = CoroutineStart.UNDISPATCHED) { store.load("act-3", token, false) }
        assertTrue(store.state.isLoading); store.reset(); fetchGate.complete(Unit); inFlight.await()
        assertNull(store.state.item)

        // Path traversal & bad hash rejected at HTTP boundary.
        val http = HttpPendingActionClient("https://app.ferni.ai")
        assertEquals(ApprovalLoadResult.NotFound, http.fetchAction("../etc", token))
        assertEquals(ApprovalDecisionResult.NotFound, http.submitDecision("act-1", ApprovalDecision.APPROVE, "bad\"hash", token))
    }

    @Test
    fun liveUpdateHealthConsentAndWidgetEnforceCrisisFlagsAndMidnightRollover() = runBlocking {
        assertNull(AndroidLiveUpdateSpec.build(false, false, LiveUpdateStage.DRAFTING))
        assertNull(AndroidLiveUpdateSpec.build(true, true, LiveUpdateStage.READY_FOR_APPROVAL))
        val aiRegex = Regex("\\bAI\\b", RegexOption.IGNORE_CASE)
        LiveUpdateStage.entries.forEach { s ->
            val spec = AndroidLiveUpdateSpec.build(true, false, s)!!
            assertTrue(spec.shortCriticalText.length <= AndroidLiveUpdateSpec.MAX_SHORT_CHIP_LEN)
            assertFalse(aiRegex.containsMatchIn("${spec.title} ${spec.detail} ${spec.shortCriticalText}"))
        }

        var purgeOk = false
        val health = HealthConnectConsentStore(object : HealthPurgeClient { override suspend fun purgeHealthSummaries(bearerToken: String) = purgeOk })
        health.useAccount("u1")
        assertFalse(health.setOptIn(true, superpowersEnabled = false, hadCrisis = false))
        assertTrue(health.setOptIn(true, superpowersEnabled = true, hadCrisis = false))
        health.suppressForCrisis(); assertFalse(health.isEnabled)
        health.setOptIn(true, true, false)
        assertFalse(health.disconnectAndPurge("valid-token-0123456789abcdef"))
        assertTrue(health.statusNotice!!.contains("wasn't confirmed"))
        purgeOk = true
        assertTrue(health.disconnectAndPurge("valid-token-0123456789abcdef"))
        assertTrue(health.statusNotice!!.contains("removed"))
        health.forget("u1"); assertNull(health.currentUid)

        val widget = InMemoryDailyRhythmPersistence()
        val snap = DailyRhythmWidgetSnapshot(3, 4, 8, "2026-12-18")
        widget.save(snap, isCrisis = false)
        assertEquals(3, widget.load("2026-12-18").effectiveCompletedToday("2026-12-18"))
        assertEquals(0, widget.load("2026-12-19").effectiveCompletedToday("2026-12-19"))
        widget.save(snap, isCrisis = true)
        assertEquals(0, widget.load("2026-12-18").safeCompleted)
    }

    @Test
    fun deepLinkRoutesPendingApprovalAndEmitsFullLiveUpdateStageSequence() = runBlocking {
        // Strict deep-link parser rejects non-https, foreign hosts, traversal, and non-VIEW actions.
        assertEquals("act_42", PendingActionDeepLink.extractActionId(PendingActionDeepLink.ACTION_VIEW, "https://app.ferni.ai/p/act_42", "https://app.ferni.ai"))
        assertEquals("act_42", PendingActionDeepLink.extractActionId(PendingActionDeepLink.ACTION_VIEW, "https://app.ferni.ai/p/act_42/", "https://app.ferni.ai"))
        assertNull(PendingActionDeepLink.extractActionId(PendingActionDeepLink.ACTION_VIEW, "http://app.ferni.ai/p/act_42", "https://app.ferni.ai"))
        assertNull(PendingActionDeepLink.extractActionId(PendingActionDeepLink.ACTION_VIEW, "https://evil.example/p/act_42", "https://app.ferni.ai"))
        assertNull(PendingActionDeepLink.extractActionId(PendingActionDeepLink.ACTION_VIEW, "https://app.ferni.ai/p/../secret", "https://app.ferni.ai"))
        assertNull(PendingActionDeepLink.extractActionId("android.intent.action.SEND", "https://app.ferni.ai/p/act_42", "https://app.ferni.ai"))

        var now = 1_000L
        var flagOn = false
        var crisis = false
        val fetchGate = CompletableDeferred<Unit>()
        val stages = mutableListOf<LiveUpdateStage?>()
        val fakeClient = object : PendingActionApprovalClient, HealthPurgeClient {
            override suspend fun fetchAction(actionId: String, bearerToken: String): ApprovalLoadResult {
                fetchGate.await()
                return ApprovalLoadResult.Ready(PendingActionItem(actionId, "Send note", "Dinner at 7", "Alex", "hash_abc12345"))
            }
            override suspend fun submitDecision(actionId: String, decision: ApprovalDecision, actionHash: String, bearerToken: String): ApprovalDecisionResult =
                if (decision == ApprovalDecision.APPROVE) ApprovalDecisionResult.Approved else ApprovalDecisionResult.Declined
            override suspend fun purgeHealthSummaries(bearerToken: String): Boolean = true
        }
        val coordinator = AndroidTrustCoordinator(
            scope = this,
            baseUrl = "https://app.ferni.ai",
            currentUid = { "u1" },
            hadCrisis = { crisis },
            bearerToken = { "valid-token-0123456789abcdef" },
            superpowersEnabled = { flagOn },
            approvalClient = fakeClient,
            healthPurgeClient = fakeClient,
            clockMs = { now },
            liveUpdateSink = { stages.add(it?.stage) },
        )

        // Flag off blocks deep-link routing.
        assertFalse(coordinator.handleDeepLink(PendingActionDeepLink.ACTION_VIEW, "https://app.ferni.ai/p/act_42"))
        assertTrue(stages.isEmpty())

        // Flag on routes `/p/:id` into loadPendingAction -> DRAFTING -> CHECKING -> READY_FOR_APPROVAL -> DONE.
        flagOn = true
        assertTrue(coordinator.handleDeepLink(PendingActionDeepLink.ACTION_VIEW, "https://app.ferni.ai/p/act_42"))
        assertEquals(LiveUpdateStage.DRAFTING, stages.first())
        yield()
        assertTrue(coordinator.approvalState.isLoading)
        assertTrue(stages.contains(LiveUpdateStage.CHECKING))

        fetchGate.complete(Unit)
        yield()
        assertEquals("act_42", coordinator.approvalState.item?.actionId)
        assertEquals(LiveUpdateStage.READY_FOR_APPROVAL, stages.last())

        now += PendingActionApprovalStore.ARMING_DELAY_MS + 100L
        coordinator.decidePendingActionWithVerifier(ApprovalDecision.APPROVE) { true }
        yield()
        assertTrue(coordinator.approvalState.isTerminal)
        assertEquals(LiveUpdateStage.DONE, stages.last())

        // Crisis suppresses and clears Live Update.
        crisis = true
        coordinator.onCrisis()
        assertNull(stages.last())
        assertFalse(coordinator.handleDeepLink(PendingActionDeepLink.ACTION_VIEW, "https://app.ferni.ai/p/act_99"))
    }

    @Test
    fun memoryLockPersistsPerAccountAcrossRestartAndClearsOnSignOut() = runBlocking {
        val sharedPersistence = InMemoryMemoryLockPersistence()
        val fakeClient = object : PendingActionApprovalClient, HealthPurgeClient {
            override suspend fun fetchAction(actionId: String, bearerToken: String) = ApprovalLoadResult.NotFound
            override suspend fun submitDecision(actionId: String, decision: ApprovalDecision, actionHash: String, bearerToken: String) = ApprovalDecisionResult.NotFound
            override suspend fun purgeHealthSummaries(bearerToken: String) = true
        }
        var activeUid: String? = "user-a"

        fun createCoordinator() = AndroidTrustCoordinator(
            scope = this,
            baseUrl = "https://app.ferni.ai",
            currentUid = { activeUid },
            hadCrisis = { false },
            bearerToken = { "valid-token-0123456789abcdef" },
            superpowersEnabled = { true },
            approvalClient = fakeClient,
            healthPurgeClient = fakeClient,
            initialMemoryLockPersistence = sharedPersistence,
        )

        val first = createCoordinator()
        assertFalse(first.memoryLockEnabled)
        assertTrue(first.memoryUnlocked)

        // Enable Memory Lock for user-a and verify persisted state.
        first.toggleMemoryLockWithVerifier(true) { _, _ -> true }
        assertTrue(first.memoryLockEnabled)
        assertFalse(first.memoryUnlocked)
        assertTrue(sharedPersistence.isEnabled("user-a"))

        // Unlock temporarily, then simulate process restart by creating a brand-new coordinator.
        first.unlockMemoryWithVerifier { _, _ -> true }
        yield()
        assertTrue(first.memoryUnlocked)

        val afterRestart = createCoordinator()
        assertTrue("Memory Lock must survive process restart", afterRestart.memoryLockEnabled)
        assertFalse("Keepsakes must start locked after process restart", afterRestart.memoryUnlocked)

        // Account isolation: user-b does not inherit user-a's lock.
        activeUid = "user-b"
        afterRestart.onAccountSelected("user-b", lockIfChanged = true)
        assertFalse(afterRestart.memoryLockEnabled)
        assertTrue(afterRestart.memoryUnlocked)

        // Switching back to user-a restores locked state.
        activeUid = "user-a"
        afterRestart.onAccountSelected("user-a", lockIfChanged = true)
        assertTrue(afterRestart.memoryLockEnabled)
        assertFalse(afterRestart.memoryUnlocked)

        // Sign-out / forget clears persisted lock for user-a.
        afterRestart.onAccountReset("user-a")
        activeUid = null
        afterRestart.onAccountSelected(null, lockIfChanged = true)
        assertFalse(sharedPersistence.isEnabled("user-a"))
        assertFalse(afterRestart.memoryLockEnabled)

        // After re-signing in as user-a post sign-out, lock stays off.
        activeUid = "user-a"
        val afterSignOutRestart = createCoordinator()
        assertFalse(afterSignOutRestart.memoryLockEnabled)
        assertTrue(afterSignOutRestart.memoryUnlocked)
    }

    @Test
    fun healthConnectCopyIsTruthfullyLabeledComingSoonPreview() {
        assertTrue(TrustControlsCopy.HEALTH_CONNECT_TITLE.contains("Coming soon", ignoreCase = true))
        assertTrue(TrustControlsCopy.HEALTH_CONNECT_SUBTITLE.contains("Preview only", ignoreCase = true))
        assertTrue(TrustControlsCopy.HEALTH_CONNECT_SUBTITLE.contains("Nothing is read or sent", ignoreCase = true))
        assertFalse(TrustControlsCopy.HEALTH_CONNECT_SUBTITLE.contains("daily sleep", ignoreCase = true))
    }
}
