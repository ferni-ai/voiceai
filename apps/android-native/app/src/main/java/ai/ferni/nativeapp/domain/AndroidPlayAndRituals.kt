package ai.ferni.nativeapp.domain

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Base64

enum class EchoDotColor(val label: String) { SAGE("Sage"), TERRACOTTA("Terracotta"), AMBER("Amber"), MIST("Mist") }

sealed class EchoDotsOutcome {
    data class Matched(val step: Int, val total: Int) : EchoDotsOutcome()
    data class RoundCleared(val nextRound: Int, val streak: Int, val bestStreak: Int) : EchoDotsOutcome()
    data class TryAgain(val round: Int) : EchoDotsOutcome()
}

/** Pure, deterministic, no-punishment tactile memory game matching iOS `EchoDotsEngine.swift`. */
class EchoDotsEngine(seed: Long = DEFAULT_SEED, bestStreak: Int = 0) {
    var round: Int = 1; private set
    var streak: Int = 0; private set
    var bestStreak: Int = maxOf(0, bestStreak); private set
    var progress: Int = 0; private set
    private var rngState: Long = if (seed == 0L) FALLBACK_SEED else seed
    private val seq = mutableListOf<EchoDotColor>()
    val sequence: List<EchoDotColor> get() = seq.toList()

    init { repeat(INITIAL_LENGTH) { seq += nextColor() } }

    fun tap(color: EchoDotColor): EchoDotsOutcome {
        if (progress >= seq.size || seq[progress] != color) { progress = 0; streak = 0; return EchoDotsOutcome.TryAgain(round) }
        progress += 1
        if (progress < seq.size) return EchoDotsOutcome.Matched(progress, seq.size)
        round += 1; streak += 1; bestStreak = maxOf(bestStreak, streak); progress = 0
        if (seq.size < MAX_LENGTH) seq += nextColor() else { seq.clear(); repeat(MAX_LENGTH) { seq += nextColor() } }
        return EchoDotsOutcome.RoundCleared(round, streak, bestStreak)
    }

    private fun nextColor(): EchoDotColor {
        rngState += FALLBACK_SEED
        var z = rngState
        z = (z xor (z ushr 30)) * -0x40a7b892e31b1a47L
        z = (z xor (z ushr 27)) * -0x6b2fb644ecceee15L
        z = z xor (z ushr 31)
        return EchoDotColor.entries[java.lang.Long.remainderUnsigned(z, EchoDotColor.entries.size.toLong()).toInt()]
    }

    companion object {
        const val INITIAL_LENGTH = 3; const val MAX_LENGTH = 12
        const val DEFAULT_SEED = 0x5EEDCAFE12345678L; private const val FALLBACK_SEED = -0x61c8864680b583ebL
    }
}

interface EchoDotsBestPersistence { fun bestStreak(uid: String?): Int; fun recordBest(uid: String?, streak: Int); fun forget(uid: String) }

class InMemoryEchoDotsPersistence : EchoDotsBestPersistence {
    private val map = LinkedHashMap<String, Int>()
    override fun bestStreak(uid: String?): Int = if (uid.isNullOrBlank()) 0 else map[uid] ?: 0
    override fun recordBest(uid: String?, streak: Int) { if (!uid.isNullOrBlank() && streak > bestStreak(uid)) map[uid] = streak }
    override fun forget(uid: String) { if (uid.isNotBlank()) map.remove(uid) }
}

data class DailyRitualCard(val id: String, val title: String, val subtitle: String, val currentStreak: Int = 0, val completedToday: Boolean = false) {
    companion object {
        val DEFAULTS = listOf(
            DailyRitualCard("ferni-sky-check", "Sky Check", "Notice your inner weather with Ferni"),
            DailyRitualCard("nayan-morning-stillness", "Morning Stillness", "One quiet minute before the rush"),
            DailyRitualCard("maya-habit-heartbeat", "Habit Heartbeat", "Check in on one small promise"),
            DailyRitualCard("jordan-todays-chapter", "Today's Chapter", "Name what matters most today"),
        )
    }
}

data class KeepsakeCard(val sessionId: String, val dateIso: String, val title: String, val whatWeNamed: String, val whatShifted: String, val oneTinyStep: String? = null) {
    fun shareText(): String = buildString {
        append(title); if (dateIso.isNotBlank()) append(" ($dateIso)")
        append("\n\nWhat we named: ").append(whatWeNamed).append("\nWhat shifted: ").append(whatShifted)
        if (!oneTinyStep.isNullOrBlank()) append("\nOne tiny step: ").append(oneTinyStep)
    }
}

data class BecomingLetter(val monthLabel: String, val title: String, val paragraphs: List<String>, val evidenceCount: Int)
data class KeepsakesPayload(val cards: List<KeepsakeCard>, val letters: List<BecomingLetter>) { val isEmpty: Boolean get() = cards.isEmpty() && letters.isEmpty() }
data class RitualsSnapshot(val streaksById: Map<String, Pair<Int, String?>>, val totalRitualDays: Int, val longestStreak: Int)
data class CompleteRitualResult(val success: Boolean, val streak: Int?)

interface PlayRitualsApiClient {
    suspend fun fetchRituals(bearerToken: String): RitualsSnapshot?
    suspend fun completeRitual(ritualId: String, bearerToken: String): CompleteRitualResult
    suspend fun fetchKeepsakes(bearerToken: String): KeepsakesPayload?
}

/** Pure JVM JSON parser for `/api/rituals` and `/api/keepsakes`, reusing `VoiceJsonCodec`. */
object PlayRitualsJsonParser {
    private const val MAX_CARDS = 6; private const val MAX_LETTERS = 3
    private const val MAX_DATE_LEN = 32; private const val MAX_FIELD_LEN = 400; private const val MAX_PARAGRAPH_LEN = 1_200

    fun parseRituals(json: String): RitualsSnapshot? {
        val root = VoiceJsonCodec.parseTopLevelObject(json); if (root.isEmpty()) return null
        val streaks = LinkedHashMap<String, Pair<Int, String?>>()
        (root["streaks"] as? List<*>)?.forEach { entry ->
            val obj = entry as? Map<*, *> ?: return@forEach
            val id = (obj["ritualId"] as? String)?.trim().orEmpty()
            if (id.isNotEmpty()) streaks[id] = ((obj["currentStreak"] as? Number)?.toInt() ?: 0).coerceAtLeast(0) to (obj["lastCompletedAt"] as? String)?.trim()
        }
        val stats = root["stats"] as? Map<*, *>
        return RitualsSnapshot(streaks, ((stats?.get("totalRitualDays") as? Number)?.toInt() ?: 0).coerceAtLeast(0), ((stats?.get("longestOverallStreak") as? Number)?.toInt() ?: 0).coerceAtLeast(0))
    }

    /** Fails closed (`success = false`) on empty, truncated, or malformed responses. */
    fun parseCompleteRitual(json: String): CompleteRitualResult {
        val root = VoiceJsonCodec.parseTopLevelObject(json)
        return CompleteRitualResult((root["success"] as? Boolean) ?: false, (root["streak"] as? Number)?.toInt()?.coerceAtLeast(0))
    }

    fun parseKeepsakes(json: String): KeepsakesPayload? {
        val root = VoiceJsonCodec.parseTopLevelObject(json); if (root.isEmpty()) return null
        val cards = (root["cards"] as? List<*>).orEmpty().mapNotNull { entry ->
            val obj = entry as? Map<*, *> ?: return@mapNotNull null
            KeepsakeCard(
                clean(obj["sessionId"]) ?: return@mapNotNull null,
                clean(obj["dateIso"], MAX_DATE_LEN).orEmpty(),
                clean(obj["title"]) ?: return@mapNotNull null,
                clean(obj["whatWeNamed"]) ?: return@mapNotNull null,
                clean(obj["whatShifted"]) ?: return@mapNotNull null,
                clean(obj["oneTinyStep"]),
            )
        }.take(MAX_CARDS)
        val letters = (root["letters"] as? List<*>).orEmpty().mapNotNull { entry ->
            val obj = entry as? Map<*, *> ?: return@mapNotNull null
            val paras = (obj["paragraphs"] as? List<*>).orEmpty().mapNotNull { clean(it, MAX_PARAGRAPH_LEN) }
            if (paras.isEmpty()) return@mapNotNull null
            BecomingLetter(
                clean(obj["monthLabel"]) ?: return@mapNotNull null,
                clean(obj["title"]) ?: return@mapNotNull null,
                paras, ((obj["evidenceCount"] as? Number)?.toInt() ?: 0).coerceAtLeast(0),
            )
        }.take(MAX_LETTERS)
        return KeepsakesPayload(cards, letters).takeUnless { it.isEmpty }
    }

    private fun clean(value: Any?, maxLen: Int = MAX_FIELD_LEN): String? =
        (value as? String)?.trim()?.takeIf { it.isNotEmpty() && it.length <= maxLen }
}

data class PlayAndRitualsUiState(
    val rituals: List<DailyRitualCard> = DailyRitualCard.DEFAULTS,
    val keepsakes: KeepsakesPayload? = null,
    val totalRitualDays: Int = 0,
    val longestStreak: Int = 0,
    val isLoading: Boolean = false,
    val completingRitualId: String? = null,
    val notice: String? = null,
)

/** Generation- and sequence-guarded store for Daily Rituals & Keepsakes; fails closed in crisis. */
class PlayAndRitualsStore(
    private val api: PlayRitualsApiClient,
    private val todayUtcIso: () -> String = { LocalDate.now(ZoneOffset.UTC).toString() },
    private val onStateChanged: (PlayAndRitualsUiState) -> Unit = {},
) {
    var state: PlayAndRitualsUiState = PlayAndRitualsUiState(); private set
    private var generation = 0L; private var refreshSeq = 0L

    private fun emit(next: PlayAndRitualsUiState) { state = next; onStateChanged(next) }

    suspend fun refresh(bearerToken: String?, hadCrisis: Boolean) {
        val token = bearerToken?.trim().orEmpty()
        if (hadCrisis || !AndroidAuthSessionStore.isValidBearerToken(token)) { reset(); return }
        val gen = generation; val seq = ++refreshSeq
        emit(state.copy(isLoading = true, notice = null))
        try {
            val (ritualsSnap, keepsakesPayload) = coroutineScope {
                val r = async { safeCall { api.fetchRituals(token) } }
                val k = async { safeCall { api.fetchKeepsakes(token) } }
                r.await() to k.await()
            }
            if (generation != gen || refreshSeq != seq) return
            val today = todayUtcIso()
            val mapped = ritualsSnap?.let { snap ->
                DailyRitualCard.DEFAULTS.map { card ->
                    val item = snap.streaksById[card.id] ?: return@map card
                    card.copy(currentStreak = item.first, completedToday = item.second?.let { it.length >= 10 && it.substring(0, 10) == today } ?: false)
                }
            } ?: state.rituals
            emit(state.copy(rituals = mapped, keepsakes = keepsakesPayload, totalRitualDays = ritualsSnap?.totalRitualDays ?: state.totalRitualDays, longestStreak = ritualsSnap?.longestStreak ?: state.longestStreak, isLoading = false, notice = null))
        } finally {
            if (generation == gen && refreshSeq == seq && state.isLoading) emit(state.copy(isLoading = false))
        }
    }

    suspend fun completeRitual(ritualId: String, bearerToken: String?, hadCrisis: Boolean): Boolean {
        val cleanId = ritualId.trim()
        if (hadCrisis || !isValidRitualId(cleanId) || state.completingRitualId != null) return false
        val token = bearerToken?.trim().orEmpty()
        if (!AndroidAuthSessionStore.isValidBearerToken(token)) { emit(state.copy(notice = "Sign in on Our Story to save daily check-ins.")); return false }
        val gen = generation; refreshSeq += 1
        emit(state.copy(completingRitualId = cleanId, notice = null))
        try {
            val result = safeCall { api.completeRitual(cleanId, token) }
            if (generation != gen) return false
            if (result == null || !result.success) { emit(state.copy(completingRitualId = null, notice = "Couldn't save that check-in just now.")); return false }
            val updated = state.rituals.map { c ->
                if (c.id != cleanId) c else c.copy(completedToday = true, currentStreak = result.streak?.let { maxOf(c.currentStreak, it) } ?: (c.currentStreak + 1))
            }
            emit(state.copy(rituals = updated, completingRitualId = null, notice = null))
            return true
        } finally {
            if (generation == gen && state.completingRitualId == cleanId) emit(state.copy(completingRitualId = null))
        }
    }

    fun reset() { generation += 1; refreshSeq += 1; emit(PlayAndRitualsUiState()) }

    private suspend inline fun <T> safeCall(block: () -> T): T? = try { block() } catch (ce: CancellationException) { throw ce } catch (_: Exception) { currentCoroutineContext().ensureActive(); null }

    companion object {
        private val RITUAL_ID_REGEX = Regex("^[A-Za-z0-9_-]{1,64}$")
        fun isValidRitualId(id: String): Boolean = RITUAL_ID_REGEX.matches(id.trim())
    }
}

data class AndroidAuthSession(val uid: String, val displayLabel: String)

/** Native Android auth session bridge feeding `CompanionViewModel.bearerTokenProvider`. */
class AndroidAuthSessionStore(private val onResetPersonalData: (previousUid: String?) -> Unit = {}) {
    var session: AndroidAuthSession? = null; private set
    private var tokenSupplier: (suspend () -> String?)? = null
    val isSignedIn: Boolean get() = session != null && tokenSupplier != null

    fun attachSession(uid: String, displayLabel: String, provider: suspend () -> String?): Boolean {
        val cleanUid = uid.trim(); val cleanLabel = displayLabel.trim()
        if (cleanUid.isEmpty() || cleanLabel.isEmpty()) return false
        val prev = session?.uid; if (prev != null && prev != cleanUid) onResetPersonalData(prev)
        session = AndroidAuthSession(cleanUid, cleanLabel); tokenSupplier = provider; return true
    }

    fun signInWithToken(token: String, label: String = "Ferni account"): Boolean {
        val clean = token.trim(); if (!isValidBearerToken(clean)) return false
        val uid = extractJwtSubject(clean) ?: ("opaque-" + sha256PrefixHex(clean))
        return attachSession(uid, label) { clean }
    }

    suspend fun bearerToken(): String? = tokenSupplier?.invoke()?.trim()?.takeIf { isValidBearerToken(it) }

    fun signOut() { val prev = session?.uid; session = null; tokenSupplier = null; onResetPersonalData(prev) }

    companion object {
        private const val MIN_TOKEN_LEN = 16
        private val SAFE_UID_REGEX = Regex("^[A-Za-z0-9._:@-]{1,128}$")
        fun isValidBearerToken(token: String): Boolean = token.length >= MIN_TOKEN_LEN && token.none { it.isISOControl() || it.isWhitespace() }

        fun extractJwtSubject(token: String): String? {
            val parts = token.split('.'); if (parts.size != 3 || parts[1].isEmpty()) return null
            val payload = runCatching { String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8) }.getOrNull() ?: return null
            val fields = VoiceJsonCodec.parseTopLevelObject(payload)
            return ((fields["sub"] as? String) ?: (fields["user_id"] as? String))?.trim()?.takeIf { SAFE_UID_REGEX.matches(it) }
        }

        private fun sha256PrefixHex(input: String): String =
            MessageDigest.getInstance("SHA-256").digest(input.toByteArray(StandardCharsets.UTF_8)).take(16).joinToString("") { "%02x".format(it) }
    }
}
