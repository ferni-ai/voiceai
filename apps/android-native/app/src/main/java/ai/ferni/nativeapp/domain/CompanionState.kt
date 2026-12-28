package ai.ferni.nativeapp.domain

/**
 * Standing product invariants shared with iOS (`FerniKit` / `FerniVoice`) and Web:
 * - D1: White `#FFFFFF` (light) / warm ivory `#E6DFD4` (dark) eyelid caps.
 * - D2: Zero "AI" in any user-facing surface copy.
 * - D8: Warm feature names paired with plain subtitles.
 */
enum class CompanionSurface(
    val title: String,
    val subtitle: String,
) {
    YOUR_WORLD("Your World", "Your Day & Promises"),
    THE_ROOM("The Room", "Talk with Ferni"),
    OUR_STORY("Our Story", "Memories, History & Insights"),
}

enum class CallPhase {
    IDLE,
    CONNECTING,
    WAITING_FOR_FERNI,
    LIVE,
    RECONNECTING,
    ENDED,
    FAILED;

    val isActive: Boolean
        get() = this == CONNECTING || this == WAITING_FOR_FERNI || this == LIVE || this == RECONNECTING
}

enum class AvatarExpression {
    NEUTRAL,
    LISTENING,
    THINKING,
    SPEAKING,
    WARM,
    COMFORTING,
}

object CompanionPolicy {
    const val LIGHT_EYELID_CAP_ARGB: Long = 0xFFFFFFFFL
    const val DARK_EYELID_CAP_ARGB: Long = 0xFFE6DFD4L

    fun eyelidCapArgb(isDark: Boolean): Long =
        if (isDark) DARK_EYELID_CAP_ARGB else LIGHT_EYELID_CAP_ARGB

    fun showsNavigation(shellEnabled: Boolean, phase: CallPhase, hadCrisis: Boolean): Boolean =
        shellEnabled && !phase.isActive && !hadCrisis

    fun effectiveSurface(
        selected: CompanionSurface,
        shellEnabled: Boolean,
        phase: CallPhase,
        hadCrisis: Boolean,
    ): CompanionSurface =
        if (showsNavigation(shellEnabled, phase, hadCrisis)) selected else CompanionSurface.THE_ROOM

    fun allowsPlayfulHaptics(hadCrisis: Boolean, reduceMotion: Boolean): Boolean =
        !hadCrisis && !reduceMotion
}

/**
 * Pure post-goodbye wrap-up state machine matching `conversation-continue.ts` and iOS
 * `ConversationEndController.swift`:
 * - Only planned goodbye reasons schedule auto-disconnect; unknown or null reasons fail closed.
 * - Crisis calls cancel any armed auto-disconnect and never schedule a new one.
 * - `hold` shifts the deadline up to `MAX_END_HOLD_MS` (8 s) and never schedules a new one.
 */
class ConversationEndController {
    data class Pending(
        val reason: String,
        val delayMs: Long,
        val endedAtMs: Long,
        val deadlineMs: Long,
    )

    var pending: Pending? = null
        private set

    val isEnding: Boolean
        get() = pending != null

    fun schedule(
        reason: String?,
        delayMs: Long?,
        nowMs: Long,
        hadCrisis: Boolean,
    ): Long? {
        if (hadCrisis) {
            pending = null
            return null
        }
        if (reason == null || reason !in PLANNED_GOODBYE_REASONS) return null
        val fallback = if (reason == "agent_exit") AGENT_EXIT_DELAY_MS else DEFAULT_DELAY_MS
        val clamped = (delayMs ?: fallback).coerceIn(0L, MAX_END_HOLD_MS)
        val deadline = nowMs + clamped
        pending = Pending(reason = reason, delayMs = clamped, endedAtMs = nowMs, deadlineMs = deadline)
        return deadline
    }

    fun hold(nowMs: Long): Long? {
        val current = pending ?: return null
        val extended = minOf(nowMs + current.delayMs, current.endedAtMs + MAX_END_HOLD_MS)
        val deadline = maxOf(nowMs, extended)
        pending = current.copy(deadlineMs = deadline)
        return deadline
    }

    fun cancel(): Boolean {
        if (pending == null) return false
        pending = null
        return true
    }

    companion object {
        const val DEFAULT_DELAY_MS: Long = 2_000L
        const val AGENT_EXIT_DELAY_MS: Long = 1_500L
        const val MAX_END_HOLD_MS: Long = 8_000L

        val PLANNED_GOODBYE_REASONS: Set<String> = setOf(
            "goodbye_complete",
            "idle_after_goodbye",
            "user_request",
            "agent_exit",
        )
    }
}
