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

        fun parse(data: Map<String, String>): CoachingRingRequest? {
            if (data["kind"] != "coaching_ring") return null
            val ringId = data["ringId"] ?: return null
            return create(ringId = ringId, callerName = data["callerName"], personaId = data["personaId"])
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
    fun isInQuietHours(localHour: Int, startHour: Int = 22, endHour: Int = 8): Boolean {
        val hour = ((localHour % 24) + 24) % 24
        if (startHour == endHour) return false
        return if (startHour < endHour) {
            hour in startHour until endHour
        } else {
            hour >= startHour || hour < endHour
        }
    }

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

/** Pure coaching-ring preference & crisis-cooldown state mirrored in Android SharedPreferences. */
data class CoachingRingState(
    val optedIn: Boolean = false,
    val hadCrisis: Boolean = false,
    val quietStartHour: Int = 22,
    val quietEndHour: Int = 8,
) {
    fun withOptedIn(value: Boolean): CoachingRingState = copy(optedIn = value)
    fun withCrisis(): CoachingRingState = copy(hadCrisis = true)
    fun clearedForSignOut(): CoachingRingState = copy(optedIn = false, hadCrisis = false)

    fun evaluate(enabled: Boolean, localHour: Int, focusActive: Boolean, callActive: Boolean): CoachingRingDecision =
        CoachingRingPolicy.evaluate(
            enabled = enabled,
            optedIn = optedIn,
            hadCrisis = hadCrisis,
            focusActive = focusActive,
            inQuietHours = CoachingRingPolicy.isInQuietHours(localHour, quietStartHour, quietEndHour),
            callActive = callActive,
        )
}
