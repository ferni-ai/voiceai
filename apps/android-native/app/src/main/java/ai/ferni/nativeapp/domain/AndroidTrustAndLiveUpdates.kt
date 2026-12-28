package ai.ferni.nativeapp.domain

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import java.net.URI
import java.time.LocalDate
import java.time.ZoneOffset

/** Pending owner-approved action matching `GET /api/pending-actions/:id` (`pending-action-routes.ts`). */
data class PendingActionItem(
    val actionId: String,
    val title: String,
    val summary: String,
    val recipient: String?,
    val actionHash: String,
    val moneyMoving: Boolean = false,
    val expiresAtMs: Long? = null,
)

enum class ApprovalDecision(val wireValue: String) { APPROVE("approve"), DECLINE("decline") }

sealed class ApprovalLoadResult {
    data class Ready(val item: PendingActionItem) : ApprovalLoadResult()
    data object NotFound : ApprovalLoadResult()
    data object NeedsSignIn : ApprovalLoadResult()
    data object Failed : ApprovalLoadResult()
}

sealed class ApprovalDecisionResult {
    data object Approved : ApprovalDecisionResult()
    data object Declined : ApprovalDecisionResult()
    data object NeedsFreshSignIn : ApprovalDecisionResult()
    data object PasskeyRequired : ApprovalDecisionResult()
    data object AlreadyDecided : ApprovalDecisionResult()
    data object ActionChanged : ApprovalDecisionResult()
    data object Expired : ApprovalDecisionResult()
    data object NotFound : ApprovalDecisionResult()
    data object Cancelled : ApprovalDecisionResult()
    data object NotArmedYet : ApprovalDecisionResult()
    data object Failed : ApprovalDecisionResult()
}

interface PendingActionApprovalClient {
    suspend fun fetchAction(actionId: String, bearerToken: String): ApprovalLoadResult
    suspend fun submitDecision(actionId: String, decision: ApprovalDecision, actionHash: String, bearerToken: String): ApprovalDecisionResult
}

data class PendingActionUiState(
    val item: PendingActionItem? = null,
    val armedAtMs: Long = 0L,
    val isLoading: Boolean = false,
    val isSubmitting: Boolean = false,
    val statusMessage: String? = null,
    val isTerminal: Boolean = false,
)

/**
 * Pure JVM-testable store for `/p/:id` native approvals matching `pending-action-routes.ts`:
 * - Monotonic 1.5 s arming delay before Approve unlocks (restarted on foreground resume).
 * - Biometric/device-credential verification before Approve with pre-check re-entrancy guard.
 * - Generation-guarded so reset/sign-out/crisis drops in-flight responses.
 */
class PendingActionApprovalStore(
    private val client: PendingActionApprovalClient,
    private val ownerCheck: suspend () -> Boolean,
    private val clockMs: () -> Long = { System.nanoTime() / 1_000_000L },
    private val onStateChanged: (PendingActionUiState) -> Unit = {},
) {
    var state: PendingActionUiState = PendingActionUiState(); private set
    private var generation = 0L

    private fun emit(next: PendingActionUiState) { state = next; onStateChanged(next) }

    fun isApproveArmed(nowMs: Long = clockMs()): Boolean =
        state.item != null && !state.isTerminal && !state.isSubmitting && (nowMs - state.armedAtMs) >= ARMING_DELAY_MS

    fun restartArmingTimer() {
        if (state.item != null && !state.isTerminal) emit(state.copy(armedAtMs = clockMs()))
    }

    suspend fun load(actionId: String, bearerToken: String?, hadCrisis: Boolean) {
        val cleanId = actionId.trim(); val token = bearerToken?.trim().orEmpty()
        if (hadCrisis || !isValidActionId(cleanId) || !AndroidAuthSessionStore.isValidBearerToken(token)) {
            emit(PendingActionUiState(statusMessage = if (hadCrisis) "Approvals pause during a difficult moment." else "Sign in to review this action.", isTerminal = true))
            return
        }
        val gen = ++generation
        emit(PendingActionUiState(isLoading = true))
        val res = safeCall { client.fetchAction(cleanId, token) }
        if (generation != gen) return
        when (res) {
            is ApprovalLoadResult.Ready -> emit(PendingActionUiState(item = res.item, armedAtMs = clockMs()))
            ApprovalLoadResult.NeedsSignIn -> emit(PendingActionUiState(statusMessage = "Please sign in again to view this request.", isTerminal = true))
            ApprovalLoadResult.NotFound -> emit(PendingActionUiState(statusMessage = "Couldn't find that request.", isTerminal = true))
            ApprovalLoadResult.Failed, null -> emit(PendingActionUiState(statusMessage = "Couldn't load that request right now.", isTerminal = true))
        }
    }

    suspend fun decide(
        decision: ApprovalDecision,
        bearerToken: String?,
        hadCrisis: Boolean,
        ownerCheckOverride: (suspend () -> Boolean)? = null,
    ): ApprovalDecisionResult {
        val item = state.item ?: return ApprovalDecisionResult.NotFound
        if (hadCrisis || state.isTerminal || state.isSubmitting) return ApprovalDecisionResult.Cancelled
        val token = bearerToken?.trim().orEmpty()
        if (!AndroidAuthSessionStore.isValidBearerToken(token)) return ApprovalDecisionResult.NeedsFreshSignIn
        if (decision == ApprovalDecision.APPROVE && !isApproveArmed()) return ApprovalDecisionResult.NotArmedYet
        val gen = generation
        emit(state.copy(isSubmitting = true, statusMessage = null))
        try {
            if (decision == ApprovalDecision.APPROVE) {
                val verified = safeCall { (ownerCheckOverride ?: ownerCheck).invoke() } ?: false
                if (generation != gen) return ApprovalDecisionResult.Cancelled
                if (!verified) {
                    emit(state.copy(isSubmitting = false, statusMessage = "Verification didn't complete. Nothing was sent."))
                    return ApprovalDecisionResult.Cancelled
                }
            }
            val result = safeCall { client.submitDecision(item.actionId, decision, item.actionHash, token) } ?: ApprovalDecisionResult.Failed
            if (generation != gen) return ApprovalDecisionResult.Cancelled
            val (msg, terminal) = when (result) {
                ApprovalDecisionResult.Approved -> "Approved." to true
                ApprovalDecisionResult.Declined -> "Declined." to true
                ApprovalDecisionResult.NeedsFreshSignIn -> "Sign in again within 5 minutes to approve this action." to false
                ApprovalDecisionResult.PasskeyRequired -> "This action requires passkey verification on the web." to true
                ApprovalDecisionResult.AlreadyDecided -> "You already answered that." to true
                ApprovalDecisionResult.ActionChanged -> "That action changed. Reload before approving." to true
                ApprovalDecisionResult.Expired -> "That request expired. Ask Ferni again." to true
                ApprovalDecisionResult.NotFound -> "Couldn't find that request." to true
                else -> "Couldn't submit your decision just now." to false
            }
            emit(state.copy(isSubmitting = false, statusMessage = msg, isTerminal = terminal))
            return result
        } finally {
            if (generation == gen && state.isSubmitting) emit(state.copy(isSubmitting = false))
        }
    }

    fun reset() { generation += 1; emit(PendingActionUiState()) }

    private suspend inline fun <T> safeCall(block: () -> T): T? = try { block() } catch (ce: CancellationException) { throw ce } catch (_: Exception) { currentCoroutineContext().ensureActive(); null }

    companion object {
        const val ARMING_DELAY_MS: Long = 1_500L
        private val ACTION_ID_REGEX = Regex("^[A-Za-z0-9_-]{1,128}$")
        private val ACTION_HASH_REGEX = Regex("^[A-Za-z0-9+/=_-]{8,128}$")
        fun isValidActionId(id: String): Boolean = ACTION_ID_REGEX.matches(id.trim())
        fun isValidActionHash(hash: String): Boolean = ACTION_HASH_REGEX.matches(hash.trim())

        /** Parses `{ "action": { id, kind, payload, actionHash, moneyMoving, expiresAt, status } }` from `pending-action-routes.ts`. */
        fun parsePendingAction(json: String): PendingActionItem? {
            val root = VoiceJsonCodec.parseTopLevelObject(json); if (root.isEmpty()) return null
            val action = (root["action"] as? Map<*, *>) ?: root
            val payload = (action["payload"] as? Map<*, *>) ?: emptyMap<String, Any?>()
            val status = (action["status"] as? String)?.trim()?.lowercase()
            if (status != null && status != "pending") return null
            val id = ((action["id"] as? String) ?: (action["actionId"] as? String) ?: (root["actionId"] as? String))?.trim().orEmpty()
            val hash = ((action["actionHash"] as? String) ?: (root["actionHash"] as? String))?.trim().orEmpty()
            val kind = ((action["kind"] as? String) ?: (payload["tool"] as? String) ?: (action["title"] as? String))?.trim().orEmpty()
            val summary = ((payload["text"] as? String) ?: (payload["summary"] as? String) ?: (action["summary"] as? String) ?: kind).trim()
            if (!isValidActionId(id) || !isValidActionHash(hash) || kind.isEmpty()) return null
            val recipient = ((payload["recipient"] as? String) ?: (action["recipient"] as? String))?.trim()?.takeIf { it.isNotEmpty() }
            val expiresAtMs = (action["expiresAt"] as? Number)?.toLong()
            val moneyMoving = (action["moneyMoving"] as? Boolean) ?: false
            val title = kind.replace('_', ' ').replaceFirstChar { it.uppercase() }.take(120)
            return PendingActionItem(id, title, summary.take(400), recipient?.take(120), hash, moneyMoving, expiresAtMs)
        }
    }
}

/** Promoted Android 16 `Notification.ProgressStyle` Live Update spec (non-PII, flag- and crisis-gated). */
enum class LiveUpdateStage(val stepIndex: Int, val label: String, val shortChip: String) {
    DRAFTING(1, "Ferni is preparing your follow-through", "Preparing"),
    CHECKING(2, "Checking details before asking you", "Checking"),
    READY_FOR_APPROVAL(3, "Ready for your approval", "Review"),
    DONE(4, "All set", "Done"),
}

data class AndroidLiveUpdateSpec(
    val title: String,
    val detail: String,
    val shortCriticalText: String,
    val progress: Int,
    val maxProgress: Int,
    val stage: LiveUpdateStage,
) {
    companion object {
        const val MAX_SHORT_CHIP_LEN = 24
        fun build(superpowersEnabled: Boolean, hadCrisis: Boolean, stage: LiveUpdateStage?): AndroidLiveUpdateSpec? {
            if (!superpowersEnabled || hadCrisis || stage == null) return null
            return AndroidLiveUpdateSpec("Ferni follow-through", stage.label, stage.shortChip.take(MAX_SHORT_CHIP_LEN), stage.stepIndex * 25, 100, stage)
        }
    }
}

interface HealthPurgeClient { suspend fun purgeHealthSummaries(bearerToken: String): Boolean }

/** Per-account opt-in & purge store pairing with `HealthConnectPrivacyContract` (`AndroidSuperpowers.kt`). */
class HealthConnectConsentStore(
    private val purgeClient: HealthPurgeClient,
    private val onOptInChanged: (Boolean) -> Unit = {},
) {
    private val optInByUid = LinkedHashMap<String, Boolean>()
    var currentUid: String? = null; private set
    var statusNotice: String? = null; private set
    private var generation = 0L

    val isEnabled: Boolean get() = currentUid?.let { optInByUid[it] == true } ?: false

    fun useAccount(uid: String?) {
        val clean = uid?.trim()?.takeIf { it.isNotEmpty() }
        if (clean != currentUid) { generation += 1; currentUid = clean; statusNotice = null; onOptInChanged(isEnabled) }
    }

    fun setOptIn(enabled: Boolean, superpowersEnabled: Boolean, hadCrisis: Boolean): Boolean {
        val uid = currentUid ?: return false
        if (!superpowersEnabled || hadCrisis) { optInByUid[uid] = false; onOptInChanged(false); return false }
        optInByUid[uid] = enabled; statusNotice = null; onOptInChanged(enabled); return enabled
    }

    fun suppressForCrisis() {
        currentUid?.let { optInByUid[it] = false }
        generation += 1; statusNotice = null; onOptInChanged(false)
    }

    suspend fun disconnectAndPurge(bearerToken: String?): Boolean {
        val uid = currentUid ?: return false
        optInByUid[uid] = false; onOptInChanged(false)
        val token = bearerToken?.trim().orEmpty()
        if (!AndroidAuthSessionStore.isValidBearerToken(token)) {
            statusNotice = "Sign in to confirm server removal of health summaries."; return false
        }
        val gen = generation
        val ok = try { purgeClient.purgeHealthSummaries(token) } catch (ce: CancellationException) { throw ce } catch (_: Exception) { currentCoroutineContext().ensureActive(); false }
        if (generation != gen) return false
        statusNotice = if (ok) "Health sharing is off and synced summaries were removed." else "Sharing is off, but server removal wasn't confirmed yet."
        return ok
    }

    fun forget(uid: String) {
        if (uid.isNotBlank()) optInByUid.remove(uid)
        if (currentUid == uid) { generation += 1; currentUid = null; statusNotice = null; onOptInChanged(false) }
    }
}

/** Non-PII Home Screen widget snapshot mirroring iOS `RitualStreakSnapshot.swift`. */
data class DailyRhythmWidgetSnapshot(val completedTodayCount: Int, val totalRituals: Int, val bestStreak: Int, val dayIso: String) {
    val safeTotal: Int get() = totalRituals.coerceIn(1, 8)
    val safeCompleted: Int get() = completedTodayCount.coerceIn(0, safeTotal)
    val safeBestStreak: Int get() = bestStreak.coerceAtLeast(0)
    fun effectiveCompletedToday(onDayIso: String = utcTodayIso()): Int = if (dayIso == onDayIso) safeCompleted else 0
    companion object {
        fun empty(dayIso: String = utcTodayIso()) = DailyRhythmWidgetSnapshot(0, 4, 0, dayIso)
        fun utcTodayIso(): String = LocalDate.now(ZoneOffset.UTC).toString()
    }
}

interface DailyRhythmWidgetPersistence {
    fun load(todayIso: String = DailyRhythmWidgetSnapshot.utcTodayIso()): DailyRhythmWidgetSnapshot
    fun save(snapshot: DailyRhythmWidgetSnapshot, isCrisis: Boolean)
    fun clear()
}

class InMemoryDailyRhythmPersistence : DailyRhythmWidgetPersistence {
    private var stored: DailyRhythmWidgetSnapshot? = null
    override fun load(todayIso: String): DailyRhythmWidgetSnapshot = stored ?: DailyRhythmWidgetSnapshot.empty(todayIso)
    override fun save(snapshot: DailyRhythmWidgetSnapshot, isCrisis: Boolean) { if (isCrisis) clear() else stored = snapshot }
    override fun clear() { stored = null }
}

/** Strict parser for flag-gated `/p/:id` pending-action deep links (`https://<api-host>/p/<actionId>`). */
object PendingActionDeepLink {
    const val ACTION_VIEW = "android.intent.action.VIEW"
    private val PATH_REGEX = Regex("^/p/([A-Za-z0-9_-]{1,128})/?$")

    fun extractActionId(action: String?, uriString: String?, allowedBaseUrl: String): String? {
        if (action != ACTION_VIEW || uriString.isNullOrBlank()) return null
        val uri = runCatching { URI(uriString.trim()) }.getOrNull() ?: return null
        val allowed = runCatching { URI(allowedBaseUrl.trim()) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", ignoreCase = true) || !allowed.scheme.equals("https", ignoreCase = true)) return null
        if (uri.userInfo != null) return null
        val host = uri.host?.takeIf { it.isNotBlank() } ?: return null
        val allowedHost = allowed.host?.takeIf { it.isNotBlank() } ?: return null
        if (!host.equals(allowedHost, ignoreCase = true) || uri.port != allowed.port) return null
        val rawPath = uri.rawPath ?: return null
        val match = PATH_REGEX.matchEntire(rawPath) ?: return null
        return match.groupValues[1].takeIf { PendingActionApprovalStore.isValidActionId(it) }
    }
}

/** Per-account persistence for Memory Lock (boolean flag only, keyed by uid, cleared on sign-out/forget). */
interface MemoryLockPersistence {
    fun isEnabled(uid: String?): Boolean
    fun setEnabled(uid: String?, enabled: Boolean)
    fun forget(uid: String)
}

class InMemoryMemoryLockPersistence : MemoryLockPersistence {
    private val enabledByUid = LinkedHashMap<String, Boolean>()
    override fun isEnabled(uid: String?): Boolean {
        val clean = uid?.trim()?.takeIf { it.isNotEmpty() } ?: return false
        return enabledByUid[clean] == true
    }
    override fun setEnabled(uid: String?, enabled: Boolean) {
        val clean = uid?.trim()?.takeIf { it.isNotEmpty() } ?: return
        if (enabled) enabledByUid[clean] = true else enabledByUid.remove(clean)
    }
    override fun forget(uid: String) {
        val clean = uid.trim()
        if (clean.isNotEmpty()) enabledByUid.remove(clean)
    }
}

/** Truthful copy constants for `TrustControlsCard` so preview-only controls never claim live uploads. */
object TrustControlsCopy {
    const val HEALTH_CONNECT_TITLE = "Health Connect sync (Coming soon)"
    const val HEALTH_CONNECT_SUBTITLE =
        "Preview only — on-device Health Connect reading and upload aren't active yet. Nothing is read or sent from this device."
    const val HEALTH_CONNECT_PURGE_LABEL = "Disconnect & purge prior server health summaries"
}
