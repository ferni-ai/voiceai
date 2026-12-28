package ai.ferni.nativeapp.platform

import android.app.Notification
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat

/** Ambient phases for Android 16 `Notification.ProgressStyle` Live Updates and <= 15 fallback. */
enum class LiveUpdatePhase(
    val progressUnits: Int,
    val label: String,
    val shortChipText: String,
    val indeterminate: Boolean = false,
) {
    CONNECTING(15, "Connecting", "Calling", indeterminate = true),
    LISTENING(35, "Listening", "Listening"),
    THINKING(60, "Thinking", "Thinking"),
    WORKING_ON_ERRAND(80, "Working on errand", "On it"),
    READY(100, "Ready", "Ready"),
}

data class LiveUpdateSegmentSpec(val length: Int, val completed: Boolean)

/** Lock-screen-safe progress state carrying zero transcript or caller PII. */
data class LiveUpdateState(
    val phase: LiveUpdatePhase, val title: String, val publicSubtitle: String, val shortChipText: String,
    val progress: Int, val maxProgress: Int = FerniLiveUpdateProgress.MAX_PROGRESS,
    val indeterminate: Boolean, val suppressed: Boolean, val segments: List<LiveUpdateSegmentSpec>,
)

/** Builds Android 16 `Notification.ProgressStyle` Live Updates with <= 15 fallback and safety-hold suppression. */
object FerniLiveUpdateProgress {
    const val API_ANDROID_16: Int = 36
    const val MAX_PROGRESS: Int = 100
    const val MAX_SUBTITLE_CHARS: Int = 64
    private const val MAX_NAME_CHARS: Int = 24
    private val SEGMENT_WEIGHTS: IntArray = intArrayOf(20, 20, 20, 20, 20)
    private val PII_PATTERNS: List<Regex> = listOf(
        Regex("""(?:https?://\S+|www\.\S+)""", RegexOption.IGNORE_CASE),
        Regex("""[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"""),
        Regex("""(?:[$€£¥]\s?\d[\d,.]*(?:\s?[kKmMbB])?|\b(?:USD|EUR|GBP|CAD|AUD)\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:USD|EUR|GBP|CAD|AUD)\b)""", RegexOption.IGNORE_CASE),
        Regex("""(?:\(\d{3}\)\s?\d{3}[\s.-]?\d{4}|\+?\d[\d\s().-]{5,}\d|\b\d{4,}\b)"""),
    )

    fun usesAndroid16ProgressStyle(sdkInt: Int = Build.VERSION.SDK_INT): Boolean = sdkInt >= API_ANDROID_16

    fun containsSensitivePii(text: String): Boolean = PII_PATTERNS.any { it.containsMatchIn(text) }

    fun buildState(
        phase: LiveUpdatePhase,
        personaName: String = "Ferni",
        errandHint: String? = null,
        isSafetyHold: Boolean = false,
    ): LiveUpdateState {
        if (isSafetyHold) {
            return LiveUpdateState(phase, "Ferni", "Active session", "Active", 0, MAX_PROGRESS, false, true, emptyList())
        }
        val cleanName = cleanText(personaName).takeIf { it.isNotEmpty() && !containsSensitivePii(it) }?.take(MAX_NAME_CHARS) ?: "Ferni"
        val segments = SEGMENT_WEIGHTS.mapIndexed { idx, w -> LiveUpdateSegmentSpec(w, idx <= phase.ordinal) }
        return LiveUpdateState(
            phase, cleanName, safeSubtitle(phase, errandHint), phase.shortChipText,
            phase.progressUnits.coerceIn(0, MAX_PROGRESS), MAX_PROGRESS, phase.indeterminate, false, segments,
        )
    }

    fun applyToBuilder(builder: Notification.Builder, state: LiveUpdateState, sdkInt: Int = Build.VERSION.SDK_INT): Notification.Builder {
        builder.setContentTitle(state.title).setContentText(state.publicSubtitle)
        if (state.suppressed) return builder.setVisibility(Notification.VISIBILITY_SECRET)
        builder.setVisibility(Notification.VISIBILITY_PRIVATE)
        if (usesAndroid16ProgressStyle(sdkInt) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA) {
            return Api36ProgressStyle.apply(builder, state)
        }
        return builder.setProgress(state.maxProgress, state.progress, state.indeterminate)
    }

    @RequiresApi(Build.VERSION_CODES.BAKLAVA)
    private object Api36ProgressStyle {
        fun apply(builder: Notification.Builder, state: LiveUpdateState): Notification.Builder {
            val style = Notification.ProgressStyle()
                .setProgress(state.progress).setProgressIndeterminate(state.indeterminate).setStyledByProgress(true)
            state.segments.forEach { style.addProgressSegment(Notification.ProgressStyle.Segment(it.length)) }
            return builder.setStyle(style).setShortCriticalText(state.shortChipText)
        }
    }

    fun applyToCompatBuilder(builder: NotificationCompat.Builder, state: LiveUpdateState): NotificationCompat.Builder {
        builder.setContentTitle(state.title).setContentText(state.publicSubtitle)
        if (state.suppressed) return builder.setVisibility(NotificationCompat.VISIBILITY_SECRET).setProgress(0, 0, false)
        return builder.setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setProgress(state.maxProgress, state.progress, state.indeterminate)
    }

    private fun safeSubtitle(phase: LiveUpdatePhase, errandHint: String?): String {
        if (phase != LiveUpdatePhase.WORKING_ON_ERRAND && phase != LiveUpdatePhase.READY) return phase.label
        val raw = errandHint?.let(::cleanText).orEmpty()
        return if (raw.isEmpty() || containsSensitivePii(raw)) phase.label else "${phase.label}: $raw".take(MAX_SUBTITLE_CHARS)
    }

    private fun cleanText(raw: String): String =
        raw.filter { !it.isISOControl() || it == '\t' || it == '\n' }.trim().replace(Regex("""\s+"""), " ")
}
