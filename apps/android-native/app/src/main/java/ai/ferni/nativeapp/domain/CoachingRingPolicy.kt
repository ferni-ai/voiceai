package ai.ferni.nativeapp.domain

/** Sanitized incoming coaching ring payload (zero PII on Lock Screen). */
data class CoachingRingRequest(
    val ringId: String,
    val callerName: String,
    val personaId: String,
) {
    companion object {
        private val SAFE_CALLER_TITLE = Regex("^[A-Za-z0-9 .'-]{1,28}$")

        fun sanitizeCallerTitle(raw: String?): String {
            val trimmed = raw?.trim().orEmpty()
            return if (SAFE_CALLER_TITLE.matches(trimmed)) trimmed else "Ferni"
        }

        fun create(ringId: String, callerName: String?, personaId: String?): CoachingRingRequest? {
            val cleanRing = ringId.trim()
            if (cleanRing.isEmpty()) return null
            val cleanPersona = personaId?.trim().orEmpty().ifEmpty { "ferni" }
            return CoachingRingRequest(
                ringId = cleanRing,
                callerName = sanitizeCallerTitle(callerName),
                personaId = cleanPersona,
            )
        }
    }
}

enum class CoachingRingDecision {
    ALLOW,
    FLAG_OFF,
    NOT_OPTED_IN,
    CRISIS_COOLDOWN,
    FOCUS_ACTIVE,
    QUIET_HOURS,
    CALL_ACTIVE,
}

/** Pure fail-closed gate mirroring backend `voip-ring-push.ts` and iOS `CoachingRingPolicy`. */
object CoachingRingPolicy {
    fun evaluate(
        enabled: Boolean,
        optedIn: Boolean,
        hadCrisis: Boolean,
        focusActive: Boolean = false,
        inQuietHours: Boolean = false,
        callActive: Boolean = false,
    ): CoachingRingDecision = when {
        !enabled -> CoachingRingDecision.FLAG_OFF
        !optedIn -> CoachingRingDecision.NOT_OPTED_IN
        hadCrisis -> CoachingRingDecision.CRISIS_COOLDOWN
        focusActive -> CoachingRingDecision.FOCUS_ACTIVE
        inQuietHours -> CoachingRingDecision.QUIET_HOURS
        callActive -> CoachingRingDecision.CALL_ACTIVE
        else -> CoachingRingDecision.ALLOW
    }
}
