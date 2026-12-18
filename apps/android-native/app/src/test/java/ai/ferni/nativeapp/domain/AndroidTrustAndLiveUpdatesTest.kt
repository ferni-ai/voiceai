package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.platform.HttpPendingActionClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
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
}
