package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.BuildConfig
import ai.ferni.nativeapp.platform.HttpFrontierCoachingClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private class FakeFrontierClient(
    private val responder: suspend (path: String, body: String) -> Pair<Int, String>?,
) : FrontierCoachingClient {
    val paths = mutableListOf<String>()
    val bodies = mutableListOf<String>()
    override suspend fun postJson(path: String, jsonBody: String, bearerToken: String): Pair<Int, String>? {
        paths.add(path); bodies.add(jsonBody)
        return responder(path, jsonBody)
    }
}

class FrontierCoachingDomainTest {
    private val token = "test-session-token-fixture"

    @Test
    fun `morning playbook parses real sleep consolidation response`() = runBlocking {
        val json = """{"success":true,"result":{"replayedCount":2,"distilledPlaybooks":[{"playbookId":"pb-1","triggerLabel":"First hour of the day","steps":["Name one priority"],"preferredTone":"warm_direct"}],"nextDayBrief":["Protect the first 45 minutes."]}}"""
        val client = FakeFrontierClient { _, _ -> 200 to json }
        val store = FrontierCoachingStore(client, nowMs = { 1_700_000_000_000L })
        store.refreshMorningPlaybook(token, hadCrisis = false)
        assertEquals("/api/twin/sleep-consolidation", client.paths.single())
        assertEquals(FrontierEngineStatus.READY, store.state.playbookStatus)
        assertEquals("First hour of the day", store.state.playbook?.playbooks?.first()?.triggerLabel)
        assertEquals(listOf("Protect the first 45 minutes."), store.state.playbook?.nextDayBrief)
    }

    @Test
    fun `causal counterfactual parses drivers and deltas`() = runBlocking {
        val json = """{"success":true,"topDrivers":[{"cause":"sleep_hours","target":"focus","totalEffectPerUnit":0.92,"direction":"positive"}],"counterfactual":{"deltas":{"focus":1.8,"energy":1.5}}}"""
        val client = FakeFrontierClient { _, _ -> 200 to json }
        val store = FrontierCoachingStore(client)
        store.runCounterfactual(8.0, 1.0, token, hadCrisis = false)
        assertEquals("/api/ambient-mode/scm/analyze", client.paths.single())
        assertEquals(FrontierEngineStatus.READY, store.state.causalStatus)
        assertEquals("sleep_hours", store.state.causalDrivers.single().cause)
        assertEquals(1.8, store.state.counterfactual?.deltas?.get("focus") ?: 0.0, 0.001)
    }

    @Test
    fun `decision wisdom escapes quotes in personal rules and surfaces lessons`() = runBlocking {
        val json = """{"success":true,"lessons":[],"surfacedLessons":[{"decisionId":"capsule-1","domain":"career","personalRule":"Sleep on \"big\" offers.","horizonDays":90}]}"""
        val client = FakeFrontierClient { _, _ -> 200 to json }
        val store = FrontierCoachingStore(client, nowMs = { 1_700_000_000_000L })
        store.evaluateDecisionWisdom(DecisionCapsuleDraft("career", "Sleep on \"big\"\noffers.", 90), "career", token, hadCrisis = false)
        assertEquals("/api/frontier/wisdom/prospective", client.paths.single())
        assertTrue(client.bodies.single().contains("\\\"big\\\"\\noffers."))
        assertEquals(FrontierEngineStatus.READY, store.state.wisdomStatus)
        assertEquals(90, store.state.wisdomLessons.single().horizonDays)
    }

    @Test
    fun `honest mirror sends calibrated BASIL probe for candid pushback`() = runBlocking {
        val json = """{"success":true,"assessment":{"stance":"rationalization","sycophancyBlocked":true,"calibratedFrictionDirective":"Stay warm and honest. Gently name the tension."}}"""
        val client = FakeFrontierClient { _, _ -> 200 to json }
        val store = FrontierCoachingStore(client)
        store.runHonestMirror("scope ask", RehearsalStyle.CANDID_PRESSURE_TEST, token, hadCrisis = false)
        assertEquals("/api/vibe/epistemic-check", client.paths.single())
        assertTrue(client.bodies.single().contains("\"candidateAgreement\":0.90"))
        assertTrue(client.bodies.single().contains("\"candidateFalsification\":0.10"))
        assertEquals(FrontierEngineStatus.READY, store.state.rehearsalStatus)
        assertTrue(store.state.rehearsalAssessment?.sycophancyBlocked == true)
    }

    @Test
    fun `404 server flag off maps cleanly to UNAVAILABLE across all four engines`() = runBlocking {
        val store = FrontierCoachingStore(FakeFrontierClient { _, _ -> 404 to "{}" })
        store.refreshMorningPlaybook(token, false)
        store.runCounterfactual(8.0, 1.0, token, false)
        store.evaluateDecisionWisdom(null, "career", token, false)
        store.runHonestMirror("talk", RehearsalStyle.WARM_SPARRING, token, false)
        assertEquals(FrontierEngineStatus.UNAVAILABLE, store.state.playbookStatus)
        assertEquals(FrontierEngineStatus.UNAVAILABLE, store.state.causalStatus)
        assertEquals(FrontierEngineStatus.UNAVAILABLE, store.state.wisdomStatus)
        assertEquals(FrontierEngineStatus.UNAVAILABLE, store.state.rehearsalStatus)
    }

    @Test
    fun `malformed or empty 200 responses fail closed to FAILED`() = runBlocking {
        val store = FrontierCoachingStore(FakeFrontierClient { _, _ -> 200 to "" })
        store.refreshMorningPlaybook(token, false)
        store.runCounterfactual(8.0, 1.0, token, false)
        store.evaluateDecisionWisdom(null, "career", token, false)
        store.runHonestMirror("talk", RehearsalStyle.WARM_SPARRING, token, false)
        assertEquals(FrontierEngineStatus.FAILED, store.state.playbookStatus)
        assertEquals(FrontierEngineStatus.FAILED, store.state.causalStatus)
        assertEquals(FrontierEngineStatus.FAILED, store.state.wisdomStatus)
        assertEquals(FrontierEngineStatus.FAILED, store.state.rehearsalStatus)
    }

    @Test
    fun `missing token does not mutate saved capsules and 401 surfaces sign in notice`() = runBlocking {
        val client = FakeFrontierClient { _, _ -> 401 to "" }
        val store = FrontierCoachingStore(client)
        store.evaluateDecisionWisdom(DecisionCapsuleDraft("career", "Never saved unauth", 30), "career", null, false)
        assertEquals(0, client.paths.size)
        assertEquals(FrontierEngineStatus.FAILED, store.state.wisdomStatus)
        store.evaluateDecisionWisdom(null, "career", token, false)
        assertFalse(client.bodies.single().contains("Never saved unauth"))
        assertEquals(FrontierEngineStatus.FAILED, store.state.wisdomStatus)
        assertNotNull(store.state.wisdomNotice)
    }

    @Test
    fun `crisis fail closed wipes populated state and blocks network`() = runBlocking {
        val json = """{"success":true,"assessment":{"stance":"provisional_exploration","sycophancyBlocked":false,"calibratedFrictionDirective":"Test both sides cleanly."}}"""
        val client = FakeFrontierClient { _, _ -> 200 to json }
        val store = FrontierCoachingStore(client)
        store.runHonestMirror("talk", RehearsalStyle.WARM_SPARRING, token, hadCrisis = false)
        assertNotNull(store.state.rehearsalAssessment)
        val countBefore = client.paths.size

        store.runHonestMirror("talk", RehearsalStyle.WARM_SPARRING, token, hadCrisis = true)
        store.refreshMorningPlaybook(token, hadCrisis = true)
        assertEquals(countBefore, client.paths.size)
        assertNull(store.state.rehearsalAssessment)
        assertEquals(FrontierEngineStatus.IDLE, store.state.rehearsalStatus)
    }

    @Test
    fun `mid flight cancelAndJoin clears isLoading without reset`() = runBlocking {
        val entered = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        val store = FrontierCoachingStore(FakeFrontierClient { _, _ ->
            entered.complete(Unit); release.await(); 200 to "{}"
        })
        val job = async { store.refreshMorningPlaybook(token, hadCrisis = false) }
        entered.await()
        assertTrue(store.state.isLoading)
        job.cancelAndJoin()
        assertFalse(store.state.isLoading)
        assertEquals(FrontierEngineStatus.IDLE, store.state.playbookStatus)
    }

    @Test
    fun `mid flight reset drops stale response deterministically`() = runBlocking {
        val entered = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        val json = """{"success":true,"assessment":{"stance":"evidence_grounded","sycophancyBlocked":false,"calibratedFrictionDirective":"Affirm clarity."}}"""
        val store = FrontierCoachingStore(FakeFrontierClient { _, _ ->
            entered.complete(Unit); release.await(); 200 to json
        })
        val job = async { store.runHonestMirror("talk", RehearsalStyle.WARM_SPARRING, token, hadCrisis = false) }
        entered.await()
        store.reset()
        release.complete(Unit)
        job.await()
        assertNull(store.state.rehearsalAssessment)
        assertEquals(FrontierEngineStatus.IDLE, store.state.rehearsalStatus)
        assertFalse(store.state.isLoading)
    }

    @Test
    fun `http client rejects cleartext http, protocol-relative paths, and malformed tokens`() = runBlocking {
        assertNull(HttpFrontierCoachingClient("http://ferni.example").postJson("/api/vibe/epistemic-check", "{}", token))
        assertNull(HttpFrontierCoachingClient("https://ferni.example").postJson("//evil.example/x", "{}", token))
        assertNull(HttpFrontierCoachingClient("https://ferni.example").postJson("/api/vibe/epistemic-check", "{}", "bad\r\ntok"))
    }

    @Test
    fun `studio flag defaults off and sample preview labels do not claim personal telemetry`() = runBlocking {
        assertFalse(BuildConfig.FRONTIER_COACHING_STUDIO_ENABLED)

        assertTrue(FrontierCoachingCopy.PLAYBOOK_BADGE.contains("Interactive Preview", ignoreCase = true))
        assertTrue(FrontierCoachingCopy.PLAYBOOK_BADGE.contains("Sample", ignoreCase = true))
        assertTrue(FrontierCoachingCopy.PLAYBOOK_DESCRIPTION.contains("sample", ignoreCase = true))
        assertTrue(FrontierCoachingCopy.PLAYBOOK_DESCRIPTION.contains("not your personal", ignoreCase = true))
        assertTrue(FrontierCoachingCopy.PLAYBOOK_BUTTON.contains("sample", ignoreCase = true))

        assertTrue(FrontierCoachingCopy.CAUSAL_BADGE.contains("Sample Simulation", ignoreCase = true))
        assertTrue(FrontierCoachingCopy.CAUSAL_DESCRIPTION.contains("example", ignoreCase = true))
        assertTrue(FrontierCoachingCopy.CAUSAL_DESCRIPTION.contains("not your personal", ignoreCase = true))
        assertTrue(FrontierCoachingCopy.CAUSAL_BUTTON.contains("sample", ignoreCase = true))

        val store = FrontierCoachingStore(FakeFrontierClient { _, _ -> 500 to "{}" })
        store.refreshMorningPlaybook(token, hadCrisis = false)
        store.runCounterfactual(8.0, 1.0, token, hadCrisis = false)
        val pbNotice = store.state.playbookNotice!!
        val causalNotice = store.state.causalNotice!!
        assertTrue(pbNotice.contains("sample", ignoreCase = true))
        assertTrue(pbNotice.contains("preview", ignoreCase = true))
        assertFalse(pbNotice.contains("your morning playbook", ignoreCase = true))
        assertTrue(causalNotice.contains("sample", ignoreCase = true))
        assertTrue(causalNotice.contains("preview", ignoreCase = true))
        assertFalse(causalNotice.contains("your personal causal simulation", ignoreCase = true))
    }
}
