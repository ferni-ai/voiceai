package ai.ferni.nativeapp.domain

import java.time.LocalDate
import java.time.format.DateTimeParseException

/**
 * Pure JVM-testable domain controllers and contracts for Wave 4C Android Native Superpowers (#5382):
 * - [CompanionController]: live call/surface/crisis/goodbye state machine wired into `MainActivity`.
 * - [HealthConnectPrivacyContract]: W7 35-day rolling daily totals cap & disconnect purge matching
 *   `src/services/sensors/w7-health-ingestion.ts` and iOS `HealthKitBridge.swift`.
 * - [HapticCuePolicy]: emotional tactile cues with crisis/Reduce Motion suppression & D5 4-cue/call budget.
 * - [AndroidCallNotificationSpec]: ongoing call notification contract (Mute/Unmute + End).
 */
data class CompanionUiState(
    val selectedSurface: CompanionSurface = CompanionSurface.THE_ROOM,
    val phase: CallPhase = CallPhase.IDLE,
    val expression: AvatarExpression = AvatarExpression.LISTENING,
    val isMuted: Boolean = false,
    val hadCrisis: Boolean = false,
    val isEnding: Boolean = false,
) {
    fun showsNavigation(shellEnabled: Boolean): Boolean =
        CompanionPolicy.showsNavigation(shellEnabled, phase, hadCrisis)

    fun effectiveSurface(shellEnabled: Boolean): CompanionSurface =
        CompanionPolicy.effectiveSurface(selectedSurface, shellEnabled, phase, hadCrisis)
}

class CompanionController(
    private val endController: ConversationEndController = ConversationEndController(),
) {
    var state: CompanionUiState = CompanionUiState()
        private set

    fun selectSurface(surface: CompanionSurface) {
        state = state.copy(selectedSurface = surface)
    }

    fun startTalk() {
        if (state.phase.isActive) return
        endController.cancel()
        state = state.copy(
            selectedSurface = CompanionSurface.THE_ROOM,
            phase = CallPhase.CONNECTING,
            expression = AvatarExpression.LISTENING,
            isMuted = false,
            hadCrisis = false,
            isEnding = false,
        )
    }

    fun markWaitingForFerni() {
        if (state.phase != CallPhase.CONNECTING) return
        state = state.copy(phase = CallPhase.WAITING_FOR_FERNI)
    }

    fun markReconnecting() {
        if (!state.phase.isActive) return
        state = state.copy(phase = CallPhase.RECONNECTING)
    }

    fun markLive(expression: AvatarExpression = AvatarExpression.LISTENING) {
        if (!state.phase.isActive) return
        val nextExpression = if (state.hadCrisis) AvatarExpression.COMFORTING else expression
        state = state.copy(phase = CallPhase.LIVE, expression = nextExpression)
    }

    fun setExpression(expression: AvatarExpression) {
        val nextExpression = if (state.hadCrisis) AvatarExpression.COMFORTING else expression
        state = state.copy(expression = nextExpression)
    }

    fun toggleMute() {
        if (state.phase != CallPhase.LIVE) return
        state = state.copy(isMuted = !state.isMuted)
    }

    fun markCrisis() {
        endController.cancel()
        state = state.copy(
            hadCrisis = true,
            selectedSurface = CompanionSurface.THE_ROOM,
            expression = AvatarExpression.COMFORTING,
            isEnding = false,
        )
    }

    fun scheduleGoodbye(reason: String?, delayMs: Long?, nowMs: Long): Long? {
        val deadline = endController.schedule(reason, delayMs, nowMs, state.hadCrisis)
        state = state.copy(isEnding = endController.isEnding)
        return deadline
    }

    fun holdGoodbye(nowMs: Long): Long? {
        val deadline = endController.hold(nowMs)
        state = state.copy(isEnding = endController.isEnding)
        return deadline
    }

    fun continueConversation(): Boolean {
        val cancelled = endController.cancel()
        state = state.copy(isEnding = false)
        return cancelled
    }

    fun endCall() {
        endController.cancel()
        state = state.copy(
            phase = CallPhase.IDLE,
            expression = if (state.hadCrisis) AvatarExpression.COMFORTING else AvatarExpression.LISTENING,
            isMuted = false,
            isEnding = false,
        )
    }
}

/**
 * Privacy contract for Android Health Connect ambient signals matching
 * `src/services/sensors/w7-health-ingestion.ts` (`W7DailyTotal`):
 * - Rolling daily totals only, strictly bounded to [MAX_WINDOW_DAYS] (35 days) relative to `today`.
 * - Exact camelCase metric allowlist and server upper bounds; zero raw timestamped samples.
 * - Deduplicates by `date` (`YYYY-MM-DD`), keeping the latest entry.
 * - Disconnecting purges server history via [DISCONNECT_DELETE_PATH].
 */
object HealthConnectPrivacyContract {
    const val MAX_WINDOW_DAYS: Int = 35
    const val DISCONNECT_DELETE_PATH: String = "/api/ambient-mode/sensors/w7-health"

    val METRIC_MAX_BOUNDS: Map<String, Double> = mapOf(
        "stepCount" to 200_000.0,
        "sleepMinutes" to 1_440.0,
        "activeEnergyKcal" to 25_000.0,
        "exerciseMinutes" to 1_440.0,
        "restingHeartRateBpm" to 240.0,
        "hrvSdnnMs" to 500.0,
        "mindfulMinutes" to 1_440.0,
    )

    val ALLOWED_METRICS: Set<String> = METRIC_MAX_BOUNDS.keys

    data class DailySummary(
        val date: String,
        val metrics: Map<String, Double>,
    )

    fun clampWindowDays(requestedDays: Int): Int =
        requestedDays.coerceIn(1, MAX_WINDOW_DAYS)

    fun sanitizeDailySummaries(
        summaries: List<DailySummary>,
        enabled: Boolean,
        today: LocalDate = LocalDate.now(),
    ): List<DailySummary> {
        if (!enabled) return emptyList()
        val earliest = today.minusDays((MAX_WINDOW_DAYS - 1).toLong())
        val latest = today.plusDays(1)
        val byDate = LinkedHashMap<String, DailySummary>()
        for (entry in summaries) {
            val rawDate = entry.date.trim()
            if (rawDate.length != 10) continue
            val parsed = try {
                LocalDate.parse(rawDate)
            } catch (_: DateTimeParseException) {
                continue
            }
            if (parsed.isBefore(earliest) || parsed.isAfter(latest)) continue
            val clean = entry.metrics.filter { (key, value) ->
                val max = METRIC_MAX_BOUNDS[key] ?: return@filter false
                value.isFinite() && value >= 0.0 && value <= max
            }
            if (clean.isNotEmpty()) {
                val iso = parsed.toString()
                byDate[iso] = DailySummary(date = iso, metrics = clean)
            }
        }
        return byDate.values.sortedBy { it.date }.takeLast(MAX_WINDOW_DAYS)
    }
}

enum class EmotionalHapticCue(val isPlayful: Boolean) {
    ARRIVAL(isPlayful = false),
    WARM_ACK(isPlayful = true),
    CELEBRATION(isPlayful = true),
    COMFORT_PULSE(isPlayful = false),
    SOFT_TAP(isPlayful = true),
}

/**
 * Gates Android tactile feedback on flag-on, crisis suppression, Reduce Motion,
 * and standing decision D5 (<= 4 playful cues per call, 0 in crisis).
 */
class HapticCuePolicy {
    var playfulCuesThisCall: Int = 0
        private set

    fun resetCall() {
        playfulCuesThisCall = 0
    }

    fun shouldPlay(
        cue: EmotionalHapticCue,
        enabled: Boolean,
        hadCrisis: Boolean,
        reduceMotion: Boolean,
    ): Boolean {
        if (!enabled || !CompanionPolicy.allowsPlayfulHaptics(hadCrisis, reduceMotion)) return false
        if (cue.isPlayful) {
            if (playfulCuesThisCall >= MAX_PLAYFUL_CUES_PER_CALL) return false
            playfulCuesThisCall += 1
        }
        return true
    }

    companion object {
        const val MAX_PLAYFUL_CUES_PER_CALL: Int = 4
    }
}

/** Pure specification for ongoing active-call notifications (Mute/Unmute + End). */
data class AndroidCallNotificationSpec(
    val personaName: String,
    val statusText: String,
    val muteActionLabel: String,
    val shouldShow: Boolean,
) {
    companion object {
        const val CHANNEL_ID: String = "ferni_active_call"
        const val NOTIFICATION_ID: Int = 4101

        fun build(
            superpowersEnabled: Boolean,
            phase: CallPhase,
            personaName: String,
            isMuted: Boolean,
        ): AndroidCallNotificationSpec {
            val active = superpowersEnabled && phase.isActive
            val cleanName = personaName.trim().ifEmpty { "Ferni" }
            val status = when {
                !active -> ""
                isMuted -> "You're muted"
                phase == CallPhase.CONNECTING -> "Calling $cleanName…"
                phase == CallPhase.WAITING_FOR_FERNI -> "$cleanName's on the way…"
                phase == CallPhase.RECONNECTING -> "Reconnecting…"
                else -> "Talking with $cleanName"
            }
            return AndroidCallNotificationSpec(
                personaName = cleanName,
                statusText = status,
                muteActionLabel = if (isMuted) "Unmute" else "Mute",
                shouldShow = active,
            )
        }
    }
}
