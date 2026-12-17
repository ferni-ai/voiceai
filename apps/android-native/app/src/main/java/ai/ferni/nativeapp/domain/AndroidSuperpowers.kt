package ai.ferni.nativeapp.domain

/**
 * Pure JVM-testable domain controllers and contracts for Wave 4C Android Native Superpowers (#5382):
 * - [CompanionController]: live call/surface/crisis/goodbye state machine wired into `MainActivity`.
 * - [HealthConnectPrivacyContract]: 35-day rolling daily totals cap & disconnect purge (mirrors iOS `SensorPackPolicy`).
 * - [HapticCuePolicy]: emotional tactile cues with crisis/Reduce Motion suppression & D5 4-cue/call budget.
 * - [AndroidCallNotificationSpec]: Android 12+ `Notification.CallStyle` ongoing call notification contract.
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

    fun markLive(expression: AvatarExpression = AvatarExpression.LISTENING) {
        if (!state.phase.isActive) return
        state = state.copy(phase = CallPhase.LIVE, expression = expression)
    }

    fun setExpression(expression: AvatarExpression) {
        state = state.copy(expression = expression)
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
            expression = AvatarExpression.LISTENING,
            isMuted = false,
            isEnding = false,
        )
    }
}

/**
 * Privacy contract for Android Health Connect ambient signals:
 * - Rolling daily totals only, strictly bounded to [MAX_WINDOW_DAYS] (35 days).
 * - Zero raw timestamped heart-rate, GPS, or workout sample arrays.
 * - Disconnecting purges server history via [DISCONNECT_DELETE_PATH].
 */
object HealthConnectPrivacyContract {
    const val MAX_WINDOW_DAYS: Int = 35
    const val DISCONNECT_DELETE_PATH: String = "/api/ambient-mode/sensors/w7-health"

    val ALLOWED_METRICS: Set<String> = setOf(
        "steps",
        "sleep_minutes",
        "resting_heart_rate",
        "active_minutes",
    )

    data class DailySummary(
        val dayIso: String,
        val metrics: Map<String, Double>,
    )

    fun clampWindowDays(requestedDays: Int): Int =
        requestedDays.coerceIn(1, MAX_WINDOW_DAYS)

    fun sanitizeDailySummaries(
        summaries: List<DailySummary>,
        enabled: Boolean,
    ): List<DailySummary> {
        if (!enabled) return emptyList()
        return summaries
            .takeLast(MAX_WINDOW_DAYS)
            .mapNotNull { entry ->
                val day = entry.dayIso.trim()
                if (day.length < 10) return@mapNotNull null
                val clean = entry.metrics.filter { (key, value) ->
                    key in ALLOWED_METRICS && value.isFinite() && value >= 0.0
                }
                if (clean.isEmpty()) null else DailySummary(dayIso = day.take(10), metrics = clean)
            }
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
        if (!enabled || hadCrisis || reduceMotion) return false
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

/** Pure specification for Android 12+ `Notification.CallStyle` ongoing call notifications. */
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
