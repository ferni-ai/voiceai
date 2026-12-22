package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.platform.HttpPlayRitualsClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.util.Base64

class AndroidPlayAndRitualsTest {

    @Test
    fun echoDotsEngineGrowsToCapAndNeverPunishesOnMiss() {
        val engine = EchoDotsEngine(seed = 42L, bestStreak = 1)
        val firstSeq = engine.sequence
        assertEquals(3, firstSeq.size)
        assertEquals(EchoDotsOutcome.Matched(1, 3), engine.tap(firstSeq[0]))
        val wrong = EchoDotColor.entries.first { it != firstSeq[1] }
        assertEquals(EchoDotsOutcome.TryAgain(1), engine.tap(wrong))
        assertEquals(0, engine.progress); assertEquals(0, engine.streak); assertEquals(1, engine.round)

        repeat(10) {
            val seq = engine.sequence
            seq.dropLast(1).forEachIndexed { idx, color -> assertEquals(EchoDotsOutcome.Matched(idx + 1, seq.size), engine.tap(color)) }
            assertTrue(engine.tap(seq.last()) is EchoDotsOutcome.RoundCleared)
        }
        assertEquals(EchoDotsEngine.MAX_LENGTH, engine.sequence.size)
        assertEquals(10, engine.bestStreak)

        val persistence = InMemoryEchoDotsPersistence()
        persistence.recordBest("u1", 4); persistence.recordBest("u1", 2)
        assertEquals(4, persistence.bestStreak("u1"))
        persistence.forget("u1")
        assertEquals(0, persistence.bestStreak("u1"))
    }

    @Test
    fun jsonParserEnforcesCapsAndFailsClosedOnMalformedComplete() {
        assertFalse(PlayRitualsJsonParser.parseCompleteRitual("").success)
        assertFalse(PlayRitualsJsonParser.parseCompleteRitual("<html>error</html>").success)
        assertFalse(PlayRitualsJsonParser.parseCompleteRitual("""{"success":false}""").success)
        assertEquals(CompleteRitualResult(true, 5), PlayRitualsJsonParser.parseCompleteRitual("""{"success":true,"streak":5}"""))

        val manyCards = (1..9).joinToString(",") {
            """{"sessionId":"s$it","dateIso":"2026-12-18","title":"Card $it","whatWeNamed":"N","whatShifted":"S","oneTinyStep":"Step"}"""
        }
        val parsed = PlayRitualsJsonParser.parseKeepsakes("""{"cards":[$manyCards],"letters":[]}""")
        assertNotNull(parsed)
        assertEquals(6, parsed!!.cards.size)
        val share = parsed.cards.first().shareText()
        assertTrue(share.contains("Card 1") && share.contains("Step"))
        assertFalse(Regex("\\bAI\\b", RegexOption.IGNORE_CASE).containsMatchIn(share))
    }

    @Test
    fun storeDropsStaleResetResponseClearsLoadingOnCancelAndFailsClosedInCrisis() = runBlocking {
        val gate = CompletableDeferred<Unit>()
        val fakeApi = object : PlayRitualsApiClient {
            override suspend fun fetchRituals(bearerToken: String): RitualsSnapshot {
                gate.await()
                return RitualsSnapshot(mapOf("ferni-sky-check" to (3 to "2026-12-18T09:00:00Z")), 3, 3)
            }
            override suspend fun completeRitual(ritualId: String, bearerToken: String) = CompleteRitualResult(true, 4)
            override suspend fun fetchKeepsakes(bearerToken: String) = KeepsakesPayload(
                listOf(KeepsakeCard("s1", "2026-12-18", "Warm check-in", "Rest", "Slowed down")), emptyList(),
            )
        }
        val store = PlayAndRitualsStore(api = fakeApi, todayUtcIso = { "2026-12-18" })
        val token = "valid-token-0123456789abcdef"

        val inFlight = async(start = CoroutineStart.UNDISPATCHED) { store.refresh(token, hadCrisis = false) }
        assertTrue(store.state.isLoading)
        store.reset()
        gate.complete(Unit)
        inFlight.await()
        assertNull("Stale response after reset must be dropped", store.state.keepsakes)
        assertFalse(store.state.isLoading)

        // Normal load + check-in, then crisis wipes loaded state.
        store.refresh(token, hadCrisis = false)
        assertTrue(store.state.rituals.first { it.id == "ferni-sky-check" }.completedToday)
        assertEquals(1, store.state.keepsakes?.cards?.size)
        assertTrue(store.completeRitual("nayan-morning-stillness", token, hadCrisis = false))
        assertEquals(4, store.state.rituals.first { it.id == "nayan-morning-stillness" }.currentStreak)

        store.refresh(token, hadCrisis = true)
        assertNull("Crisis refresh must clear personal keepsakes", store.state.keepsakes)
        assertFalse(store.completeRitual("ferni-sky-check", token, hadCrisis = true))
        assertFalse(store.completeRitual("../etc", token, hadCrisis = false))

        // Cancellation clears isLoading cleanly.
        val blockGate = CompletableDeferred<Unit>()
        val slowStore = PlayAndRitualsStore(object : PlayRitualsApiClient {
            override suspend fun fetchRituals(bearerToken: String): RitualsSnapshot { blockGate.await(); return RitualsSnapshot(emptyMap(), 0, 0) }
            override suspend fun completeRitual(ritualId: String, bearerToken: String) = CompleteRitualResult(false, null)
            override suspend fun fetchKeepsakes(bearerToken: String): KeepsakesPayload? = null
        })
        val cancelJob = async(start = CoroutineStart.UNDISPATCHED) { slowStore.refresh(token, hadCrisis = false) }
        assertTrue(slowStore.state.isLoading)
        cancelJob.cancelAndJoin()
        assertFalse(slowStore.state.isLoading)
    }

    @Test
    fun authSessionExtractsJwtSubRejectsCrlfAndWipesOnSwitchAndSignOut() = runBlocking {
        val wiped = mutableListOf<String?>()
        val auth = AndroidAuthSessionStore(onResetPersonalData = { wiped += it })

        assertFalse(auth.signInWithToken("short"))
        assertFalse(auth.signInWithToken("valid-token-012345\r\nX-Inject: 1"))
        assertFalse(auth.signInWithToken("valid-token with spaces 123456"))

        fun jwt(sub: String): String {
            val enc = Base64.getUrlEncoder().withoutPadding()
            val h = enc.encodeToString("""{"alg":"none"}""".toByteArray(StandardCharsets.UTF_8))
            val p = enc.encodeToString("""{"sub":"$sub"}""".toByteArray(StandardCharsets.UTF_8))
            return "$h.$p.sig0123456789"
        }

        assertTrue(auth.signInWithToken(jwt("user-alice")))
        assertEquals("user-alice", auth.session?.uid)
        assertTrue(auth.signInWithToken(jwt("user-bob")))
        assertEquals("user-bob", auth.session?.uid)
        assertEquals(listOf("user-alice"), wiped)

        auth.signOut()
        assertNull(auth.bearerToken())
        assertEquals(listOf("user-alice", "user-bob"), wiped)

        // HTTP client rejects non-HTTPS and path traversal at boundary.
        val insecureClient = HttpPlayRitualsClient("http://app.ferni.ai")
        assertNull(insecureClient.fetchRituals(jwt("user-alice")))
        assertFalse(HttpPlayRitualsClient("https://app.ferni.ai").completeRitual("../etc", jwt("user-alice")).success)

        val aiWord = Regex("\\bAI\\b", RegexOption.IGNORE_CASE)
        DailyRitualCard.DEFAULTS.forEach { assertFalse(aiWord.containsMatchIn("${it.title} ${it.subtitle}")) }
    }
}
