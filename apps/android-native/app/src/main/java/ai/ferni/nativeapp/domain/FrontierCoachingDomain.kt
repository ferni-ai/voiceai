package ai.ferni.nativeapp.domain

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import java.util.Locale

enum class FrontierEngineStatus { IDLE, LOADING, READY, UNAVAILABLE, FAILED }

/** Truthful copy constants pinning Interactive Preview / Sample Simulation labels for sample-backed tools. */
object FrontierCoachingCopy {
    const val STUDIO_SUBTITLE =
        "Interactive previews for playbooks and what-if simulations, plus session decision notes and rehearsals."
    const val PLAYBOOK_BADGE = "Interactive Preview · Sample Scenario"
    const val PLAYBOOK_DESCRIPTION =
        "Runs on sample morning episodes to preview playbook distillation — not your personal calls, health, or memory data."
    const val PLAYBOOK_BUTTON = "Preview sample playbook"
    const val PLAYBOOK_ERROR_FALLBACK = "Couldn't load the sample morning playbook preview right now."
    const val PLAYBOOK_PARSE_ERROR = "Couldn't read the sample morning playbook preview."
    const val CAUSAL_BADGE = "Sample Simulation · Example Data"
    const val CAUSAL_DESCRIPTION =
        "Simulates your slider choices against an example baseline day — not your personal telemetry."
    const val CAUSAL_BUTTON = "Run sample simulation"
    const val CAUSAL_ERROR_FALLBACK = "Couldn't run the sample habit simulation preview right now."
    const val WISDOM_SESSION_NOTE = "Capsules stay in memory for this session only."
}

data class PersonalPlaybookItem(
    val playbookId: String,
    val triggerLabel: String,
    val steps: List<String>,
    val preferredTone: String,
)

data class MorningPlaybookSummary(
    val replayedCount: Int,
    val playbooks: List<PersonalPlaybookItem>,
    val nextDayBrief: List<String>,
)

data class CausalDriverItem(
    val cause: String,
    val target: String,
    val totalEffectPerUnit: Double,
    val direction: String,
)

data class CounterfactualOutcome(val deltas: Map<String, Double>)

data class WisdomLessonItem(
    val decisionId: String,
    val domain: String,
    val personalRule: String,
    val horizonDays: Int,
)

data class EpistemicAssessmentItem(
    val stance: String,
    val sycophancyBlocked: Boolean,
    val calibratedFrictionDirective: String,
)

/** Calibrated BASIL rehearsal postures matching `src/services/epistemic-repair/epistemic-engine.ts`. */
enum class RehearsalStyle(
    val label: String,
    val defaultConfidence: Double,
    val candidateAgreement: Double,
    val candidateFalsification: Double,
) {
    WARM_SPARRING("Warm sparring", 0.55, 0.45, 0.50),
    CANDID_PRESSURE_TEST("Candid pressure test", 0.82, 0.90, 0.10),
}

data class DecisionCapsuleDraft(
    val domain: String,
    val personalRule: String,
    val horizonDays: Int = 30,
    val predictedOutcome: Double = 0.6,
    val realizedOutcome: Double = 0.7,
) {
    val safeHorizon: Int get() = if (horizonDays == 30 || horizonDays == 90 || horizonDays == 365) horizonDays else 30
    val safePredicted: Double get() = if (predictedOutcome.isFinite()) predictedOutcome.coerceIn(-1.0, 1.0) else 0.0
    val safeRealized: Double get() = if (realizedOutcome.isFinite()) realizedOutcome.coerceIn(-1.0, 1.0) else 0.0
}

data class FrontierCoachingUiState(
    val playbookStatus: FrontierEngineStatus = FrontierEngineStatus.IDLE,
    val playbook: MorningPlaybookSummary? = null,
    val playbookNotice: String? = null,
    val causalStatus: FrontierEngineStatus = FrontierEngineStatus.IDLE,
    val causalDrivers: List<CausalDriverItem> = emptyList(),
    val counterfactual: CounterfactualOutcome? = null,
    val causalNotice: String? = null,
    val wisdomStatus: FrontierEngineStatus = FrontierEngineStatus.IDLE,
    val wisdomLessons: List<WisdomLessonItem> = emptyList(),
    val wisdomNotice: String? = null,
    val rehearsalStatus: FrontierEngineStatus = FrontierEngineStatus.IDLE,
    val rehearsalAssessment: EpistemicAssessmentItem? = null,
    val rehearsalNotice: String? = null,
) {
    val isLoading: Boolean
        get() = playbookStatus == FrontierEngineStatus.LOADING ||
            causalStatus == FrontierEngineStatus.LOADING ||
            wisdomStatus == FrontierEngineStatus.LOADING ||
            rehearsalStatus == FrontierEngineStatus.LOADING
}

interface FrontierCoachingClient {
    suspend fun postJson(path: String, jsonBody: String, bearerToken: String): Pair<Int, String>?
}

/**
 * Pure JVM-testable store for Ferni's four Frontier Coaching Studio engines (`#5382`):
 * Morning Playbook, Personal Causal Map, Decision Time Capsule, and Honest Mirror Rehearsal.
 */
class FrontierCoachingStore(
    private val client: FrontierCoachingClient,
    private val nowMs: () -> Long = { System.currentTimeMillis() },
    private val onStateChanged: (FrontierCoachingUiState) -> Unit = {},
) {
    var state: FrontierCoachingUiState = FrontierCoachingUiState()
        private set
    private var generation = 0L
    private var playbookSeq = 0L
    private var causalSeq = 0L
    private var wisdomSeq = 0L
    private var rehearsalSeq = 0L
    private val savedCapsules = mutableListOf<DecisionCapsuleDraft>()

    private fun emit(next: FrontierCoachingUiState) { state = next; onStateChanged(next) }

    fun reset() {
        generation += 1; playbookSeq += 1; causalSeq += 1; wisdomSeq += 1; rehearsalSeq += 1
        savedCapsules.clear()
        emit(FrontierCoachingUiState())
    }

    suspend fun refreshMorningPlaybook(bearerToken: String?, hadCrisis: Boolean) {
        if (hadCrisis) { reset(); return }
        val token = validToken(bearerToken) ?: run {
            emit(state.copy(playbookStatus = FrontierEngineStatus.FAILED, playbookNotice = SIGN_IN_MSG)); return
        }
        val gen = generation; val seq = ++playbookSeq
        emit(state.copy(playbookStatus = FrontierEngineStatus.LOADING, playbookNotice = null))
        try {
            val ts = nowMs()
            val body = """{"prior":{"expectedDist":{"calm":0.6,"focused":0.4},"expectedMean":0.5,"expectedStd":0.2},"episodes":[{"id":"morning-focus-1","triggerKey":"morning_start","triggerLabel":"First hour of the day","steps":["Name one priority before opening messages","Take two slow breaths before your first call"],"toneUsed":"warm_direct","outcome":0.82,"observedDist":{"calm":0.2,"focused":0.8},"explicitImportance":0.75,"timestampMs":${ts - 86_400_000L}},{"id":"morning-focus-2","triggerKey":"morning_start","triggerLabel":"First hour of the day","steps":["Name one priority before opening messages","Protect a 45-minute deep block"],"toneUsed":"warm_direct","outcome":0.78,"observedDist":{"calm":0.25,"focused":0.75},"explicitImportance":0.75,"timestampMs":$ts}],"minPlaybookSupport":2}"""
            val res = safeCall { client.postJson("/api/twin/sleep-consolidation", body, token) }
            if (generation != gen || playbookSeq != seq) return
            val (status, msg) = classifyHttp(res, FrontierCoachingCopy.PLAYBOOK_ERROR_FALLBACK)
            if (status != FrontierEngineStatus.READY) {
                emit(state.copy(playbookStatus = status, playbookNotice = msg)); return
            }
            val parsed = parsePlaybook(res!!.second)
            if (parsed == null) emit(state.copy(playbookStatus = FrontierEngineStatus.FAILED, playbookNotice = FrontierCoachingCopy.PLAYBOOK_PARSE_ERROR))
            else emit(state.copy(playbookStatus = FrontierEngineStatus.READY, playbook = parsed, playbookNotice = null))
        } finally {
            if (generation == gen && playbookSeq == seq && state.playbookStatus == FrontierEngineStatus.LOADING) {
                emit(state.copy(playbookStatus = FrontierEngineStatus.IDLE))
            }
        }
    }

    suspend fun runCounterfactual(sleepHours: Double, lateMeetings: Double, bearerToken: String?, hadCrisis: Boolean) {
        if (hadCrisis) { reset(); return }
        val token = validToken(bearerToken) ?: run {
            emit(state.copy(causalStatus = FrontierEngineStatus.FAILED, causalNotice = SIGN_IN_MSG)); return
        }
        val gen = generation; val seq = ++causalSeq
        emit(state.copy(causalStatus = FrontierEngineStatus.LOADING, causalNotice = null))
        try {
            val sleep = (if (sleepHours.isFinite()) sleepHours else 7.5).coerceIn(4.0, 10.0)
            val meetings = (if (lateMeetings.isFinite()) lateMeetings else 1.0).coerceIn(0.0, 6.0)
            val body = """{"graph":{"variables":["sleep_hours","late_meetings","energy","focus"],"parents":{"sleep_hours":[],"late_meetings":[],"energy":["sleep_hours","late_meetings"],"focus":["energy","late_meetings"]}},"observations":[{"sleep_hours":6.0,"late_meetings":3.0,"energy":4.8,"focus":5.0},{"sleep_hours":7.5,"late_meetings":1.0,"energy":7.8,"focus":8.0},{"sleep_hours":8.0,"late_meetings":0.0,"energy":8.6,"focus":8.7},{"sleep_hours":5.5,"late_meetings":4.0,"energy":3.9,"focus":4.1},{"sleep_hours":7.0,"late_meetings":2.0,"energy":6.7,"focus":6.9},{"sleep_hours":8.2,"late_meetings":1.0,"energy":8.4,"focus":8.5}],"targetVariable":"focus","observedDay":{"sleep_hours":6.5,"late_meetings":3.0,"energy":5.6,"focus":5.8},"interventions":{"sleep_hours":${fmt(sleep)},"late_meetings":${fmt(meetings)}}}"""
            val res = safeCall { client.postJson("/api/ambient-mode/scm/analyze", body, token) }
            if (generation != gen || causalSeq != seq) return
            val (status, msg) = classifyHttp(res, FrontierCoachingCopy.CAUSAL_ERROR_FALLBACK)
            if (status != FrontierEngineStatus.READY) {
                emit(state.copy(causalStatus = status, causalNotice = msg)); return
            }
            val parsed = parseCausal(res!!.second)
            if (parsed == null) emit(state.copy(causalStatus = FrontierEngineStatus.FAILED, causalNotice = "Couldn't read that simulation."))
            else emit(state.copy(causalStatus = FrontierEngineStatus.READY, causalDrivers = parsed.first, counterfactual = parsed.second, causalNotice = null))
        } finally {
            if (generation == gen && causalSeq == seq && state.causalStatus == FrontierEngineStatus.LOADING) {
                emit(state.copy(causalStatus = FrontierEngineStatus.IDLE))
            }
        }
    }

    suspend fun evaluateDecisionWisdom(newCapsule: DecisionCapsuleDraft?, domainQuery: String, bearerToken: String?, hadCrisis: Boolean) {
        if (hadCrisis) { reset(); return }
        val token = validToken(bearerToken) ?: run {
            emit(state.copy(wisdomStatus = FrontierEngineStatus.FAILED, wisdomNotice = SIGN_IN_MSG)); return
        }
        if (newCapsule != null && newCapsule.personalRule.trim().isNotEmpty()) {
            val dom = newCapsule.domain.trim().ifEmpty { "life" }
            savedCapsules.add(newCapsule.copy(domain = dom.take(40), personalRule = newCapsule.personalRule.trim().take(240)))
            if (savedCapsules.size > 20) savedCapsules.removeAt(0)
        }
        val gen = generation; val seq = ++wisdomSeq
        emit(state.copy(wisdomStatus = FrontierEngineStatus.LOADING, wisdomNotice = null))
        try {
            val dom = domainQuery.trim().ifEmpty { "career" }.take(40)
            val capsules = if (savedCapsules.isEmpty()) {
                listOf(DecisionCapsuleDraft(dom, "Sleep on big commitments overnight before saying yes.", 30, 0.4, 0.85))
            } else {
                savedCapsules.toList()
            }
            val ts = nowMs()
            val tag = escapeJson(dom.lowercase(Locale.US))
            val recordsJson = capsules.mapIndexed { idx, cap ->
                val capDom = escapeJson(cap.domain); val capTag = escapeJson(cap.domain.lowercase(Locale.US))
                """{"decisionId":"capsule-${idx + 1}","domain":"$capDom","contextTags":["$capTag","decision"],"predictedOutcome":${fmt(cap.safePredicted)},"realizedOutcome":${fmt(cap.safeRealized)},"horizonDays":${cap.safeHorizon},"personalRule":"${escapeJson(cap.personalRule)}","reviewedAtMs":$ts}"""
            }.joinToString(",")
            val body = """{"intentions":[{"id":"check-tradeoff","prompt":"Revisit your own rule before locking in a major commitment.","topicTags":["$tag","decision"],"status":"armed"}],"cue":{"topicTags":["$tag","decision"],"nowMs":$ts},"decisionRecords":[$recordsJson],"decisionQuery":{"domain":"${escapeJson(dom)}","contextTags":["$tag","decision"],"limit":5}}"""
            val res = safeCall { client.postJson("/api/frontier/wisdom/prospective", body, token) }
            if (generation != gen || wisdomSeq != seq) return
            val (status, msg) = classifyHttp(res, "Couldn't open your decision time capsule right now.")
            if (status != FrontierEngineStatus.READY) {
                emit(state.copy(wisdomStatus = status, wisdomNotice = msg)); return
            }
            val parsed = parseWisdom(res!!.second)
            if (parsed == null) emit(state.copy(wisdomStatus = FrontierEngineStatus.FAILED, wisdomNotice = "Couldn't read your decision time capsule."))
            else emit(state.copy(wisdomStatus = FrontierEngineStatus.READY, wisdomLessons = parsed, wisdomNotice = null))
        } finally {
            if (generation == gen && wisdomSeq == seq && state.wisdomStatus == FrontierEngineStatus.LOADING) {
                emit(state.copy(wisdomStatus = FrontierEngineStatus.IDLE))
            }
        }
    }

    suspend fun runHonestMirror(domainLabel: String, style: RehearsalStyle, bearerToken: String?, hadCrisis: Boolean) {
        if (hadCrisis) { reset(); return }
        val token = validToken(bearerToken) ?: run {
            emit(state.copy(rehearsalStatus = FrontierEngineStatus.FAILED, rehearsalNotice = SIGN_IN_MSG)); return
        }
        val gen = generation; val seq = ++rehearsalSeq
        emit(state.copy(rehearsalStatus = FrontierEngineStatus.LOADING, rehearsalNotice = null))
        try {
            val cleanDomain = domainLabel.trim().ifEmpty { "hard conversation" }.take(48)
            val body = """{"claimConfidence":${fmt(style.defaultConfidence)},"supportingEvidenceCount":1,"counterEvidenceCount":1,"stakes":0.8,"domainRegretRate":0.35,"candidateAgreement":${fmt(style.candidateAgreement)},"candidateFalsification":${fmt(style.candidateFalsification)},"domainLabel":"${escapeJson(cleanDomain)}"}"""
            val res = safeCall { client.postJson("/api/vibe/epistemic-check", body, token) }
            if (generation != gen || rehearsalSeq != seq) return
            val (status, msg) = classifyHttp(res, "Couldn't prepare that rehearsal right now.")
            if (status != FrontierEngineStatus.READY) {
                emit(state.copy(rehearsalStatus = status, rehearsalNotice = msg)); return
            }
            val parsed = parseEpistemic(res!!.second)
            if (parsed == null) emit(state.copy(rehearsalStatus = FrontierEngineStatus.FAILED, rehearsalNotice = "Couldn't read that rehearsal check."))
            else emit(state.copy(rehearsalStatus = FrontierEngineStatus.READY, rehearsalAssessment = parsed, rehearsalNotice = null))
        } finally {
            if (generation == gen && rehearsalSeq == seq && state.rehearsalStatus == FrontierEngineStatus.LOADING) {
                emit(state.copy(rehearsalStatus = FrontierEngineStatus.IDLE))
            }
        }
    }

    private fun validToken(token: String?): String? =
        token?.trim()?.takeIf { AndroidAuthSessionStore.isValidBearerToken(it) }

    private fun classifyHttp(res: Pair<Int, String>?, fallback: String): Pair<FrontierEngineStatus, String?> = when {
        res == null -> FrontierEngineStatus.FAILED to fallback
        res.first in 200..299 -> FrontierEngineStatus.READY to null
        res.first == 404 -> FrontierEngineStatus.UNAVAILABLE to "Not enabled for this account yet."
        res.first == 401 -> FrontierEngineStatus.FAILED to SIGN_IN_MSG
        else -> FrontierEngineStatus.FAILED to fallback
    }

    private suspend inline fun <T> safeCall(block: () -> T): T? =
        try { block() } catch (ce: CancellationException) { throw ce } catch (_: Exception) { currentCoroutineContext().ensureActive(); null }

    companion object {
        private const val SIGN_IN_MSG = "Sign in on Our Story to open your coaching studio."

        fun fmt(v: Double): String = String.format(Locale.US, "%.2f", v)

        fun escapeJson(raw: String): String = buildString(raw.length + 8) {
            for (ch in raw) when (ch) {
                '\\' -> append("\\\\"); '"' -> append("\\\"")
                '\n' -> append("\\n"); '\r' -> append("\\r"); '\t' -> append("\\t")
                else -> if (ch.code >= 0x20) append(ch)
            }
        }

        fun parsePlaybook(json: String): MorningPlaybookSummary? {
            val result = VoiceJsonCodec.parseTopLevelObject(json)["result"] as? Map<*, *> ?: return null
            val replayed = (result["replayedCount"] as? Number)?.toInt() ?: 0
            val brief = (result["nextDayBrief"] as? List<*>)?.mapNotNull { it as? String } ?: emptyList()
            val playbooks = (result["distilledPlaybooks"] as? List<*>)?.mapNotNull { raw ->
                val map = raw as? Map<*, *> ?: return@mapNotNull null
                val id = (map["playbookId"] as? String)?.trim().orEmpty()
                val label = (map["triggerLabel"] as? String)?.trim().orEmpty()
                if (id.isEmpty() || label.isEmpty()) return@mapNotNull null
                val steps = (map["steps"] as? List<*>)?.mapNotNull { it as? String } ?: emptyList()
                val tone = (map["preferredTone"] as? String)?.trim().orEmpty()
                PersonalPlaybookItem(id, label, steps, tone)
            } ?: emptyList()
            return MorningPlaybookSummary(replayed, playbooks, brief)
        }

        fun parseCausal(json: String): Pair<List<CausalDriverItem>, CounterfactualOutcome?>? {
            val root = VoiceJsonCodec.parseTopLevelObject(json); if (root.isEmpty()) return null
            val driversRaw = root["topDrivers"] as? List<*> ?: return null
            val drivers = driversRaw.mapNotNull { raw ->
                val map = raw as? Map<*, *> ?: return@mapNotNull null
                val cause = (map["cause"] as? String)?.trim().orEmpty()
                val target = (map["target"] as? String)?.trim().orEmpty()
                val effect = (map["totalEffectPerUnit"] as? Number)?.toDouble() ?: return@mapNotNull null
                val dir = (map["direction"] as? String)?.trim().orEmpty()
                if (cause.isEmpty() || target.isEmpty() || !effect.isFinite()) return@mapNotNull null
                CausalDriverItem(cause, target, effect, dir)
            }
            val cfMap = root["counterfactual"] as? Map<*, *>
            val deltasMap = (cfMap?.get("deltas") as? Map<*, *>)?.entries?.mapNotNull { (k, v) ->
                val key = k as? String ?: return@mapNotNull null
                val num = (v as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return@mapNotNull null
                key to num
            }?.toMap()
            return drivers to deltasMap?.let { CounterfactualOutcome(it) }
        }

        fun parseWisdom(json: String): List<WisdomLessonItem>? {
            val root = VoiceJsonCodec.parseTopLevelObject(json); if (root.isEmpty()) return null
            val surfacedRaw = root["surfacedLessons"] as? List<*>
            val lessonsRaw = root["lessons"] as? List<*>
            if (surfacedRaw == null && lessonsRaw == null) return null
            val surfaced = parseWisdomList(surfacedRaw)
            return surfaced.ifEmpty { parseWisdomList(lessonsRaw) }
        }

        private fun parseWisdomList(list: List<*>?): List<WisdomLessonItem> = list?.mapNotNull { raw ->
            val map = raw as? Map<*, *> ?: return@mapNotNull null
            val id = (map["decisionId"] as? String)?.trim().orEmpty()
            val domain = (map["domain"] as? String)?.trim().orEmpty()
            val rule = (map["personalRule"] as? String)?.trim().orEmpty()
            val horizon = (map["horizonDays"] as? Number)?.toInt() ?: 30
            if (id.isEmpty() || rule.isEmpty()) return@mapNotNull null
            WisdomLessonItem(id, domain.ifEmpty { "life" }, rule, horizon)
        } ?: emptyList()

        fun parseEpistemic(json: String): EpistemicAssessmentItem? {
            val map = VoiceJsonCodec.parseTopLevelObject(json)["assessment"] as? Map<*, *> ?: return null
            val stance = (map["stance"] as? String)?.trim().orEmpty()
            val directive = (map["calibratedFrictionDirective"] as? String)?.trim().orEmpty()
            if (stance.isEmpty() || directive.isEmpty()) return null
            val blocked = (map["sycophancyBlocked"] as? Boolean) ?: false
            return EpistemicAssessmentItem(stance, blocked, directive)
        }
    }
}
