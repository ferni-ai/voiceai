package ai.ferni.nativeapp.platform

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build

/** Typed Android 16 AppFunctions ambient entrypoints exposed by Ferni. */
enum class FerniAppFunctionAction(
    val functionId: String,
    val shortName: String,
    val deepLinkUri: String,
    val requiresPayload: Boolean,
) {
    START_VOICE_CHECK_IN("ai.ferni.appfunctions.StartFerniVoiceCheckIn", "StartFerniVoiceCheckIn", "ferni://call", false),
    CAPTURE_AMBIENT_MEMO("ai.ferni.appfunctions.CaptureAmbientMemo", "CaptureAmbientMemo", "ferni://memo", true),
    CHECK_ACTIVE_ERRAND_STATUS("ai.ferni.appfunctions.CheckActiveErrandStatus", "CheckActiveErrandStatus", "ferni://errands", false),
}

data class AppFunctionInvocation(val action: FerniAppFunctionAction, val payload: String? = null, val isSafetyHold: Boolean = false)

enum class AppFunctionStatus { ACCEPTED, BLOCKED_SAFETY_HOLD, INVALID_INPUT }

/** Zero-PII result envelope returned to OS AppFunctions callers; never echoes raw user text. */
data class AppFunctionResultEnvelope(
    val functionId: String, val status: AppFunctionStatus, val summary: String,
    val deepLinkUri: String?, val redacted: Boolean, val api36AppFunctionsSupported: Boolean,
)

/** Validates and routes Android 16 AppFunctions actions with bounds, safety-hold gating, and deep links. */
object FerniAppFunctionsRouter {
    const val API_ANDROID_16: Int = 36
    const val MAX_INPUT_CHARS: Int = 500
    const val EXTRA_APP_FUNCTION_ID: String = "ai.ferni.nativeapp.extra.APP_FUNCTION_ID"

    fun isAppFunctionsPlatformAvailable(sdkInt: Int = Build.VERSION.SDK_INT): Boolean = sdkInt >= API_ANDROID_16

    fun resolveById(rawId: String): FerniAppFunctionAction? {
        val clean = rawId.trim()
        return if (clean.isEmpty()) null else FerniAppFunctionAction.entries.firstOrNull { it.functionId == clean || it.shortName == clean }
    }

    fun dispatch(invocation: AppFunctionInvocation, sdkInt: Int = Build.VERSION.SDK_INT): AppFunctionResultEnvelope {
        val supported = isAppFunctionsPlatformAvailable(sdkInt)
        val action = invocation.action
        if (invocation.isSafetyHold) {
            return AppFunctionResultEnvelope(action.functionId, AppFunctionStatus.BLOCKED_SAFETY_HOLD, "Action paused while support mode is active.", null, true, supported)
        }
        val rawPayload = invocation.payload
        if (!isValidPayload(action, rawPayload)) {
            return AppFunctionResultEnvelope(action.functionId, AppFunctionStatus.INVALID_INPUT, "Input must be valid text within $MAX_INPUT_CHARS characters.", null, true, supported)
        }
        val redacted = rawPayload != null && FerniLiveUpdateProgress.containsSensitivePii(rawPayload)
        return AppFunctionResultEnvelope(action.functionId, AppFunctionStatus.ACCEPTED, acceptedSummary(action), action.deepLinkUri, redacted, supported)
    }

    fun isAllowedDeepLink(result: AppFunctionResultEnvelope): Boolean {
        if (result.status != AppFunctionStatus.ACCEPTED) return false
        val uriString = result.deepLinkUri ?: return false
        return FerniAppFunctionAction.entries.any { it.functionId == result.functionId && it.deepLinkUri == uriString }
    }

    fun buildDeepLinkIntent(context: Context, result: AppFunctionResultEnvelope): Intent? {
        if (!isAllowedDeepLink(result)) return null
        val uriString = result.deepLinkUri ?: return null
        return Intent(Intent.ACTION_VIEW, Uri.parse(uriString)).apply {
            setPackage(context.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra(EXTRA_APP_FUNCTION_ID, result.functionId)
        }
    }

    private fun isValidPayload(action: FerniAppFunctionAction, payload: String?): Boolean {
        if (payload == null) return !action.requiresPayload
        if (payload.length > MAX_INPUT_CHARS) return false
        if (payload.any { it.isISOControl() && it != '\n' && it != '\r' && it != '\t' }) return false
        return !action.requiresPayload || payload.trim().isNotEmpty()
    }

    private fun acceptedSummary(action: FerniAppFunctionAction): String = when (action) {
        FerniAppFunctionAction.START_VOICE_CHECK_IN -> "Starting Ferni voice check-in."
        FerniAppFunctionAction.CAPTURE_AMBIENT_MEMO -> "Ambient memo ready for local capture."
        FerniAppFunctionAction.CHECK_ACTIVE_ERRAND_STATUS -> "Opening active errand status."
    }
}
